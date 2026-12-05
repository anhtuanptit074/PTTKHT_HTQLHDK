param(
    [ValidateSet('Install','Run','Start','Stop','Status','Update','Uninstall')]
    [string]$Action = 'Status'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT') { throw 'This script requires Windows.' }
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeRoot = Join-Path $projectRoot 'local-data/cloud/worker'
$releasesRoot = Join-Path $runtimeRoot 'releases'
$currentFile = Join-Path $runtimeRoot 'current.json'
$stateFile = Join-Path $runtimeRoot 'state.json'
$stopFile = Join-Path $runtimeRoot 'stop.requested'
$logRoot = Join-Path $runtimeRoot 'logs'
$startupFile = Join-Path ([Environment]::GetFolderPath('Startup')) 'HTQLHDK Cloud Worker.lnk'
$shellExe = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
$scriptFile = Join-Path $PSScriptRoot 'windows-worker.ps1'
$dockerExe = Join-Path $env:ProgramFiles 'Docker/Docker/resources/bin/docker.exe'
$dockerDesktop = Join-Path $env:ProgramFiles 'Docker/Docker/Docker Desktop.exe'
$rootHash = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($projectRoot.ToLowerInvariant()))).Replace('-','').Substring(0,16)
New-Item -ItemType Directory -Path $releasesRoot,$logRoot -Force | Out-Null

function Save-Json($Value, [string]$Path) {
    $temporary = $Path + '.' + $PID + '.tmp'
    $Value | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $temporary -Encoding UTF8
    if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($temporary, $Path, ($Path + '.backup')) }
    else { [IO.File]::Move($temporary, $Path) }
}
function Read-Json([string]$Path) {
    # Readers must allow the supervisor to atomically replace its state file.
    $stream = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
    try {
        $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8)
        try { return ($reader.ReadToEnd() | ConvertFrom-Json) }
        finally { $reader.Dispose() }
    }
    finally { $stream.Dispose() }
}
function Write-WorkerLog([string]$Message) {
    ('{0} {1}' -f [DateTime]::UtcNow.ToString('o'), $Message) | Add-Content -LiteralPath (Join-Path $logRoot 'supervisor.log') -Encoding UTF8
}
function Get-CurrentRelease {
    if (-not (Test-Path -LiteralPath $currentFile)) { throw 'No published worker. Run -Action Install first.' }
    $manifest = Read-Json $currentFile
    if ($manifest.release -notmatch '^[a-f0-9]{40}-[a-f0-9]{8}$') { throw 'Invalid worker release pointer.' }
    $directory = Join-Path $releasesRoot $manifest.release
    if (-not (Test-Path -LiteralPath (Join-Path $directory 'Htqlhdk.Worker.exe'))) { throw 'Published worker is missing.' }
    return $manifest
}
function Get-ManagedWorkers {
    @(Get-CimInstance Win32_Process -Filter "Name='Htqlhdk.Worker.exe'" | Where-Object {
        $_.ExecutablePath -and ($_.ExecutablePath.StartsWith($releasesRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or
            $_.ExecutablePath -eq (Join-Path $projectRoot '.codex_tmp/cloud-worker/Htqlhdk.Worker.exe'))
    })
}
function Get-Supervisor {
    if (-not (Test-Path -LiteralPath $stateFile)) { return $null }
    try {
        $state = Read-Json $stateFile
        $process = Get-CimInstance Win32_Process -Filter ("ProcessId={0}" -f [int]$state.supervisorId)
        if ($process -and $process.CommandLine -and $process.CommandLine.IndexOf($scriptFile, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
            $process.CommandLine -match '(?i)-Action\s+Run' -and [string]$process.CreationDate.ToUniversalTime().Ticks -eq $state.supervisorCreatedTicks) { return $process }
    }
    catch { return $null }
    return $null
}
function Test-DockerReady {
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $dockerExe
    $info.Arguments = 'info --format "{{.OSType}}"'
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $probe = New-Object Diagnostics.Process
    $probe.StartInfo = $info
    try {
        if (-not $probe.Start()) { return $false }
        $output = $probe.StandardOutput.ReadToEndAsync()
        $errors = $probe.StandardError.ReadToEndAsync()
        if (-not $probe.WaitForExit(5000)) { $probe.Kill(); $probe.WaitForExit(); return $false }
        return $probe.ExitCode -eq 0 -and $output.Result.Trim() -eq 'linux'
    }
    finally { $probe.Dispose() }
}
function Test-ActiveScan {
    if (-not (Test-DockerReady)) { return $false }
    $names = @(& $dockerExe ps --filter 'name=htqlhdk-zap-' --format '{{.Names}}' 2>$null)
    if ($LASTEXITCODE -ne 0) { throw 'Cannot inspect active ZAP containers.' }
    return $names.Count -gt 0
}
function Start-CloudWorker {
    if (Get-Supervisor) { Write-Output 'Worker supervisor is already running.'; return }
    if (@(Get-ManagedWorkers).Count -gt 0) { throw 'An orphan worker exists. Run -Action Stop before starting.' }
    $null = Get-CurrentRelease
    if (Test-Path -LiteralPath $stopFile) { Remove-Item -LiteralPath $stopFile }
    $arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -File "{0}" -Action Run' -f $scriptFile
    $process = Start-Process -FilePath $shellExe -ArgumentList $arguments -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru
    Write-Output ("Started worker supervisor PID {0}." -f $process.Id)
}
function Stop-CloudWorker {
    if (Test-ActiveScan) { throw 'A ZAP scan is running. Wait until it finishes before stopping or updating the worker.' }
    Set-Content -LiteralPath $stopFile -Value 'Requested by operator' -Encoding UTF8
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if (-not (Get-Supervisor)) { break }
        Start-Sleep -Seconds 1
    }
    if (Get-Supervisor) { throw 'Supervisor has not stopped; inspect logs before updating.' }
    # Recover only this repository's releases or its earlier private launcher.
    foreach ($process in @(Get-ManagedWorkers)) {
        if (Test-ActiveScan) { throw 'A scan started; update cancelled.' }
        Stop-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
    }
    Write-Output 'Worker stopped.'
}
function Wait-WorkerReady([string]$Commit) {
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if (Test-Path -LiteralPath $stateFile) {
            try { $state = Read-Json $stateFile }
            catch [IO.IOException] { Start-Sleep -Milliseconds 200; continue }
            if ($state.phase -eq 'Running' -and $state.commit -eq $Commit -and (Get-Supervisor) -and @(Get-ManagedWorkers).Count -eq 1 -and
                (Test-Path -LiteralPath $state.stdout) -and (Select-String -LiteralPath $state.stdout -Pattern 'Core13 worker ready' -Quiet)) {
                Write-Output 'PASS: updated cloud worker is running and ready.'
                return
            }
        }
        Start-Sleep -Seconds 1
    }
    throw 'Worker did not become ready; inspect local logs.'
}
function Publish-CloudWorker {
    . (Join-Path $PSScriptRoot 'use-local-tools.ps1')
    $dotnet = Get-Command dotnet -ErrorAction SilentlyContinue
    if (-not $dotnet) { throw 'Install .NET SDK 10.0.400 or provision .codex_tmp/dotnet first.' }
    $commit = (& git -C $projectRoot rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[a-f0-9]{40}$') { throw 'Cannot resolve source commit.' }
    $releaseName = $commit + '-' + [Guid]::NewGuid().ToString('N').Substring(0,8)
    $directory = Join-Path $releasesRoot $releaseName
    Push-Location $projectRoot
    try {
        & $dotnet.Source publish (Join-Path $projectRoot 'src/backend/Htqlhdk.Worker/Htqlhdk.Worker.csproj') -c Release -r win-x64 --self-contained true -o $directory | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'Publish failed; the active worker version was not changed.' }
    }
    finally { Pop-Location }
    if (-not (Test-Path -LiteralPath (Join-Path $directory 'Htqlhdk.Worker.exe'))) { throw 'Published executable is missing.' }
    return @{release=$releaseName;commit=$commit;installedUtc=[DateTime]::UtcNow.ToString('o')}
}

switch ($Action) {
    'Run' {
        $mutex = New-Object Threading.Mutex($false, ('Local\HTQLHDKCloudWorker-' + $rootHash))
        $acquired = $false
        $worker = $null
        try {
            try { $acquired = $mutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $acquired = $true }
            if (-not $acquired) { return }
            if (@(Get-ManagedWorkers).Count -gt 0) { throw 'An existing worker must be stopped first.' }
            foreach ($line in Get-Content -LiteralPath (Join-Path $projectRoot '.env.cloud') -Encoding UTF8) {
                if ($line -match '^(HTQLHDK_[A-Z0-9_]+)=(.*)$') { [Environment]::SetEnvironmentVariable($matches[1], $matches[2], 'Process') }
            }
            foreach ($name in @('HTQLHDK_MIGRATION_DATABASE_URL','HTQLHDK_BOOTSTRAP_ADMIN_USERNAME','HTQLHDK_BOOTSTRAP_ADMIN_PASSWORD')) {
                [Environment]::SetEnvironmentVariable($name, $null, 'Process')
            }
            $env:DOTNET_ENVIRONMENT = 'Production'
            $env:ASPNETCORE_ENVIRONMENT = 'Production'
            $env:HTQLHDK_APP_ROOT = $projectRoot
            $env:HTQLHDK_ZAP_WORK_ROOT = Join-Path $projectRoot 'local-data/cloud/zap-work'
            $env:PATH = (Split-Path -Parent $dockerExe) + ';' + $env:PATH
            if ($env:HTQLHDK_ENVIRONMENT -ne 'Production' -or $env:HTQLHDK_SCHEMA_MODEL -ne 'core13' -or $env:HTQLHDK_STORAGE_PROVIDER -ne 'S3') { throw 'Invalid cloud configuration.' }
            if (-not (Test-Path -LiteralPath $dockerExe)) { throw 'Docker Desktop is not installed.' }
            if (-not (Test-DockerReady) -and -not (Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) {
                Start-Process -FilePath $dockerDesktop -WindowStyle Hidden | Out-Null
                Write-WorkerLog 'Started Docker Desktop.'
            }
            $self = Get-CimInstance Win32_Process -Filter ("ProcessId={0}" -f $PID)
            Save-Json @{supervisorId=$PID;supervisorCreatedTicks=[string]$self.CreationDate.ToUniversalTime().Ticks;workerId=0;phase='WaitingForDocker'} $stateFile
            Write-WorkerLog 'Supervisor started; waiting for Linux Docker engine.'
            while (-not (Test-Path -LiteralPath $stopFile)) {
                if (-not (Test-DockerReady)) { Start-Sleep -Seconds 10; continue }
                $release = Get-CurrentRelease
                $directory = Join-Path $releasesRoot $release.release
                $stamp = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss-fff')
                $stdout = Join-Path $logRoot ($stamp + '.stdout.log')
                $stderr = Join-Path $logRoot ($stamp + '.stderr.log')
                $worker = Start-Process -FilePath (Join-Path $directory 'Htqlhdk.Worker.exe') -WorkingDirectory $directory -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
                Save-Json @{supervisorId=$PID;supervisorCreatedTicks=[string]$self.CreationDate.ToUniversalTime().Ticks;workerId=$worker.Id;phase='Running';commit=$release.commit;stdout=$stdout;stderr=$stderr} $stateFile
                Write-WorkerLog ("Worker started: PID {0}, commit {1}." -f $worker.Id,$release.commit)
                while (-not $worker.HasExited) {
                    if ((Test-Path -LiteralPath $stopFile) -and -not (Test-ActiveScan)) {
                        $worker.Kill()
                        $worker.WaitForExit()
                        break
                    }
                    Start-Sleep -Seconds 2
                    $worker.Refresh()
                }
                Write-WorkerLog 'Worker exited.'
                $worker.Dispose()
                $worker = $null
                if (-not (Test-Path -LiteralPath $stopFile)) { Start-Sleep -Seconds 10 }
            }
        }
        catch { Write-WorkerLog ('Supervisor error: ' + $_.Exception.GetType().Name); throw }
        finally {
            if ($acquired) { Write-WorkerLog 'Supervisor stopped.'; $mutex.ReleaseMutex() }
            $mutex.Dispose()
        }
    }
    'Install' {
        if (-not (Test-Path -LiteralPath (Join-Path $projectRoot '.env.cloud'))) { throw 'Configure .env.cloud first.' }
        if (-not (Test-Path -LiteralPath $currentFile)) {
            $release = Publish-CloudWorker
            Save-Json $release $currentFile
        }
        $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($startupFile)
        $shortcut.TargetPath = $shellExe
        $shortcut.Arguments = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -File "{0}" -Action Start' -f $scriptFile
        $shortcut.WorkingDirectory = $projectRoot
        $shortcut.Description = 'HTQLHDK cloud worker; starts Docker Desktop and waits for Linux engine.'
        $shortcut.Save()
        Write-Output 'Installed autostart for the current Windows user after sign-in.'
        Start-CloudWorker
    }
    'Start' { Start-CloudWorker }
    'Stop' { Stop-CloudWorker }
    'Status' {
        $supervisor = Get-Supervisor
        $workers = @(Get-ManagedWorkers)
        $commit = if (Test-Path -LiteralPath $currentFile) { (Get-CurrentRelease).commit } else { $null }
        [pscustomobject]@{AutoStart=(Test-Path -LiteralPath $startupFile);SupervisorRunning=($null -ne $supervisor);WorkerCount=$workers.Count;WorkerPids=@($workers | ForEach-Object {$_.ProcessId});StopRequested=(Test-Path -LiteralPath $stopFile);Commit=$commit;Logs=$logRoot}
    }
    'Update' {
        $updateMutex = New-Object Threading.Mutex($false, ('Local\HTQLHDKCloudWorkerUpdate-' + $rootHash))
        $updating = $false
        try {
            try { $updating = $updateMutex.WaitOne(0) } catch [Threading.AbandonedMutexException] { $updating = $true }
            if (-not $updating) { throw 'Another worker update is running.' }
            if ((& git -C $projectRoot remote get-url origin).Trim().TrimEnd('/') -ne 'https://github.com/anhtuanptit074/PTTKHT_HTQLHDK.git') { throw 'Unexpected origin repository.' }
            if ((& git -C $projectRoot branch --show-current).Trim() -ne 'main') { throw 'Switch to main before updating.' }
            if (& git -C $projectRoot status --porcelain) { throw 'Commit or set aside local source changes before updating.' }
            if (Test-ActiveScan) { throw 'Wait for the active ZAP scan to finish before updating.' }
            & git -C $projectRoot pull --ff-only origin main
            if ($LASTEXITCODE -ne 0) { throw 'Git update failed; the worker was not replaced.' }
            $release = Publish-CloudWorker
            $previous = if (Test-Path -LiteralPath $currentFile) { Get-CurrentRelease } else { $null }
            Stop-CloudWorker
            try {
                if ($previous) { Save-Json $previous (Join-Path $runtimeRoot 'previous.json') }
                Save-Json $release $currentFile
                Start-CloudWorker
                Wait-WorkerReady $release.commit
            }
            catch {
                if ($previous) { Stop-CloudWorker; Save-Json $previous $currentFile; Start-CloudWorker }
                throw
            }
            Write-Output 'Worker updated. Check -Action Status and the latest logs.'
        }
        finally { if ($updating) { $updateMutex.ReleaseMutex() }; $updateMutex.Dispose() }
    }
    'Uninstall' {
        Stop-CloudWorker
        if (Test-Path -LiteralPath $startupFile) { Remove-Item -LiteralPath $startupFile }
        Write-Output 'Autostart removed. Local configuration and worker releases were kept.'
    }
}
