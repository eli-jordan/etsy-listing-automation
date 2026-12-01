<#
Install (or reinstall) the Servy service that keeps `etsy-listings ui` running
from the clone's main checkout: it starts at boot, and Servy restarts the
server whenever it exits. Run from an elevated PowerShell:

    powershell -ExecutionPolicy Bypass -File scripts\install_server_service.ps1

Servy (`winget install aelassas.Servy`) must be installed. The service runs as
you, so Windows needs your account password: the script prompts for it, or
reads it from -PasswordFile (deleted after use). Restart it without admin with
scripts\restart_server.ps1 (`sc.exe stop|start etsy-listings-server`); the
startup type is in Servy Manager or `sc config`, both elevated.
#>
param(
    [int]$Port = 8000,
    [string]$Root = [Environment]::GetEnvironmentVariable('ETSY_LISTINGS_ROOT', 'User'),
    [string]$PasswordFile
)
$ErrorActionPreference = 'Stop'
$name = 'etsy-listings-server'
$servy = 'C:\Program Files\Servy\servy-cli.exe'
$uv = (Get-Command uv).Source
# The main worktree, whichever worktree this script runs from.
$checkout = ((git -C $PSScriptRoot worktree list --porcelain | Select-Object -First 1) -replace '^worktree ', '') -replace '/', '\'
$logs = Join-Path $env:LOCALAPPDATA 'etsy-listings\server'
New-Item -ItemType Directory -Force $logs | Out-Null
if (-not $Root) { throw 'Set ETSY_LISTINGS_ROOT or pass -Root: a service has no workspace to discover' }

# A service gets the machine environment only, so add the user PATH (uv, node,
# and the Codex, Claude and Grok CLIs) the way a login shell would.
function ConvertTo-ServyValue([string]$value) { $value -replace '\\', '\\' -replace ';', '\;' -replace '=', '\=' }
$userPath = [Environment]::GetEnvironmentVariable('PATH', 'User').TrimEnd(';')
$envVars = "ETSY_LISTINGS_ROOT=$(ConvertTo-ServyValue $Root);PATH=%PATH%\;$(ConvertTo-ServyValue $userPath)"

if ($PasswordFile) {
    $env:SERVY_PASSWORD = (Get-Content -Raw $PasswordFile).TrimEnd("`r", "`n")
    Remove-Item $PasswordFile
} else {
    $secure = Read-Host "Windows password for $env:USERNAME" -AsSecureString
    $env:SERVY_PASSWORD = [Net.NetworkCredential]::new('', $secure).Password
}

if ((& $servy status -n $name) -notmatch 'NotInstalled') {
    & $servy stop -n $name | Out-Null
    & $servy uninstall -n $name | Out-Null
}
& $servy install -n $name --displayName 'Etsy listings server' `
    -d "etsy-listings ui on port $Port from $checkout" `
    -p $uv --startupDir $checkout --params "run etsy-listings ui --port $Port" `
    --startupType Automatic --startTimeout 120 --stopTimeout 30 `
    --user ".\$env:USERNAME" --envVars $envVars `
    --stdout "$logs\server.log" --stderr "$logs\server.log" `
    --enableSizeRotation --rotationSize 10 --maxRotations 3 `
    --enableHealth --heartbeatInterval 5 --maxFailedChecks 1 `
    --recoveryAction RestartProcess --recoveryOnCleanExit --maxRestartAttempts 0 `
    --preLaunchPath $uv --preLaunchStartupDir $checkout `
    --preLaunchParams 'run --no-project python scripts\frontend_gate.py build' `
    --preLaunchStdout "$logs\ui-build.log" --preLaunchStderr "$logs\ui-build.log" `
    --preLaunchTimeout 600 --preLaunchIgnoreFailure
Remove-Item Env:SERVY_PASSWORD
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& $servy start -n $name
