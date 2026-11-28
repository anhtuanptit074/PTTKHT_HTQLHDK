param([string]$OutputFile)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutputFile) { $OutputFile = Join-Path $root '.env.cloud' }
if (Test-Path -LiteralPath $OutputFile) { throw 'Configuration already exists; no changes made.' }
$runtimePassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
$adminPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
$key = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
$content = [IO.File]::ReadAllText((Join-Path $root '.env.cloud.example'))
$content = $content.Replace('REPLACE_RUNTIME_PASSWORD',$runtimePassword).Replace('REPLACE_WITH_SHARED_32_BYTE_BASE64_KEY',$key).Replace('REPLACE_WITH_STRONG_ADMIN_PASSWORD',$adminPassword)
$encoding = [Text.UTF8Encoding]::new($false)
$file = [IO.File]::Open([IO.Path]::GetFullPath($OutputFile), [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
try { $bytes = $encoding.GetBytes($content); $file.Write($bytes,0,$bytes.Length) } finally { $file.Dispose() }
Write-Output "Created private configuration: $OutputFile. Fill the database/storage placeholders and keep it out of Git."
