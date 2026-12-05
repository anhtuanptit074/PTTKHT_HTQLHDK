param([int]$Port=5003)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'use-local-tools.ps1')
$root=Split-Path -Parent $PSScriptRoot
$testRoot=Join-Path $root '.codex_tmp/zap-live-tests'
New-Item -ItemType Directory -Path $testRoot -Force | Out-Null
$settings=@{}
Get-Content -LiteralPath (Join-Path $root '.env.local') | ForEach-Object {if ($_ -match '^(HTQLHDK_[A-Z0-9_]+)=(.*)$') {$settings[$matches[1]]=$matches[2]}}
$settings['HTQLHDK_DB_NAME']='htqlhdk_core_test_local'
$settings['HTQLHDK_SCHEMA_MODEL']='core13'
$settings['HTQLHDK_ENCRYPTION_KEY_FILE']=Join-Path $testRoot 'local-data/keys/core13.key'
$settings['HTQLHDK_ARTIFACT_ROOT']=Join-Path $testRoot 'local-data/core13/artifacts'
$testEnv=Join-Path $testRoot '.env.local'
$settings.GetEnumerator() | ForEach-Object {"$($_.Key)=$($_.Value)"} | Set-Content -LiteralPath $testEnv -Encoding utf8
& (Join-Path $PSScriptRoot 'setup-local-database.ps1') -EnvironmentFile $testEnv
Get-Content (Join-Path $root 'tests/fixtures/verified-assets.sql') -Raw | & docker compose --env-file $testEnv exec -T postgres psql -v ON_ERROR_STOP=1 -U $settings['HTQLHDK_DB_ADMIN_USER'] -d $settings['HTQLHDK_DB_NAME']
if ($LASTEXITCODE -ne 0) { throw 'Isolated ownership fixtures failed.' }
$suffix=[Guid]::NewGuid().ToString('N').Substring(0,10)
$network="htqlhdk-zap-smoke-$suffix"
$targetName="htqlhdk-zap-target-$suffix"
$settings['HTQLHDK_ZAP_DOCKER_NETWORK']=$network
$settings['HTQLHDK_ZAP_ENABLED']='true'
$settings['HTQLHDK_ZAP_WORK_ROOT']=Join-Path $testRoot 'worker-work'
$settings['HTQLHDK_APP_ROOT']=$testRoot
$settings['HTQLHDK_TEST_ROOT']=$testRoot
$settings['HTQLHDK_TEST_URL']="http://127.0.0.1:$Port"
$settings['HTQLHDK_TEST_ZAP_TARGET']='http://htqlhdk-zap-target:8080/'
$settings['ASPNETCORE_ENVIRONMENT']='Development'
$settings['DOTNET_ENVIRONMENT']='Development'
$settings['Htqlhdk__ZapAutomation__PollIntervalSeconds']='2'
$settings['Htqlhdk__ZapAutomation__CleanupWorkDirectory']='false'
$image=$settings['HTQLHDK_ZAP_IMAGE']
if (-not $image) {$image=(Get-Content (Join-Path $root 'src/backend/Htqlhdk.Worker/appsettings.json') -Raw | ConvertFrom-Json).Htqlhdk.ZapAutomation.ImageReference}
$prior=@{}
$apiProcess=$null; $workerProcess=$null; $flowProcess=$null
$networkCreated=$false; $targetCreated=$false
$readyFile=Join-Path $testRoot 'live-plan-ready.json'
if (Test-Path -LiteralPath $readyFile) {Remove-Item -LiteralPath $readyFile}
try {
    foreach ($key in $settings.Keys) {$prior[$key]=[Environment]::GetEnvironmentVariable($key); [Environment]::SetEnvironmentVariable($key,$settings[$key],'Process')}
    if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {throw 'Test API port is already in use.'}
    & docker network create --internal --label htqlhdk.purpose=zap-live-test $network | Out-Null
    if ($LASTEXITCODE -ne 0) {throw 'Cannot create the isolated test network.'}; $networkCreated=$true
    $fixture=Join-Path $root 'tests/fixtures/zap-live'
    & docker run --rm -d --name $targetName --network $network --network-alias htqlhdk-zap-target --memory 128m --cpus 0.5 --security-opt no-new-privileges:true --label htqlhdk.purpose=zap-live-test --mount "type=bind,source=$fixture,target=/fixture,readonly" --entrypoint python3 $image /fixture/server.py | Out-Null
    if ($LASTEXITCODE -ne 0) {throw 'Cannot start the owned local HTTP fixture.'}; $targetCreated=$true
    $targetReady=$false
    for ($attempt=0;$attempt -lt 20;$attempt++) {
        & docker exec $targetName python3 -c "import urllib.request; assert urllib.request.urlopen('http://127.0.0.1:8080/', timeout=2).status == 200" 2>$null
        if ($LASTEXITCODE -eq 0) {$targetReady=$true; break}; Start-Sleep -Milliseconds 500
    }
    if (-not $targetReady) {throw 'The local target did not become ready.'}
    $api=Join-Path $root 'src/backend/Htqlhdk.Api/bin/Release/net10.0/Htqlhdk.Api.dll'
    & dotnet $api --seed-local
    if ($LASTEXITCODE -ne 0) {throw 'Test database seed failed.'}
    $accountsFile=Join-Path $testRoot '.codex_tmp/local-accounts.txt'
    if (-not (Test-Path -LiteralPath $accountsFile)) {
        # The existing isolated database keeps its original passwords across seeds.
        $originalAccounts=Join-Path $root '.codex_tmp/core13-tests/.codex_tmp/local-accounts.txt'
        if (-not (Test-Path -LiteralPath $originalAccounts)) {throw 'Existing isolated test account credentials are missing; no passwords were reset.'}
        New-Item -ItemType Directory -Path (Split-Path $accountsFile -Parent) -Force | Out-Null
        Copy-Item -LiteralPath $originalAccounts -Destination $accountsFile
    }
    $apiProcess=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList ('"'+$api+'" --urls '+$settings['HTQLHDK_TEST_URL']) -WindowStyle Hidden -PassThru -WorkingDirectory (Join-Path $root 'src/backend/Htqlhdk.Api') -RedirectStandardOutput (Join-Path $testRoot 'api.stdout.log') -RedirectStandardError (Join-Path $testRoot 'api.stderr.log')
    $apiReady=$false
    for ($attempt=0;$attempt -lt 30;$attempt++) {
        try {$apiReady=(Invoke-WebRequest -Uri ($settings['HTQLHDK_TEST_URL']+'/health/ready') -NoProxy -TimeoutSec 2).StatusCode -eq 200} catch {}
        if ($apiReady) {break}; Start-Sleep -Milliseconds 500
    }
    if (-not $apiReady) {throw 'The isolated test API did not become ready.'}
    $flowProcess=Start-Process -FilePath (Get-Command node).Source -ArgumentList ('"'+(Join-Path $root 'tests/core13/zap-live.mjs')+'"') -WindowStyle Hidden -PassThru -WorkingDirectory $root -RedirectStandardOutput (Join-Path $testRoot 'flow.stdout.log') -RedirectStandardError (Join-Path $testRoot 'flow.stderr.log')
    for ($attempt=0;$attempt -lt 60;$attempt++) {
        if (Test-Path -LiteralPath $readyFile) {break}
        if ($flowProcess.HasExited) {throw 'Live scan setup failed. Read zap-live-tests/flow.stderr.log.'}
        Start-Sleep -Milliseconds 500
    }
    if (-not (Test-Path -LiteralPath $readyFile)) {throw 'Live scan setup did not finish.'}
    $worker=Join-Path $root 'src/backend/Htqlhdk.Worker/bin/Release/net10.0/Htqlhdk.Worker.dll'
    $workerProcess=Start-Process -FilePath (Get-Command dotnet).Source -ArgumentList ('"'+$worker+'"') -WindowStyle Hidden -PassThru -WorkingDirectory (Join-Path $root 'src/backend/Htqlhdk.Worker') -RedirectStandardOutput (Join-Path $testRoot 'worker.stdout.log') -RedirectStandardError (Join-Path $testRoot 'worker.stderr.log')
    Write-Output 'RUNNING: actual ZAP scan of an owned HTTP target on an internal Docker network; user database is untouched.'
    for ($attempt=0;$attempt -lt 400;$attempt++) {
        if ($flowProcess.HasExited) {break}
        if ($workerProcess.HasExited) {throw 'The live test worker stopped.'}
        Start-Sleep -Seconds 1
    }
    if (-not $flowProcess.HasExited) {throw 'Live scan test timed out.'}
    Get-Content -LiteralPath (Join-Path $testRoot 'flow.stdout.log')
    if ($flowProcess.ExitCode -ne 0) {Get-Content -LiteralPath (Join-Path $testRoot 'flow.stderr.log'); throw 'Real ZAP end-to-end test failed.'}
    Write-Output 'PASS: real Docker ZAP end-to-end test completed.'
} finally {
    # Stop only processes and containers created by this invocation.
    foreach ($process in @($flowProcess,$workerProcess,$apiProcess)) {if ($process -and -not $process.HasExited) {Stop-Process -Id $process.Id}}
    if ($targetCreated) {& docker stop --time 3 $targetName | Out-Null}
    # A failed/terminated test worker might leave its one scanner container behind.
    if ($networkCreated) {
        $members=& docker network inspect $network --format '{{range .Containers}}{{.Name}} {{end}}'
        foreach ($name in ($members -split ' ')) {if ($name -match '^htqlhdk-zap-run-[a-f0-9]+$') {& docker stop --time 3 $name | Out-Null}}
        & docker network rm $network | Out-Null
    }
    foreach ($key in $prior.Keys) {
        if ($null -eq $prior[$key]) {Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue}
        else {[Environment]::SetEnvironmentVariable($key,$prior[$key],'Process')}
    }
}
