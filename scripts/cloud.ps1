param(
    [ValidateSet('Migrate','BootstrapAdmin','CheckStorage','Worker')][string]$Action = 'Worker',
    [string]$EnvironmentFile
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'use-local-tools.ps1')
$root = Split-Path -Parent $PSScriptRoot
if (-not $EnvironmentFile) { $EnvironmentFile = Join-Path $root '.env.cloud' }
if (-not (Test-Path -LiteralPath $EnvironmentFile)) { throw 'Create .env.cloud from .env.cloud.example first.' }
$prior = @{}
$buildEnvironment = @('DOTNET_ENVIRONMENT','ASPNETCORE_ENVIRONMENT','HTQLHDK_APP_ROOT','HTQLHDK_ZAP_WORK_ROOT')
try {
    foreach ($line in Get-Content -LiteralPath $EnvironmentFile -Encoding UTF8) {
        if ($line -match '^(HTQLHDK_[A-Z0-9_]+)=(.*)$') {
            $name = $matches[1]
            $prior[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
            [Environment]::SetEnvironmentVariable($name, $matches[2], 'Process')
        }
    }
    foreach ($name in $buildEnvironment) { $prior[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
    $env:DOTNET_ENVIRONMENT = 'Production'
    $env:ASPNETCORE_ENVIRONMENT = 'Production'
    $env:HTQLHDK_APP_ROOT = $root
    $env:HTQLHDK_ZAP_WORK_ROOT = Join-Path $root 'local-data/cloud/zap-work'
    if ($env:HTQLHDK_ENVIRONMENT -ne 'Production' -or $env:HTQLHDK_SCHEMA_MODEL -ne 'core13' -or $env:HTQLHDK_STORAGE_PROVIDER -ne 'S3') { throw 'Cloud setup requires Production, core13 and S3.' }
    $project = if ($Action -eq 'Worker') { 'Htqlhdk.Worker' } else { 'Htqlhdk.Api' }
    Push-Location $root
    try {
        & dotnet build "src/backend/$project/$project.csproj" -c Release
        if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
        $dll = Join-Path $root "src/backend/$project/bin/Release/net10.0/$project.dll"
        if ($Action -eq 'Worker') {
            & docker info --format '{{.ServerVersion}}'
            if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop (Linux containers) first.' }
            # The worker needs runtime access only. Do not pass setup credentials on.
            foreach ($name in @('HTQLHDK_MIGRATION_DATABASE_URL','HTQLHDK_DB_APP_PASSWORD','HTQLHDK_BOOTSTRAP_ADMIN_USERNAME','HTQLHDK_BOOTSTRAP_ADMIN_PASSWORD')) {
                if (-not $prior.ContainsKey($name)) { $prior[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
                [Environment]::SetEnvironmentVariable($name, $null, 'Process')
            }
            & dotnet $dll
        }
        elseif ($Action -eq 'Migrate') { & dotnet $dll --migrate }
        elseif ($Action -eq 'CheckStorage') { & dotnet $dll --check-storage }
        else { & dotnet $dll --bootstrap-admin }
        if ($LASTEXITCODE -ne 0) { throw "Cloud action failed: $Action" }
    }
    finally { Pop-Location }
}
finally {
    foreach ($name in $prior.Keys) { [Environment]::SetEnvironmentVariable($name, $prior[$name], 'Process') }
}
