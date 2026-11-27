param(
  [string]$OutputDirectory = "dist"
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$Manifest = Get-Content -LiteralPath (Join-Path $ProjectRoot "manifest.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$OutputPath = Join-Path $ProjectRoot $OutputDirectory
$StagePath = Join-Path $OutputPath "stage"
$ZipPath = Join-Path $OutputPath ("doi-literature-enhancer-" + $Manifest.version + ".zip")
$XpiPath = Join-Path $OutputPath ("doi-literature-enhancer-" + $Manifest.version + ".xpi")

if (Test-Path -LiteralPath $StagePath) { Remove-Item -LiteralPath $StagePath -Recurse -Force }
New-Item -ItemType Directory -Path $StagePath -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $ProjectRoot "manifest.json") -Destination $StagePath
Copy-Item -LiteralPath (Join-Path $ProjectRoot "bootstrap.js") -Destination $StagePath
Copy-Item -LiteralPath (Join-Path $ProjectRoot "prefs.js") -Destination $StagePath
$RuntimeFiles = @(
  "core.js",
  "chrome-verifier.js",
  "doi-enhancer.js",
  "preferences.js",
  "preferences.xhtml"
)
foreach ($RuntimeFile in $RuntimeFiles) {
  Copy-Item -LiteralPath (Join-Path $ProjectRoot (Join-Path "content" $RuntimeFile)) -Destination $StagePath
}
foreach ($IconSize in 48, 96, 256) {
  Copy-Item -LiteralPath (Join-Path $ProjectRoot (Join-Path "assets" ("icon" + $IconSize + ".png"))) -Destination $StagePath
}

if (Test-Path -LiteralPath $ZipPath) { Remove-Item -LiteralPath $ZipPath -Force }
if (Test-Path -LiteralPath $XpiPath) { Remove-Item -LiteralPath $XpiPath -Force }
Compress-Archive -Path (Join-Path $StagePath "*") -DestinationPath $ZipPath -CompressionLevel Optimal
Move-Item -LiteralPath $ZipPath -Destination $XpiPath
Remove-Item -LiteralPath $StagePath -Recurse -Force
Write-Output $XpiPath
