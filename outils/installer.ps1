# =============================================================================
# AtelierPro - installation des outils Windows (dossier outils\)
# =============================================================================
# Usage :
#   .\outils\installer.ps1
#   .\outils\installer.ps1 -SkipBuildTools -SkipWebView2
#
# - nginx et Node.js sont deja inclus dans outils\archives et sont extraits
#   automatiquement dans outils\nginx et outils\nodejs (aucune installation).
# - Rust est installe dans le profil de l'utilisateur courant.
# - Visual Studio Build Tools (compilateur C++ MSVC) et WebView2 sont installes
#   au niveau machine : une fenetre UAC peut s'afficher.
# - Une connexion Internet est necessaire pour Rust, Build Tools et WebView2.
# =============================================================================

param(
    [switch]$SkipBuildTools,
    [switch]$SkipWebView2,
    [switch]$SkipVcRedist
)

$ErrorActionPreference = "Stop"

$Outils = $PSScriptRoot
$Root = Split-Path -Parent $Outils
$Archives = Join-Path $Outils "archives"
$UserProfile = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
$ProgramFilesX86 = if (${env:ProgramFiles(x86)}) { ${env:ProgramFiles(x86)} } else { $env:ProgramFiles }
$NginxDir = Join-Path $Outils "nginx"
$NodeDir = Join-Path $Outils "nodejs"
$NginxZip = Join-Path $Archives "nginx-1.30.8.zip"
$NodeZip = Join-Path $Archives "node-v22.23.5-win-x64.zip"
$RustupInit = Join-Path $Archives "rustup-init.exe"
$VsInstaller = Join-Path $Archives "vs_buildtools.exe"
$VcRedist = Join-Path $Archives "vc_redist.x64.exe"
$WebViewInstaller = Join-Path $Archives "MicrosoftEdgeWebView2Setup.exe"

function Write-Step($message) { Write-Host "[atelierpro] $message" -ForegroundColor Cyan }
function Write-Ok($message) { Write-Host "[ok] $message" -ForegroundColor Green }
function Write-Warn($message) { Write-Host "[attention] $message" -ForegroundColor Yellow }

# Retire la marque "fichier telecharge" pour eviter les blocages SmartScreen
# sur les executeurs presents dans outils\archives.
Get-ChildItem -LiteralPath $Archives -Filter *.exe -ErrorAction SilentlyContinue |
    Unblock-File -ErrorAction SilentlyContinue

# -----------------------------------------------------------------------------
# Extraction des outils portables (nginx, Node.js)
# -----------------------------------------------------------------------------
function Expand-ToolZip($zip, $destination) {
    if (-not (Test-Path -LiteralPath $zip)) {
        throw "Archive introuvable : $zip"
    }
    New-Item -ItemType Directory -Force -Path $destination | Out-Null
    $tar = Get-Command tar.exe -ErrorAction SilentlyContinue
    if ($tar) {
        & $tar.Source -xf $zip -C $destination --strip-components=1
        if ($LASTEXITCODE -ne 0) {
            throw "Extraction impossible : $zip"
        }
        return
    }
    $temp = Join-Path $env:TEMP ("atelierpro-extract-" + [guid]::NewGuid().ToString("N"))
    New-Item -ItemType Directory -Force -Path $temp | Out-Null
    try {
        Expand-Archive -LiteralPath $zip -DestinationPath $temp -Force
        $entries = @(Get-ChildItem -LiteralPath $temp)
        if ($entries.Count -ne 1 -or -not $entries[0].PSIsContainer) {
            throw "Structure d'archive inattendue : $zip"
        }
        Copy-Item -Path (Join-Path $entries[0].FullName "*") -Destination $destination -Recurse -Force
    } finally {
        Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
    }
}

if (-not (Test-Path (Join-Path $NginxDir "nginx.exe")) -or
    -not (Test-Path (Join-Path $NginxDir "conf\nginx.conf"))) {
    Write-Step "Extraction de nginx 1.30.8..."
    Expand-ToolZip $NginxZip $NginxDir
    Write-Ok "nginx extrait dans outils\nginx."
} else {
    Write-Ok "nginx deja extrait."
}

if (-not (Test-Path (Join-Path $NodeDir "node.exe")) -or
    -not (Test-Path (Join-Path $NodeDir "npm.cmd"))) {
    Write-Step "Extraction de Node.js 22.23.5..."
    Expand-ToolZip $NodeZip $NodeDir
    Write-Ok "Node.js extrait dans outils\nodejs."
} else {
    Write-Ok "Node.js deja extrait."
}

# -----------------------------------------------------------------------------
# Rust (cargo, rustc) - installation par utilisateur
# -----------------------------------------------------------------------------
$CargoBin = Join-Path $UserProfile ".cargo\bin"
$CargoExe = Join-Path $CargoBin "cargo.exe"
$RustupExe = Join-Path $CargoBin "rustup.exe"

if (-not (Test-Path $CargoExe)) {
    if (-not (Test-Path $RustupInit)) {
        throw "rustup-init.exe introuvable dans outils\archives."
    }
    Write-Step "Installation de Rust (toolchain MSVC, profil utilisateur)..."
    & $RustupInit -y --default-toolchain stable-x86_64-pc-windows-msvc --profile default
    if ($LASTEXITCODE -ne 0) {
        throw "L'installation de Rust a echoue (code $LASTEXITCODE)."
    }
    Write-Ok "Rust installe dans $CargoBin."
} else {
    Write-Ok "Rust est deja installe."
}

if ((Test-Path $CargoBin) -and (($env:PATH -split ';') -notcontains $CargoBin)) {
    $env:PATH = "$CargoBin;$env:PATH"
}

if (Test-Path $RustupExe) {
    Write-Step "Verification de la toolchain MSVC..."
    $active = (& $RustupExe show active-toolchain 2>$null | Out-String).Trim()
    if ($active -notlike "stable-x86_64-pc-windows-msvc*") {
        & $RustupExe default stable-x86_64-pc-windows-msvc
        if ($LASTEXITCODE -ne 0) {
            Write-Warn "Impossible de definir la toolchain MSVC. Verifiez votre connexion Internet."
        }
    }

    # Les dependances actuelles (Tauri 2.13, rusqlite 0.41) exigent Rust 1.92+.
    # On ne met a jour que si la toolchain installee est trop ancienne.
    $RustcExe = Join-Path $CargoBin "rustc.exe"
    $needRustUpdate = $true
    if (Test-Path $RustcExe) {
        $rustVersion = (& $RustcExe --version 2>$null | Out-String).Trim()
        if ($rustVersion -match 'rustc (\d+)\.(\d+)\.') {
            $rustMajor = [int]$Matches[1]
            $rustMinor = [int]$Matches[2]
            $needRustUpdate = ($rustMajor -lt 1) -or ($rustMajor -eq 1 -and $rustMinor -lt 92)
        }
    }
    if ($needRustUpdate) {
        Write-Step "Mise a jour de Rust stable (1.92+ requis)..."
        & $RustupExe update stable-x86_64-pc-windows-msvc 2>$null | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Warn "Mise a jour Rust impossible (connexion Internet indisponible ?). Une version >= 1.92 est requise pour compiler."
        }
    }

    & $RustupExe component add rustfmt clippy 2>$null | Out-Null
}

# -----------------------------------------------------------------------------
# Visual Studio Build Tools (compilateur C++ MSVC + Windows SDK)
# -----------------------------------------------------------------------------
function Get-MsvcPath {
    if (-not $ProgramFilesX86) { return $null }
    $vswhere = Join-Path $ProgramFilesX86 "Microsoft Visual Studio\Installer\vswhere.exe"
    if (-not (Test-Path $vswhere)) { return $null }
    $path = & $vswhere -latest -products * `
        -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 `
        -property installationPath 2>$null
    if ($path) { return ($path | Select-Object -First 1) }
    return $null
}

$MsvcPath = Get-MsvcPath
if ($MsvcPath) {
    Write-Ok "Visual Studio Build Tools deja installes : $MsvcPath"
} elseif ($SkipBuildTools) {
    Write-Warn "Installation des Build Tools ignoree (-SkipBuildTools)."
} else {
    Write-Step "Installation de Visual Studio Build Tools (C++)."
    Write-Warn "Cette etape telecharge plusieurs Go et peut durer 20 a 40 minutes."
    $vsArgs = "--quiet --wait --norestart --nocache " +
              "--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
    try {
        $proc = Start-Process -FilePath $VsInstaller -ArgumentList $vsArgs `
            -Verb RunAs -Wait -PassThru
        if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne 3010) {
            throw "vs_buildtools.exe a retourne le code $($proc.ExitCode)."
        }
        if ($proc.ExitCode -eq 3010) {
            Write-Warn "Un redemarrage de Windows est recommande pour finaliser l'installation."
        }
        Write-Ok "Visual Studio Build Tools installes."
    } catch {
        Write-Warn "Installation des Build Tools interrompue : $($_.Exception.Message)"
        Write-Warn "Relancez ce script en administrateur, ou installez la charge de travail"
        Write-Warn "'Developpement Desktop en C++' depuis Visual Studio Installer."
    }
}

# -----------------------------------------------------------------------------
# Visual C++ Redistributable (necessaire pour executer les binaires Rust MSVC)
# -----------------------------------------------------------------------------
function Get-VcRuntimeInstalled {
    $keys = @(
        "HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64",
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes\x64"
    )
    foreach ($key in $keys) {
        if (Test-Path $key) {
            $installed = (Get-ItemProperty -Path $key -Name Installed -ErrorAction SilentlyContinue).Installed
            if ($installed -eq 1) { return $true }
        }
    }
    return $false
}

if (Get-VcRuntimeInstalled) {
    Write-Ok "Visual C++ Redistributable (x64) deja installe."
} elseif ($SkipVcRedist) {
    Write-Warn "Installation du VC++ Redistributable ignoree (-SkipVcRedist)."
} else {
    Write-Step "Installation du Visual C++ Redistributable (x64)..."
    try {
        $proc = Start-Process -FilePath $VcRedist `
            -ArgumentList "/install /quiet /norestart" `
            -Verb RunAs -Wait -PassThru
        if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne 1638 -and $proc.ExitCode -ne 3010) {
            throw "vc_redist.x64.exe a retourne le code $($proc.ExitCode)."
        }
        if ($proc.ExitCode -eq 3010) {
            Write-Warn "Un redemarrage de Windows est recommande."
        }
        Write-Ok "Visual C++ Redistributable installe."
    } catch {
        Write-Warn "Installation du VC++ Redistributable interrompue : $($_.Exception.Message)"
        Write-Warn "Les Build Tools installent normalement ce composant ; sinon relancez en administrateur."
    }
}

# -----------------------------------------------------------------------------
# WebView2 (necessaire uniquement pour le mode desktop Tauri)
# -----------------------------------------------------------------------------
function Get-WebView2Version {
    $ids = @(
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    )
    foreach ($id in $ids) {
        if (Test-Path $id) {
            $pv = (Get-ItemProperty -Path $id -Name pv -ErrorAction SilentlyContinue).pv
            if ($pv) { return $pv }
        }
    }
    return $null
}

$WebViewVersion = Get-WebView2Version
if ($WebViewVersion) {
    Write-Ok "WebView2 deja installe (version $WebViewVersion)."
} elseif ($SkipWebView2) {
    Write-Warn "Installation de WebView2 ignoree (-SkipWebView2)."
} else {
    Write-Step "Installation de Microsoft Edge WebView2 Runtime..."
    try {
        $proc = Start-Process -FilePath $WebViewInstaller -ArgumentList "/silent /install" `
            -Verb RunAs -Wait -PassThru
        if ($proc.ExitCode -ne 0 -and $proc.ExitCode -ne 3010) {
            throw "Le programme d'installation WebView2 a retourne le code $($proc.ExitCode)."
        }
        Write-Ok "WebView2 installe."
    } catch {
        Write-Warn "Installation de WebView2 interrompue : $($_.Exception.Message)"
        Write-Warn "Le mode web (nginx) fonctionne sans WebView2 ; seul le mode desktop en depend."
    }
}

# -----------------------------------------------------------------------------
# Verification finale
# -----------------------------------------------------------------------------
Write-Host ""
$Verifier = Join-Path $Outils "verifier.ps1"
if (Test-Path $Verifier) {
    & $Verifier
    exit $LASTEXITCODE
}

Write-Step "Installation terminee. Compilez l'application sur cette machine (npm ci --include=dev; npm run build; cargo build --release --manifest-path src-tauri\Cargo.toml --features server --bin atelierpro-server), puis lancez .\start.ps1."
exit 0
