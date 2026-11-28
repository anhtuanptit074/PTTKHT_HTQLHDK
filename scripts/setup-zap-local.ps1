param([switch]$SkipPull, [switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env.local'
$settings = @{}
Get-Content -LiteralPath $envFile | ForEach-Object { if ($_ -match '^(HTQLHDK_[A-Z0-9_]+)=(.*)$') { $settings[$matches[1]] = $matches[2] } }
if ($settings['HTQLHDK_ENVIRONMENT'] -ne 'Local' -or $settings['HTQLHDK_SCHEMA_MODEL'] -ne 'core13') { throw 'This helper requires the local core13 environment.' }
$configured = (Get-Content -LiteralPath (Join-Path $root 'src/backend/Htqlhdk.Worker/appsettings.json') -Raw | ConvertFrom-Json).Htqlhdk.ZapAutomation
$image = if ($settings['HTQLHDK_ZAP_IMAGE']) { $settings['HTQLHDK_ZAP_IMAGE'] } else { $configured.ImageReference }
if ($image -notmatch '^ghcr\.io/zaproxy/zaproxy:[A-Za-z0-9._-]+@sha256:[a-f0-9]{64}$') { throw 'Use an official ZAP image pinned to a digest.' }
$engine = & docker info --format '{{.OSType}}'
if ($LASTEXITCODE -ne 0 -or $engine -ne 'linux') { throw 'Docker Desktop must be running with Linux containers.' }
& docker image inspect $image --format '{{.Id}}' 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    if ($SkipPull -or $CheckOnly) { throw 'The configured ZAP image is not installed. Run scripts/setup-zap-local.ps1 first.' }
    & docker pull $image
    if ($LASTEXITCODE -ne 0) { throw 'ZAP image download failed.' }
}
$network = if ($settings['HTQLHDK_ZAP_DOCKER_NETWORK'] -and ($CheckOnly -or $settings['HTQLHDK_ZAP_DOCKER_NETWORK'] -ne 'bridge')) { $settings['HTQLHDK_ZAP_DOCKER_NETWORK'] } else { 'htqlhdk-zap-local' }
& docker network inspect $network --format '{{.Driver}}' 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    if ($CheckOnly) { throw 'The configured ZAP network is missing.' }
    & docker network create --driver bridge --label htqlhdk.purpose=zap-local $network | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Cannot create the ZAP network.' }
}
$probe = Join-Path $root '.codex_tmp/zap-preflight'
New-Item -ItemType Directory -Path $probe -Force | Out-Null
& docker run --rm --network none --security-opt no-new-privileges:true --mount "type=bind,source=$probe,target=/zap/wrk" $image python3 -c "from pathlib import Path; Path('/zap/wrk/write-check.txt').write_text('ok'); print('PASS: container can write reports to the workspace.')"
if ($LASTEXITCODE -ne 0) { throw 'ZAP report directory is not writable from Docker.' }
& docker run --rm --network none --hostname htqlhdk-zap-check --add-host htqlhdk-zap-check:127.0.0.1 --memory 2g --cpus 2 --security-opt no-new-privileges:true $image zap.sh -Xmx512m -cmd -version
if ($LASTEXITCODE -ne 0) { throw 'ZAP runtime cannot start.' }
if (-not $CheckOnly) {
    $updates = @{ HTQLHDK_ZAP_IMAGE=$image; HTQLHDK_ZAP_DOCKER_NETWORK=$network; HTQLHDK_ZAP_WORK_ROOT='local-data/core13/zap-work' }
    $lines = [Collections.Generic.List[string]]::new()
    foreach ($line in [IO.File]::ReadAllLines($envFile)) {
        $key = ($line -split '=',2)[0]
        if ($updates.ContainsKey($key)) { $lines.Add("$key=$($updates[$key])"); $updates.Remove($key) } else { $lines.Add($line) }
    }
    foreach ($key in $updates.Keys) { $lines.Add("$key=$($updates[$key])") }
    [IO.File]::WriteAllLines($envFile,$lines,[Text.UTF8Encoding]::new($false))
}
Write-Output "READY: pinned ZAP image, Linux runtime, report storage and Docker network $network."
Write-Output 'Use start-local.cmd -EnableZap after reviewing active plans and approved targets.'
