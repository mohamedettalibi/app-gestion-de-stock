# Outils Windows — AtelierPro

Ce dossier contient tout ce qui est nécessaire pour installer, compiler et
lancer l'application sur **Windows 10/11**, sans dépendre de logiciels déjà
présents sur la machine.

## Contenu

| Élément | Version | Rôle | Installation |
| --- | --- | --- | --- |
| `nginx/` | 1.30.8 | sert le frontend `dist/` et relaie `/api` | portable, déjà extrait |
| `nodejs/` | 22.23.5 LTS | Node.js + npm (build Vite) | portable, déjà extrait |
| `archives/rustup-init.exe` | dernière stable | installe Rust, cargo, rustc | profil utilisateur |
| `archives/vs_buildtools.exe` | VS 2022 Build Tools | compilateur C++ MSVC + Windows SDK | machine (UAC) |
| `archives/vc_redist.x64.exe` | dernière | runtime Visual C++ (exécution des binaires Rust) | machine (UAC) |
| `archives/MicrosoftEdgeWebView2Setup.exe` | Evergreen | moteur du mode desktop Tauri | machine (UAC) |
| `archives/nginx-1.30.8.zip` | 1.30.8 | archive de réinstallation de nginx | — |
| `archives/node-v22.23.5-win-x64.zip` | 22.23.5 | archive de réinstallation de Node.js | — |
| `checksums.sha256` | — | empreintes SHA-256 des archives | — |

Les dossiers `nginx/` et `nodejs/` sont **prêts à l'emploi** : aucune
installation ni droit administrateur n'est nécessaire pour ces deux outils.
`start.ps1` les détecte automatiquement.

## Installation rapide

1. Ouvrir le dossier `outils`.
2. Double-cliquer sur **`installer.bat`**
   (ou clic droit sur `installer.ps1` → *Exécuter avec PowerShell*).
3. Accepter la fenêtre **UAC** lorsque Windows la propose : elle concerne
   uniquement Visual Studio Build Tools et WebView2.
4. Attendre la fin, puis vérifier avec **`verifier.bat`**.

En ligne de commande :

```powershell
cd "C:\chemin\vers\app gestion de stock"
.\outils\installer.ps1
.\outils\verifier.ps1
```

Options utiles :

```powershell
# Ne pas installer les Build Tools (si Visual Studio C++ est déjà présent)
.\outils\installer.ps1 -SkipBuildTools

# Ne pas installer WebView2 (mode web uniquement, sans application desktop)
.\outils\installer.ps1 -SkipWebView2

# Ne pas installer le VC++ Redistributable (deja present)
.\outils\installer.ps1 -SkipVcRedist
```

## Ce qui nécessite Internet ou les droits administrateur

> Les archives d'installation (`outils\archives`) ont été supprimées pour
> réduire la taille du projet. Les outils déjà extraits (`outils\nodejs`,
> `outils\nginx`) et Rust déjà installé continuent de fonctionner. Sur une
> machine neuve, `installer.ps1` ne peut plus installer Rust, les Build Tools
> ou WebView2 : re-téléchargez ces fichiers depuis les sites officiels (voir
> « Sécurité ») ou restaurez `outils\archives` avant de lancer l'installation.

| Étape | Internet | Administrateur | Taille approximative |
| --- | --- | --- | --- |
| nginx + Node.js | non (outils extraits fournis) | non | ~110 Mo |
| Rust (rustup) | oui | non (profil utilisateur) | ~300 Mo à 1 Go |
| Visual Studio Build Tools | oui | **oui** (UAC) | 3 à 7 Go |
| Visual C++ Redistributable | non (fourni) | **oui** (UAC) | ~25 Mo |
| WebView2 Runtime | oui | **oui** (UAC) | ~150 Mo |

> Sur une machine **totalement hors ligne**, préparez les éléments sur une
> machine connectée :
> - Rust : copiez le dossier `%USERPROFILE%\.cargo` et `%USERPROFILE%\.rustup`
>   d'une machine déjà installée (même version de Windows), ou utilisez
>   `rustup toolchain install stable-x86_64-pc-windows-msvc` en ligne.
> - Build Tools : créez une disposition hors ligne avec
>   `vs_buildtools.exe --layout C:\vs-layout --lang fr-FR`
>   puis installez avec `--add Microsoft.VisualStudio.Workload.VCTools`.
> - WebView2 : utilisez le programme d'installation *Evergreen Standalone*.

## Vérification

```powershell
.\outils\verifier.bat
```

Le script contrôle : nginx, Node.js, npm, cargo, rustc, le compilateur C++
MSVC, le runtime Visual C++, WebView2, ainsi que la présence du projet et de
ses dépendances. Il retourne un code 0 lorsque tout est prêt.

## Démarrage de l'application

```powershell
cd "C:\chemin\vers\app gestion de stock"
.\start.ps1
```

`start.ps1` :

1. ajoute `outils\nodejs` et `%USERPROFILE%\.cargo\bin` au `PATH` si nécessaire
   et utilise directement `outils\nginx\nginx.exe` ;
2. vérifie la version de Node.js (20.19+ requis par Vite 7) ;
3. contrôle la présence réelle de `tsc.cmd`/`vite.cmd` ; si `node_modules` est
   absent, incomplet ou copié depuis un autre système, il est supprimé puis
   réinstallé avec `npm ci --include=dev` ;
4. compile le frontend (`npm run build`) ;
5. compile le serveur Rust (`cargo build --release --features server`) ;
6. démarre le backend puis nginx, et affiche l'URL intranet. Si le port 80 est
   demandé sans droits administrateur, le script bascule automatiquement sur 8088.

Arrêt :

```powershell
.\stop.ps1
```

## Travailler manuellement (développement)

Pour utiliser `node`, `npm`, `nginx` et `cargo` dans la session PowerShell
courante :

```powershell
. .\outils\environnement.ps1

npm run dev        # frontend Vite sur http://127.0.0.1:1420
cargo run --manifest-path src-tauri\Cargo.toml --features server --bin atelierpro-server
```

Sans le point initial, le `PATH` ne serait modifié que dans un processus enfant.

## Désinstallation / remise à zéro

- nginx et Node.js : supprimez simplement `outils\nginx` et `outils\nodejs`
  (ou tout le dossier `outils`). La réinstallation automatique nécessite de
  restaurer les archives dans `outils\archives` ; sinon, re-téléchargez nginx
  (nginx.org) et Node.js 22 LTS (nodejs.org) puis extrayez-les au même endroit.
- Rust : `rustup self uninstall`.
- Build Tools : *Applications et fonctionnalités* → *Visual Studio Build Tools*.
- VC++ Redistributable : *Applications et fonctionnalités* → *Microsoft Visual C++ 2015-2022 Redistributable (x64)*.
- WebView2 : *Applications et fonctionnalités* → *Microsoft Edge WebView2 Runtime*.

## Dépannage

| Symptôme | Solution |
| --- | --- |
| « L'exécution de scripts est désactivée » | Utilisez `installer.bat` / `verifier.bat`, ou lancez `powershell -ExecutionPolicy Bypass -File .\outils\installer.ps1`. |
| Windows bloque un `.exe` (SmartScreen) | Fichiers issus des sites officiels ; cliquez sur *Informations complémentaires* → *Exécuter quand même*. `installer.ps1` appelle `Unblock-File`. |
| `cargo` introuvable après installation | Fermez et rouvrez PowerShell, ou exécutez `. .\outils\environnement.ps1`. |
| `link.exe` introuvable pendant `cargo build` | Les Build Tools C++ ne sont pas installés : relancez `installer.bat` en acceptant l'UAC, ou installez la charge *Développement Desktop en C++*. |
| `'tsc' n'est pas reconnu...` | `node_modules` incomplet ou copié depuis Linux/macOS. Supprimez-le et relancez `start.bat` : il réinstalle avec `npm ci --include=dev`. |
| `vite` refuse de démarrer / version de Node | Vite 7 exige Node.js 20.19+. Utilisez le Node.js fourni dans `outils\nodejs` (22 LTS). |
| Port 80 occupé ou accès refusé pour nginx | Lancez `start.bat` en administrateur, ou utilisez un port >= 1024 (bascule automatique sur 8088 si la session n'est pas élevée). |
| nginx ne démarre pas | Consultez `logs\nginx-error.log` ; vérifiez que le port choisi est libre (`netstat -ano | findstr :80`) et que `nginx.exe` est autorisé par le pare-feu. |
| Chemin trop long (`ENAMETOOLONG`, `MAX_PATH`) | Placez le projet dans un dossier court, par exemple `C:\AtelierPro`, et évitez d'imbriquer plusieurs copies dans `Downloads`. |
| Windows demande l'autorisation réseau pour nginx | Acceptez pour les réseaux privés : c'est le pare-feu Windows qui autorise l'accès intranet. |
| Antivirus lent pendant `npm install` | Ajoutez le dossier du projet aux exclusions (optionnel). |

## Sécurité

- Les archives provenaient des sites officiels : nginx.org, nodejs.org,
  static.rust-lang.org, aka.ms (Microsoft). Elles ont été supprimées pour
  alléger le projet ; les empreintes ci-dessous restent valables si vous les
  restaurez.
- Vérifiez les empreintes avec :

```powershell
Get-FileHash .\outils\archives\nginx-1.30.8.zip -Algorithm SHA256
Get-FileHash .\outils\archives\node-v22.23.5-win-x64.zip -Algorithm SHA256
```

et comparez avec `outils\checksums.sha256`.
- Ne lancez pas `installer.ps1` depuis un dossier partagé non fiable : les
  exécuteurs qu'il contient seraient exécutés.
