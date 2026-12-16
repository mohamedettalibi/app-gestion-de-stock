# =============================================================================
# AtelierPro - demarrage de l'intranet sous Windows (backend Rust + nginx)
# =============================================================================
#
# Utilisation (PowerShell) :
#   .\start.ps1
#   $env:ATELIERPRO_HTTP_PORT = "8088"; .\start.ps1
#
# Le script verifie cargo, node/npm et nginx, compile le frontend et le serveur
# Rust, lance le backend en arriere-plan puis demarre (ou recharge) nginx.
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
$NginxSource = Join-Path $Root "nginx\nginx.conf"
$NginxRuntime = Join-Path $RunDir "nginx.conf"
$BackendPidFile = Join-Path $RunDir "backend.pid"
$NginxPidFile = Join-Path $RunDir "nginx.pid"
$BackendLog = Join-Path $LogsDir "backend.log"
$BackendErrLog = Join-Path $LogsDir "backend.err.log"
$BackendBin = Join-Path $Root "src-tauri\target\release\atelierpro-server.exe"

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

function Require-Command($name, $hint) {
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        throw "$name est introuvable. $hint"
    }
}

# ---------------------------------------------------------------------------
# 1. Verification des outils
# ---------------------------------------------------------------------------
$cargoHome = Join-Path $env:USERPROFILE ".cargo\bin"
if (Test-Path (Join-Path $cargoHome "cargo.exe")) {
    $env:PATH = "$cargoHome;$env:PATH"
}

# Outils portables fournis dans outils\ : le Node.js embarque est prioritaire
# pour garantir la version attendue par le projet.
$bundledNode = Join-Path $Root "outils\nodejs"
if (Test-Path (Join-Path $bundledNode "node.exe")) {
    $env:PATH = "$bundledNode;$env:PATH"
}

Require-Command "cargo" "Installez Rust avec outils\installer.bat (ou depuis https://rustup.rs/)."
Require-Command "rustc" "Installez Rust avec outils\installer.bat (ou depuis https://rustup.rs/)."
Require-Command "node" "Installez Node.js avec outils\installer.bat (ou depuis https://nodejs.org/)."
Require-Command "npm" "Installez Node.js avec outils\installer.bat (npm est inclus)."

# Vite 7 exige Node.js 20.19+ (ou 22.12+). Le Node.js fourni dans outils\nodejs
# est prioritaire ; ce controle evite un echec obscur si un vieux Node est utilise.
$nodeVersion = (& node.exe --version 2>$null | Out-String).Trim()
if ($nodeVersion -match '^v(\d+)\.(\d+)\.') {
    $nodeMajor = [int]$Matches[1]
    $nodeMinor = [int]$Matches[2]
    if ($nodeMajor -lt 20 -or ($nodeMajor -eq 20 -and $nodeMinor -lt 19)) {
        throw "Node.js $nodeVersion est trop ancien : Vite 7 exige Node.js 20.19 ou superieur. Utilisez le Node.js fourni dans outils\nodejs."
    }
} else {
    Write-Warning "Version de Node.js illisible ($nodeVersion)."
}

# Tauri 2.13 et rusqlite 0.41 exigent Rust 1.92+.
$rustVersion = (& rustc --version 2>$null | Out-String).Trim()
if ($rustVersion -match 'rustc (\d+)\.(\d+)\.') {
    $rustMajor = [int]$Matches[1]
    $rustMinor = [int]$Matches[2]
    if ($rustMajor -lt 1 -or ($rustMajor -eq 1 -and $rustMinor -lt 92)) {
        throw "Rust $rustVersion est trop ancien : Rust 1.92+ est requis. Lancez outils\installer.bat pour mettre a jour la toolchain."
    }
} else {
    Write-Warning "Version de Rust illisible ($rustVersion)."
}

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
if (-not $Nginx) {
    throw "nginx est introuvable. Lancez outils\installer.bat (nginx est fourni dans outils\nginx), ou ajoutez nginx.exe au PATH."
}

# ---------------------------------------------------------------------------
# 2. Dependances et build frontend
# ---------------------------------------------------------------------------
$nodeModules = Join-Path $Root "node_modules"
$lockFile = Join-Path $Root "package-lock.json"

# Un dossier node_modules peut exister sans etre utilisable sous Windows :
# - copie depuis Linux/macOS (les binaires .bin/tsc.cmd et esbuild sont absents
#   ou incompatibles) ;
# - installation faite avec --omit=dev (typescript et vite manquent).
# On verifie donc la presence reelle des outils de build, pas seulement le dossier.
function Test-NpmBuildTools {
    if (-not (Test-Path $nodeModules)) { return $false }
    $tsc = Join-Path $nodeModules ".bin\tsc.cmd"
    $vite = Join-Path $nodeModules ".bin\vite.cmd"
    return ((Test-Path $tsc) -and (Test-Path $vite))
}

$needInstall = -not (Test-NpmBuildTools)
if (-not $needInstall) {
    $marker = Join-Path $nodeModules ".package-lock.json"
    if ((Test-Path $lockFile) -and
        ((-not (Test-Path $marker)) -or
         ((Get-Item $lockFile).LastWriteTimeUtc -gt (Get-Item $marker).LastWriteTimeUtc))) {
        $needInstall = $true
    }
}

if ($needInstall) {
    if (Test-Path $nodeModules) {
        Write-Step "Dependances npm incompletes ou venant d'un autre systeme : reinstallation propre..."
    } else {
        Write-Step "Installation des dependances npm..."
    }
    # --include=dev force l'installation de typescript/vite meme si NODE_ENV ou
    # la configuration npm imposent une installation de production.
    if (Test-Path $lockFile) {
        # Suppression explicite : un node_modules copie depuis Linux contient des
        # liens symboliques que npm ci ne remplace pas toujours correctement.
        if (Test-Path $nodeModules) {
            Remove-Item -LiteralPath $nodeModules -Recurse -Force -ErrorAction SilentlyContinue
        }
        & npm.cmd ci --include=dev
        if ($LASTEXITCODE -ne 0) {
            Write-Warning "npm ci a echoue (fichiers verrouilles ou verrou desynchronise), nouvelle tentative avec npm install..."
            Remove-Item -LiteralPath $nodeModules -Recurse -Force -ErrorAction SilentlyContinue
            & npm.cmd install --include=dev
        }
    } else {
        if (Test-Path $nodeModules) {
            Remove-Item -LiteralPath $nodeModules -Recurse -Force -ErrorAction SilentlyContinue
        }
        & npm.cmd install --include=dev
    }
    if ($LASTEXITCODE -ne 0) { throw "L'installation des dependances npm a echoue." }
    if (-not (Test-NpmBuildTools)) {
        throw "Les outils de build (typescript/vite) restent introuvables apres installation. Verifiez la connexion reseau puis relancez start.bat."
    }
} else {
    Write-Step "Dependances npm deja presentes."
}

Write-Step "Compilation du frontend (npm run build)..."
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "npm run build a echoue." }

# ---------------------------------------------------------------------------
# 3. Build du serveur Rust
# ---------------------------------------------------------------------------
Write-Step "Compilation du serveur Rust en release..."
& cargo build --release --manifest-path (Join-Path $Root "src-tauri\Cargo.toml") --features server --bin atelierpro-server
if ($LASTEXITCODE -ne 0) { throw "La compilation du serveur Rust a echoue." }
if (-not (Test-Path $BackendBin)) {
    throw "Binaire serveur introuvable apres compilation : $BackendBin"
}

# ---------------------------------------------------------------------------
# 4. Dossiers d'execution
# ---------------------------------------------------------------------------
New-Item -ItemType Directory -Force -Path $LogsDir, $RunDir, $DataDir | Out-Null

# ---------------------------------------------------------------------------
# 5. Demarrage du backend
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
    throw "Demarrage du backend interrompu."
}
Write-Step "Backend pret (PID $($backend.Id))."

# ---------------------------------------------------------------------------
# 6. Configuration nginx d'execution
# ---------------------------------------------------------------------------
if (-not (Test-Path $NginxSource)) {
    throw "Configuration nginx introuvable : $NginxSource"
}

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
$distPath = (Join-Path $Root "dist").Replace('\', '/')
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
# 7. URL finale
# ---------------------------------------------------------------------------
$url = if ($Port -eq 80) { "http://localhost/" } else { "http://localhost:$Port/" }
Write-Step "AtelierPro est disponible sur : $url"
Write-Step "API locale : http://$BackendBind/api/health"
Write-Step "Journaux : $LogsDir\backend.log et $LogsDir\nginx-error.log"
Write-Step "Arret : .\stop.ps1"
