# =============================================================================
# AtelierPro - environnement de developpement pour la session PowerShell
# =============================================================================
# A charger avec un point (dot-sourcing) pour modifier la session courante :
#
#     . .\outils\environnement.ps1
#
# Ajoute Node.js, npm, nginx et cargo au PATH de cette session uniquement.
# =============================================================================

$Outils = $PSScriptRoot
$Root = Split-Path -Parent $Outils
$UserProfile = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }

$paths = @(
    (Join-Path $Outils "nodejs"),
    (Join-Path $Outils "nginx"),
    (Join-Path $UserProfile ".cargo\bin")
)

foreach ($path in $paths) {
    if (-not (Test-Path $path)) { continue }
    $entries = $env:PATH -split ';'
    if ($entries -notcontains $path) {
        $env:PATH = "$path;$env:PATH"
    }
}

Write-Host "[atelierpro] PATH mis a jour pour cette session PowerShell." -ForegroundColor Cyan
Write-Host "            node : $(Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)"
Write-Host "            npm  : $(Get-Command npm -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)"
Write-Host "            nginx: $(Get-Command nginx -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)"
Write-Host "            cargo: $(Get-Command cargo -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source)"
Write-Host ""
Write-Host "Dossier du projet : $Root" -ForegroundColor Cyan
Write-Host "Verification      : .\outils\verifier.ps1" -ForegroundColor Cyan
Write-Host "Demarrage         : .\start.ps1" -ForegroundColor Cyan
