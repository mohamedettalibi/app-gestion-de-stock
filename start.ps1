# =============================================================================
# AtelierPro - lanceur de production sous Windows (backend Rust + nginx)
# =============================================================================
#
# Utilisation (PowerShell) :
#   .\start.ps1
#   $env:ATELIERPRO_HTTP_PORT = "8088"; .\start.ps1
#
# Script de production : il ne compile rien et n'exige ni Rust/Cargo, ni
# Node.js/npm. Il demarre le binaire Windows deja compile
# (src-tauri\target\release\atelierpro-server.exe par defaut), sert le
# frontend deja compile (dist\) via nginx et affiche l'URL intranet.
#
# Compilation (machine de developpement Windows uniquement) :
#   npm ci
#   npm run build
#   cargo build --release --manifest-path src-tauri\Cargo.toml `
#     --features server --bin atelierpro-server
# =============================================================================

$ErrorActionPreference = "Stop"

function Test-IsAdmin {
    try {
        $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
        $principal = New-Object Security.Principal.WindowsPrincipal($identity)
        return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    } catch {
        return $false
    }
}

function Test-WindowsExecutable($path) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
    try {
        $stream = [System.IO.File]::OpenRead($path)
        try {
            $first = $stream.ReadByte()
            $second = $stream.ReadByte()
        } finally {
            $stream.Dispose()
        }
        return ($first -eq 0x4D -and $second -eq 0x5A)  # "MZ" (PE Windows)
    } catch {
        return $false
    }
}

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

if ($Root.Length -gt 100) {
    Write-Warning "Chemin du projet long ($($Root.Length) caracteres). Placez-le dans un dossier court (par exemple C:\AtelierPro) pour eviter les erreurs MAX_PATH de Windows."
}

$Port = 80
if ($env:ATELIERPRO_HTTP_PORT) {
    $parsedPort = 0
    if (-not [int]::TryParse($env:ATELIERPRO_HTTP_PORT, [ref]$parsedPort)) {
        throw "ATELIERPRO_HTTP_PORT doit etre un nombre entier."
    }
    $Port = $parsedPort
}
if ($Port -lt 1 -or $Port -gt 65535) {
    throw "ATELIERPRO_HTTP_PORT doit etre compris entre 1 et 65535."
}

# Sous Windows, nginx ne peut ouvrir un port inferieur a 1024 qu'avec des
# droits administrateur. En lancement normal (double-clic sur start.bat), on
# bascule automatiquement sur 8088 plutot que d'echouer au demarrage de nginx.
if ($Port -lt 1024 -and -not (Test-IsAdmin)) {
    if ($env:ATELIERPRO_HTTP_PORT) {
        throw "Le port $Port necessite des droits administrateur. Lancez start.bat en tant qu'administrateur ou utilisez un port >= 1024 (par exemple ATELIERPRO_HTTP_PORT=8088)."
    }
    $Port = 8088
    Write-Host "[atelierpro] Port 80 reserve aux administrateurs : demarrage sur le port 8088." -ForegroundColor Yellow
}

$BackendBind = if ($env:ATELIERPRO_BIND) { $env:ATELIERPRO_BIND } else { "127.0.0.1:8080" }
$DataDir = if ($env:ATELIERPRO_DATA_DIR) { $env:ATELIERPRO_DATA_DIR } else { Join-Path $Root "data" }
$LogsDir = Join-Path $Root "logs"
$RunDir = Join-Path $Root "run"
$DistDir = Join-Path $Root "dist"
$DistIndex = Join-Path $DistDir "index.html"
$NginxSource = Join-Path $Root "nginx\nginx.conf"
$NginxRuntime = Join-Path $RunDir "nginx.conf"
$BackendPidFile = Join-Path $RunDir "backend.pid"
$NginxPidFile = Join-Path $RunDir "nginx.pid"
$BackendLog = Join-Path $LogsDir "backend.log"
$BackendErrLog = Join-Path $LogsDir "backend.err.log"

$BackendPort = ($BackendBind -split ":")[-1]
if ("$Port" -eq "$BackendPort") {
    throw "Le port nginx ($Port) ne peut pas etre identique au port du backend ($BackendPort)."
}

# Cible utilisee par nginx : une ecoute sur 0.0.0.0 (ou [::]) est jointe via la
# boucle locale.
$BackendProxy = $BackendBind
if ($BackendBind.StartsWith("0.0.0.0:")) {
    $BackendProxy = "127.0.0.1:" + $BackendBind.Substring(8)
} elseif ($BackendBind.StartsWith("[::]:")) {
    $BackendProxy = "127.0.0.1:" + $BackendBind.Substring(5)
}

function Write-Step($message) {
    Write-Host "[atelierpro] $message" -ForegroundColor Cyan
}

# ---------------------------------------------------------------------------
# 1. Verification du paquet de production (aucune compilation)
# ---------------------------------------------------------------------------
$backendCandidates = @()
if ($env:ATELIERPRO_BACKEND_BIN) {
    $backendCandidates += $env:ATELIERPRO_BACKEND_BIN
}
$backendCandidates += @(
    (Join-Path $Root "src-tauri\target\release\atelierpro-server.exe"),
    (Join-Path $Root "backend\atelierpro-server.exe"),
    (Join-Path $Root "atelierpro-server.exe")
)

$BackendBin = $null
foreach ($candidate in $backendCandidates) {
    if (Test-WindowsExecutable $candidate) {
        $BackendBin = $candidate
        break
    }
}
if (-not $BackendBin) {
    $existing = $backendCandidates |
        Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
        Select-Object -First 1
    if ($existing) {
        throw "Le binaire serveur trouve ($existing) n'est pas un executable Windows (PE/MZ). Compilez atelierpro-server.exe sous Windows avec Cargo, puis relancez start.ps1."
    }
    throw "Binaire serveur Windows introuvable. Compilez src-tauri\target\release\atelierpro-server.exe sur une machine de developpement Windows (cargo build --release --manifest-path src-tauri\Cargo.toml --features server --bin atelierpro-server), copiez-le sur le serveur ou definissez ATELIERPRO_BACKEND_BIN."
}

if (-not (Test-Path -LiteralPath $DistIndex -PathType Leaf)) {
    throw "Frontend compile introuvable ($DistIndex). Executez npm run build sur une machine de developpement Windows, puis copiez le dossier dist\ sur le serveur."
}

if (-not (Test-Path -LiteralPath $NginxSource -PathType Leaf)) {
    throw "Configuration nginx introuvable : $NginxSource"
}

$Nginx = $null
$bundledNginx = Join-Path $Root "outils\nginx\nginx.exe"
if (Test-Path -LiteralPath $bundledNginx -PathType Leaf) {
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
            if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                $Nginx = $candidate
                break
            }
        }
    }
}
if (-not $Nginx) {
    throw "nginx est introuvable. Le dossier outils\nginx\nginx.exe doit etre present, ou ajoutez nginx.exe au PATH."
}

# ---------------------------------------------------------------------------
# 2. Dossiers d'execution
# ---------------------------------------------------------------------------
New-Item -ItemType Directory -Force -Path $LogsDir, $RunDir, $DataDir | Out-Null

# ---------------------------------------------------------------------------
# 3. Demarrage du backend
# ---------------------------------------------------------------------------
if (Test-Path $BackendPidFile) {
    $oldId = Get-Content $BackendPidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($oldId) {
        $oldProcess = Get-Process -Id ([int]$oldId) -ErrorAction SilentlyContinue
        if ($oldProcess) {
            Write-Step "Arret du backend precedent (PID $oldId)..."
            Stop-Process -Id ([int]$oldId) -Force -ErrorAction SilentlyContinue
            Start-Sleep -Milliseconds 500
        }
    }
    Remove-Item $BackendPidFile -Force -ErrorAction SilentlyContinue
}

Write-Step "Demarrage du backend sur $BackendBind..."
$previousData = $env:ATELIERPRO_DATA_DIR
$previousBind = $env:ATELIERPRO_BIND
$env:ATELIERPRO_DATA_DIR = $DataDir
$env:ATELIERPRO_BIND = $BackendBind
try {
    $backend = Start-Process -FilePath $BackendBin `
        -WorkingDirectory $Root `
        -WindowStyle Hidden `
        -PassThru `
        -RedirectStandardOutput $BackendLog `
        -RedirectStandardError $BackendErrLog
} finally {
    $env:ATELIERPRO_DATA_DIR = $previousData
    $env:ATELIERPRO_BIND = $previousBind
}

if (-not $backend) {
    throw "Le backend n'a pas pu demarrer."
}
$backend.Id | Set-Content -Path $BackendPidFile -Encoding ASCII

$healthHost = $BackendBind
if ($healthHost.StartsWith("0.0.0.0:")) {
    $healthHost = "127.0.0.1:" + $healthHost.Substring(8)
} elseif ($healthHost.StartsWith("[::]:")) {
    $healthHost = "127.0.0.1:" + $healthHost.Substring(5)
}
$healthUrl = "http://$healthHost/api/health"

$healthy = $false
for ($i = 0; $i -lt 80; $i++) {
    if ($backend.HasExited) { break }
    try {
        $response = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
        if ($response.StatusCode -eq 200) {
            $healthy = $true
            break
        }
    } catch {
        # Le backend n'ecoute pas encore.
    }
    Start-Sleep -Milliseconds 250
}

if (-not $healthy) {
    Write-Warning "Le backend ne repond pas sur $healthUrl."
    if (Test-Path $BackendLog) { Get-Content $BackendLog -Tail 30 -Encoding UTF8 | Write-Host }
    if (Test-Path $BackendErrLog) { Get-Content $BackendErrLog -Tail 30 -Encoding UTF8 | Write-Host }
    Stop-Process -Id $backend.Id -Force -ErrorAction SilentlyContinue
    Remove-Item $BackendPidFile -Force -ErrorAction SilentlyContinue
    throw "Demarrage du backend interrompu. Verifiez aussi que le Visual C++ Redistributable (x64) est installe."
}
Write-Step "Backend pret (PID $($backend.Id))."

# ---------------------------------------------------------------------------
# 4. Configuration nginx d'execution
# ---------------------------------------------------------------------------
$config = [System.IO.File]::ReadAllText($NginxSource, [System.Text.Encoding]::UTF8)
$config = $config -replace '(?m)^\s*listen 80;.*$', "    listen $Port;"
# IPv6 est desactive dans la copie Windows pour eviter un echec de bind sur
# les systemes ou IPv6 n'est pas disponible.
$config = $config -replace '(?m)^\s*listen \[::\]:80;.*$', "    # listen [::]:$Port; (IPv6 desactive)"
# sendfile n'est pas supporte par nginx pour Windows : on le desactive dans la
# copie d'execution pour eviter un avertissement au demarrage.
$config = $config -replace '(?m)^\s*sendfile on;', '    sendfile off;'
$config = $config -replace '(?m)^\s*tcp_nopush on;', '    tcp_nopush off;'
$config = $config -replace 'proxy_pass http://127\.0\.0\.1:8080;', "proxy_pass http://$BackendProxy;"

# Nginx pour Windows ne recoit pas de prefixe : les chemins de la copie
# d'execution sont rendus absolus pour rester independants du dossier courant.
$distPath = $DistDir.Replace('\', '/')
$logsPath = $LogsDir.Replace('\', '/')
$runPath = $RunDir.Replace('\', '/')
$config = $config -replace 'pid\s+run/nginx\.pid;', "pid `"$runPath/nginx.pid`";"
$config = $config -replace 'error_log\s+logs/nginx-error\.log', "error_log `"$logsPath/nginx-error.log`""
$config = $config -replace 'access_log\s+logs/nginx-access\.log', "access_log `"$logsPath/nginx-access.log`""
$config = $config -replace 'root\s+dist;', "root `"$distPath`";"

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($NginxRuntime, $config, $utf8NoBom)

Write-Step "Verification de la configuration nginx..."
& $Nginx -c $NginxRuntime -t
if ($LASTEXITCODE -ne 0) { throw "La configuration nginx est invalide." }

$nginxRunning = $false
if (Test-Path $NginxPidFile) {
    $nginxId = Get-Content $NginxPidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($nginxId -and (Get-Process -Id ([int]$nginxId) -ErrorAction SilentlyContinue)) {
        $nginxRunning = $true
    }
}

if ($nginxRunning) {
    Write-Step "Rechargement de nginx..."
    & $Nginx -c $NginxRuntime -s reload
    if ($LASTEXITCODE -ne 0) { throw "Le rechargement de nginx a echoue." }
} else {
    Write-Step "Demarrage de nginx..."
    $argumentLine = '-c "' + $NginxRuntime + '"'
    Start-Process -FilePath $Nginx -ArgumentList $argumentLine -WorkingDirectory $Root -WindowStyle Hidden | Out-Null
}

for ($i = 0; $i -lt 20; $i++) {
    if (Test-Path $NginxPidFile) { break }
    Start-Sleep -Milliseconds 100
}

$nginxOk = $false
if (Test-Path $NginxPidFile) {
    $nginxId = Get-Content $NginxPidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($nginxId -and (Get-Process -Id ([int]$nginxId) -ErrorAction SilentlyContinue)) {
        $nginxOk = $true
    }
}
if (-not $nginxOk) {
    Write-Warning "nginx ne semble pas avoir demarre. Consultez $LogsDir\nginx-error.log."
    throw "Demarrage de nginx interrompu."
}

# ---------------------------------------------------------------------------
# 5. URL finale
# ---------------------------------------------------------------------------
$url = if ($Port -eq 80) { "http://localhost/" } else { "http://localhost:$Port/" }
$lanAddresses = @()
try {
    $lanAddresses = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -ExpandProperty IPAddress)
} catch {
    # Commande indisponible sur certaines editions : l'URL locale suffit.
}
Write-Step "AtelierPro est disponible sur : $url"
if ($lanAddresses.Count -gt 0) {
    $portSuffix = if ($Port -eq 80) { "" } else { ":$Port" }
    foreach ($ip in $lanAddresses) {
        Write-Step "Acces reseau intranet : http://${ip}${portSuffix}/"
    }
}
Write-Step "API locale : http://$BackendBind/api/health"
Write-Step "Journaux : $LogsDir\backend.log et $LogsDir\nginx-error.log"
Write-Step "Arret : .\stop.ps1"
