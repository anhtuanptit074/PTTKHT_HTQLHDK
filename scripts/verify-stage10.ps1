$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

. (Join-Path $PSScriptRoot 'use-local-tools.ps1')

$root = Split-Path -Parent $PSScriptRoot
$failures = [System.Collections.Generic.List[string]]::new()

function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { $script:failures.Add($Message) }
}

$requiredFiles = @(
    '.editorconfig', '.gitattributes', '.gitignore', '.env.local.example',
    'global.json', 'Directory.Build.props', 'NuGet.Config', 'HTQLHDK.slnx', 'compose.yaml',
    'Dockerfile', '.dockerignore', 'render.yaml', '.env.cloud.example',
    'src/frontend/vercel.json', 'scripts/cloud.ps1', 'scripts/new-cloud-config.ps1',
    'src/backend/Htqlhdk.Api/Htqlhdk.Api.csproj',
    'src/backend/Htqlhdk.Worker/Htqlhdk.Worker.csproj',
    'src/frontend/package.json', 'src/frontend/package-lock.json',
    'ops/core-migrations/V001__core13.sql', 'ops/core-migrations/V001__manifest.json',
    'ops/core-migrations/V002__core_integrity.sql', 'ops/core-migrations/V002__manifest.json',
    'ops/core-migrations/V003__review_workflow.sql', 'ops/core-migrations/V003__manifest.json',
    'ops/core-migrations/V004__website_ownership.sql', 'ops/core-migrations/V004__manifest.json',
    '.github/workflows/ci.yml', '.github/workflows/dependency-review.yml'
)

foreach ($relativePath in $requiredFiles) {
    Assert-True (Test-Path -LiteralPath (Join-Path $root $relativePath)) "Missing $relativePath"
}

$globalJson = Get-Content -Raw -LiteralPath (Join-Path $root 'global.json') | ConvertFrom-Json
Assert-True ($globalJson.sdk.version -eq '10.0.400') 'global.json must pin .NET SDK 10.0.400.'
Assert-True (-not $globalJson.sdk.allowPrerelease) 'Prerelease .NET SDK must be disabled.'

$packageJson = Get-Content -Raw -LiteralPath (Join-Path $root 'src/frontend/package.json') | ConvertFrom-Json
$allVersions = @($packageJson.dependencies.PSObject.Properties.Value) + @($packageJson.devDependencies.PSObject.Properties.Value)
foreach ($version in $allVersions) {
    Assert-True ($version -match '^\d+\.\d+\.\d+$') "Frontend dependency is not exact: $version"
}

foreach ($version in @('V001','V002','V003','V004')) {
    $manifest = Get-Content -Raw -LiteralPath (Join-Path $root "ops/core-migrations/${version}__manifest.json") | ConvertFrom-Json
    $path = Join-Path $root $manifest.file
    Assert-True (Test-Path -LiteralPath $path) "Missing migration: $($manifest.file)"
    if (Test-Path -LiteralPath $path) {
        $text = [IO.File]::ReadAllText($path).Replace("`r`n","`n").Replace("`r","`n")
        $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($text))).ToLowerInvariant()
        Assert-True ($hash -eq $manifest.sha256) "Migration checksum mismatch: $version"
    }
}

$textExtensions = @('.cs', '.csproj', '.json', '.js', '.ts', '.tsx', '.yml', '.yaml', '.md', '.ps1', '.psql', '.sql', '.env', '.example')
$scanFiles = Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
    $_.FullName -notmatch '[\\/](\.git|node_modules|bin|obj|dist|coverage|\.codex_tmp|\.docx_review)[\\/]' -and
    $textExtensions -contains $_.Extension.ToLowerInvariant()
}
$secretPatterns = @(
    'AKIA[0-9A-Z]{16}',
    'gh[pousr]_[A-Za-z0-9]{30,}',
    '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----',
    '(?i)Bearer\s+[A-Za-z0-9._-]{24,}'
)
foreach ($file in $scanFiles) {
    $content = Get-Content -Raw -LiteralPath $file.FullName -ErrorAction SilentlyContinue
    foreach ($pattern in $secretPatterns) {
        Assert-True (-not ($content -match $pattern)) "Potential secret in $($file.FullName): pattern $pattern"
    }
}

$unsafeReports = @(Get-ChildItem -LiteralPath $root -Recurse -File -Include '*.har', '*.zap', '*.session' | Where-Object {
    $_.FullName -notmatch '[\\/]tests[\\/]fixtures[\\/]zap[\\/]'
})
Assert-True ($unsafeReports.Count -eq 0) 'Raw scanner/session file found outside sanitized test fixtures.'

$compose = Get-Content -Raw -LiteralPath (Join-Path $root 'compose.yaml')
Assert-True ($compose -match 'postgres:17\.11-alpine3\.24@sha256:[a-f0-9]{64}') 'PostgreSQL image must be tag-and-digest pinned.'
Assert-True ($compose -notmatch '(?im)^\s*POSTGRES_PASSWORD:\s*(?!\$\{)\S') 'Compose must not contain a literal database password.'

$pgliteRuntime = Join-Path $root 'src/frontend/node_modules/@electric-sql/pglite/dist/index.js'
Assert-True (Test-Path -LiteralPath $pgliteRuntime) 'PGlite runtime missing; run npm ci in src/frontend first.'
if (Test-Path -LiteralPath $pgliteRuntime) {
    & node (Join-Path $root 'ops/core-migrations/verify-core13.mjs') $pgliteRuntime
    if ($LASTEXITCODE -ne 0) { $failures.Add('Core13 migration/schema guards failed.') }
}

if ($failures.Count -gt 0) {
    $failures | ForEach-Object { Write-Error $_ }
    exit 1
}

Write-Output "PASS: $($requiredFiles.Count) application files present."
Write-Output 'PASS: toolchains and frontend dependencies are version-pinned; migration checksums match.'
Write-Output 'PASS: high-confidence secret patterns and unsafe scanner artifacts not found.'
