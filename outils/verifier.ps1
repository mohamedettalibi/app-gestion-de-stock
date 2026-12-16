# =============================================================================
# AtelierPro - verification des outils Windows
# =============================================================================
# Usage : .\outils\verifier.ps1
# Code de sortie : 0 si tous les outils obligatoires sont presents, 1 sinon.
# =============================================================================

$ErrorActionPreference = "Continue"

$Outils = $PSScriptRoot
$Root = Split-Path -Parent $Outils
$UserProfile = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
$ProgramFilesX86 = if (${env:ProgramFiles(x86)}) { ${env:ProgramFiles(x86)} } else { $env:ProgramFiles }
$Nginx = Join-Path $Outils "nginx\nginx.exe"
$Node = Join-Path $Outils "nodejs\node.exe"
$Npm = Join-Path $Outils "nodejs\npm.cmd"
$CargoBin = Join-Path $UserProfile ".cargo\bin"
$Cargo = Join-Path $CargoBin "cargo.exe"
$Rustc = Join-Path $CargoBin "rustc.exe"

$script:fail = 0

function Write-Item($label, $ok, $detail) {
    if ($ok) {
        if ($detail) {
            Write-Host ("[OK]      " + $label + " : " + $detail) -ForegroundColor Green
        } else {
            Write-Host ("[OK]      " + $label) -ForegroundColor Green
        }
    } else {
        Write-Host ("[MANQUE]  " + $label) -ForegroundColor Red
        $script:fail++
    }
}

function Write-Info($label, $detail) {
    Write-Host ("[INFO]    " + $label + " : " + $detail) -ForegroundColor Cyan
}

# Retourne la sortie de l'outil si celui-ci s'execute correctement, sinon $null.
function Get-ToolVersion($file, $arguments) {
    try {
        $output = (& $file @arguments 2>&1 | Out-String).Trim()
        if ($LASTEXITCODE -eq 0 -and $output) { return $output }
        return $null
    } catch {
        return $null
    }
}

# Les dependances Rust actuelles (Tauri 2.13, rusqlite 0.41) exigent Rust 1.92+.
function Test-RustVersion($version) {
    if ($version -match 'rustc (\d+)\.(\d+)\.') {
        $major = [int]$Matches[1]
        $minor = [int]$Matches[2]
        return (($major -gt 1) -or ($major -eq 1 -and $minor -ge 92))
    }
    return $false
}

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

Write-Host ""
Write-Host "AtelierPro - verification de l'environnement Windows" -ForegroundColor White
Write-Host "Dossier du projet : $Root"
Write-Host ""

# --- Outils portables --------------------------------------------------------
if (Test-Path $Nginx) {
    $version = Get-ToolVersion $Nginx @("-v")
    Write-Item "nginx" ([bool]$version) $version
} else {
    Write-Item "nginx (outils\nginx\nginx.exe)" $false
}

if (Test-Path $Node) {
    $version = Get-ToolVersion $Node @("-v")
    $ok = [bool]$version
    $detail = $version
    if ($version -match '^v(\d+)\.(\d+)\.') {
        $nodeMajor = [int]$Matches[1]
        $nodeMinor = [int]$Matches[2]
        if ($nodeMajor -lt 20 -or ($nodeMajor -eq 20 -and $nodeMinor -lt 19)) {
            $ok = $false
            $detail = "$version - trop ancien (Vite 7 exige Node.js 20.19+)"
        }
    }
    Write-Item "Node.js (>= 20.19)" $ok $detail
} else {
    Write-Item "Node.js (outils\nodejs\node.exe)" $false
}

if (Test-Path $Npm) {
    $version = Get-ToolVersion $Npm @("-v")
    Write-Item "npm" ([bool]$version) $version
} else {
    Write-Item "npm (outils\nodejs\npm.cmd)" $false
}

# --- Rust --------------------------------------------------------------------
if (Test-Path $Cargo) {
    $version = Get-ToolVersion $Cargo @("--version")
    Write-Item "cargo" ([bool]$version) $version
} else {
    $cargoCommand = Get-Command cargo -ErrorAction SilentlyContinue
    if ($cargoCommand) {
        $version = Get-ToolVersion $cargoCommand.Source @("--version")
        Write-Item "cargo" ([bool]$version) $version
    } else {
        Write-Item "cargo (rustup)" $false
    }
}

if (Test-Path $Rustc) {
    $version = Get-ToolVersion $Rustc @("--version")
    $ok = [bool]$version
    $detail = $version
    if ($version -and -not (Test-RustVersion $version)) {
        $ok = $false
        $detail = "$version - trop ancien (Rust 1.92+ requis)"
    }
    Write-Item "rustc (>= 1.92)" $ok $detail
} else {
    $rustcCommand = Get-Command rustc -ErrorAction SilentlyContinue
    if ($rustcCommand) {
        $version = Get-ToolVersion $rustcCommand.Source @("--version")
        $ok = [bool]$version
        $detail = $version
        if ($version -and -not (Test-RustVersion $version)) {
            $ok = $false
            $detail = "$version - trop ancien (Rust 1.92+ requis)"
        }
        Write-Item "rustc (>= 1.92)" $ok $detail
    } else {
        Write-Item "rustc (rustup)" $false
    }
}

# --- Compilateur C++ MSVC ----------------------------------------------------
$msvc = Get-MsvcPath
if ($msvc) {
    Write-Item "Visual Studio Build Tools (C++)" $true $msvc
} else {
    Write-Item "Visual Studio Build Tools (C++)" $false
}

if (Get-VcRuntimeInstalled) {
    Write-Item "Visual C++ Redistributable (x64)" $true
} else {
    Write-Item "Visual C++ Redistributable (x64)" $false
}

# --- WebView2 (mode desktop uniquement) --------------------------------------
$webview = Get-WebView2Version
if ($webview) {
    Write-Item "WebView2 Runtime" $true $webview
} else {
    Write-Info "WebView2 Runtime" "absent - necessaire uniquement pour le mode desktop"
}

# --- Projet et dependances ---------------------------------------------------
if (Test-Path (Join-Path $Root "package.json")) {
    Write-Item "package.json" $true
} else {
    Write-Item "package.json" $false
}

if (Test-Path (Join-Path $Root "src-tauri\Cargo.toml")) {
    Write-Item "src-tauri\Cargo.toml" $true
} else {
    Write-Item "src-tauri\Cargo.toml" $false
}

if (Test-Path (Join-Path $Root "node_modules")) {
    $nodeModules = Join-Path $Root "node_modules"
    $tscShim = Join-Path $nodeModules ".bin\tsc.cmd"
    $viteShim = Join-Path $nodeModules ".bin\vite.cmd"
    if ((Test-Path $tscShim) -and (Test-Path $viteShim)) {
        Write-Item "node_modules (outils de build Windows)" $true
    } else {
        Write-Info "node_modules" "incomplet ou copie depuis un autre systeme - sur la machine de developpement, relancez npm ci --include=dev"
    }
} else {
    Write-Info "node_modules" "absent - sur la machine de developpement, lancez npm ci --include=dev"
}

$backendRelease = Join-Path $Root "src-tauri\target\release\atelierpro-server.exe"
if (Test-Path $backendRelease) {
    Write-Item "backend Windows compile (atelierpro-server.exe)" $true
} else {
    Write-Info "backend Windows compile" "absent - compilez-le sous Windows (cargo build --release --features server) avant start.ps1"
}

if (Test-Path (Join-Path $Root "dist\index.html")) {
    Write-Item "frontend compile (dist\index.html)" $true
} else {
    Write-Info "frontend compile" "absent - compilez-le sur la machine de developpement avec npm run build"
}

# --- Resume ------------------------------------------------------------------
Write-Host ""
if ($script:fail -eq 0) {
    Write-Host "Tout est pret. Demarrage : .\start.ps1" -ForegroundColor Green
    exit 0
}

Write-Host ("$($script:fail) outil(s) obligatoire(s) manquant(s).") -ForegroundColor Red
Write-Host "Installation : .\outils\installer.ps1" -ForegroundColor Yellow
Write-Host "Puis relancez : .\outils\verifier.ps1" -ForegroundColor Yellow
exit 1
