# =============================================================================
# AtelierPro - arret de l'intranet sous Windows (backend Rust + nginx)
# =============================================================================
#
# Arrete proprement le backend et nginx lances par start.ps1.
# Les donnees (data\) et les journaux (logs\) sont conserves.
# =============================================================================

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$RunDir = Join-Path $Root "run"
$LogsDir = Join-Path $Root "logs"
$BackendPidFile = Join-Path $RunDir "backend.pid"
$NginxPidFile = Join-Path $RunDir "nginx.pid"
$NginxRuntime = Join-Path $RunDir "nginx.conf"

function Write-Step($message) {
    Write-Host "[atelierpro] $message" -ForegroundColor Cyan
}

# ---------------------------------------------------------------------------
# Backend
# ---------------------------------------------------------------------------
if (Test-Path $BackendPidFile) {
    $backendId = Get-Content $BackendPidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($backendId -and (Get-Process -Id ([int]$backendId) -ErrorAction SilentlyContinue)) {
        Write-Step "Arret du backend (PID $backendId)..."
        Stop-Process -Id ([int]$backendId) -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 500
    } else {
        Write-Step "Aucun backend actif (fichier PID obsolete)."
    }
    Remove-Item $BackendPidFile -Force -ErrorAction SilentlyContinue
} else {
    Write-Step "Aucun backend a arreter."
}

# ---------------------------------------------------------------------------
# nginx
# ---------------------------------------------------------------------------
$Nginx = $null
$bundledNginx = Join-Path $Root "outils\nginx\nginx.exe"
if (Test-Path $bundledNginx) {
    $Nginx = $bundledNginx
} else {
    $nginxCommand = Get-Command nginx -ErrorAction SilentlyContinue
    if ($nginxCommand) {
        $Nginx = $nginxCommand.Source
    } else {
        $candidates = @(
            (Join-Path $Root "nginx\nginx.exe"),
            "C:\nginx\nginx.exe",
            "C:\tools\nginx\nginx.exe",
            "C:\Program Files\nginx\nginx.exe"
        )
        foreach ($candidate in $candidates) {
            if (Test-Path $candidate) {
                $Nginx = $candidate
                break
            }
        }
    }
}

if (Test-Path $NginxPidFile) {
    $nginxId = Get-Content $NginxPidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($nginxId -and (Get-Process -Id ([int]$nginxId) -ErrorAction SilentlyContinue)) {
        if ($Nginx -and (Test-Path $NginxRuntime)) {
            Write-Step "Arret de nginx (PID $nginxId)..."
            & $Nginx -c $NginxRuntime -s quit 2>$null
            Start-Sleep -Milliseconds 800
        }
        if (Get-Process -Id ([int]$nginxId) -ErrorAction SilentlyContinue) {
            Write-Step "nginx ne s'arrete pas, arret force."
            Stop-Process -Id ([int]$nginxId) -Force -ErrorAction SilentlyContinue
        }
    } else {
        Write-Step "Aucun nginx actif (fichier PID obsolete)."
    }
    Remove-Item $NginxPidFile -Force -ErrorAction SilentlyContinue
} else {
    Write-Step "Aucun nginx a arreter."
}

Write-Step "AtelierPro est arrete. Donnees et journaux conserves dans data\ et logs\."
