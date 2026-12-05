param(
    [string]$Version = ""
)

$ErrorActionPreference = "Stop"

if (-not $Version) {
    $match = Select-String -Path "md_viewer.py" -Pattern 'APP_VERSION\s*=\s*"([^"]+)"'
    $Version = $match.Matches[0].Groups[1].Value
}
$Version = $Version.TrimStart("v", "V")

Write-Host "Building MarkHarbor v$Version for Windows..."

python -m pip install --upgrade pip
python -m pip install pywebview pyinstaller

if (Test-Path "build") { Remove-Item -Recurse -Force "build" }
if (Test-Path "dist")  { Remove-Item -Recurse -Force "dist" }

$exeName = "MarkHarbor-$Version-win64"

pyinstaller `
    --noconfirm `
    --clean `
    --onefile `
    --windowed `
    --name $exeName `
    --icon "static/icon.ico" `
    --add-data "static;static" `
    --collect-submodules webview `
    --collect-data webview `
    md_viewer.py

$outPath = Join-Path "dist" "$exeName.exe"
if (-not (Test-Path $outPath)) {
    throw "Build failed: $outPath not found"
}

Write-Host "Built standalone Windows executable: $outPath"
