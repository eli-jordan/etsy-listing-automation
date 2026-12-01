<#
Restart the `etsy-listings-server` service (install_server_service.ps1) without
admin. Servy installs the service to run as you and gives your account start and
stop rights on it, so `sc.exe` needs no elevation; `servy-cli` does.

    powershell -ExecutionPolicy Bypass -File scripts\restart_server.ps1 [-Update]

-Update first fast-forwards the main checkout to origin/main and runs `uv sync`
there, so the server comes back on the latest main. Each start rebuilds the SPA
before the server listens, so the port answers a minute or two later.
#>
param(
    [switch]$Update,
    [int]$Port = 8000
)
$ErrorActionPreference = 'Stop'
$name = 'etsy-listings-server'

function Wait-ServiceState([string]$state, [int]$seconds) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ((Get-Service $name).Status -ne $state) {
        if ((Get-Date) -gt $deadline) { throw "$name did not reach $state within $seconds s" }
        Start-Sleep -Seconds 1
    }
}

if ($Update) {
    # The main worktree, whichever worktree this script runs from.
    $checkout = ((git -C $PSScriptRoot worktree list --porcelain | Select-Object -First 1) -replace '^worktree ', '') -replace '/', '\'
    git -C $checkout pull --ff-only
    if ($LASTEXITCODE) { throw "could not fast-forward $checkout" }
    Push-Location $checkout
    try { uv sync; if ($LASTEXITCODE) { throw 'uv sync failed' } } finally { Pop-Location }
}

if ((Get-Service $name).Status -ne 'Stopped') {
    sc.exe stop $name | Out-Null
    Wait-ServiceState 'Stopped' 60
}
sc.exe start $name | Out-Null
Wait-ServiceState 'Running' 120

$deadline = (Get-Date).AddSeconds(600)
do {
    Start-Sleep -Seconds 3
    try { Invoke-WebRequest "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 3 | Out-Null; $up = $true } catch { $up = $false }
} until ($up -or (Get-Date) -gt $deadline)
if (-not $up) { throw "the server did not answer on port $Port; see $env:LOCALAPPDATA\etsy-listings\server\" }
"$name is back up on port $Port"
