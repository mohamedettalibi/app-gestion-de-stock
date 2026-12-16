# Outils Windows — AtelierPro

Ce dossier contient les outils Windows pour compiler l'application sur une
**machine de développement** et pour lancer le serveur web de production :
nginx, Node.js portable, Rust, Build Tools C++ et WebView2. Le serveur de
production n'a besoin ni de Rust, ni de Node.js, ni des Build Tools : seuls
`nginx`, `atelierpro-server.exe`, `dist\` et le VC++ Redistributable sont requis.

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
`start.ps1` utilise automatiquement `nginx/` pour le serveur de production ;
`nodejs/` sert uniquement à la compilation du frontend sur la machine de
développement.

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

Les archives sont présentes dans `outils\archives` (empreintes SHA-256 dans
`outils\checksums.sha256`). Elles servent à préparer la **machine de
développement Windows** ; le serveur de production n'a besoin que de nginx, du
frontend `dist\`, du binaire `atelierpro-server.exe` et du VC++ Redistributable.

| Étape | Internet | Administrateur | Taille approximative |
| --- | --- | --- | --- |
| nginx + Node.js | non (archives ZIP fournies) | non | ~110 Mo |
| Rust (rustup) | oui (télécharge la toolchain) | non (profil utilisateur) | ~300 Mo à 1 Go |
| Visual Studio Build Tools | oui (bootstrapper en ligne) | **oui** (UAC) | 3 à 7 Go |
| Visual C++ Redistributable | non (installateur autonome fourni) | **oui** (UAC) | ~25 Mo |
| WebView2 Runtime | oui (bootstrapper Evergreen) | **oui** (UAC) | ~150 Mo |

> Sur une machine **totalement hors ligne** destinée à compiler, préparez les
> éléments sur une machine connectée :
> - Rust : copiez les dossiers `%USERPROFILE%\.cargo` et `%USERPROFILE%\.rustup`
>   d'une machine Windows déjà installée (même architecture et version de
>   toolchain), ou préparez un miroir local hors ligne.
> - Build Tools : créez une disposition hors ligne avec
>   `vs_buildtools.exe --layout C:\vs-layout --lang fr-FR`
>   puis installez depuis ce dossier avec `--add Microsoft.VisualStudio.Workload.VCTools`.
> - WebView2 : utilisez le programme d'installation *Evergreen Standalone*
>   (uniquement nécessaire pour le mode desktop Tauri).
> - Pour le serveur web de production, ces trois éléments ne sont pas requis.

## Vérification

```powershell
.\outils\verifier.bat
```

Le script contrôle : nginx, Node.js, npm, cargo, rustc, le compilateur C++
MSVC, le runtime Visual C++, WebView2, ainsi que la présence du projet et de
ses dépendances. Il retourne un code 0 lorsque tout est prêt.

## Démarrage de l'application (production)

Le paquet de production se compile sur une machine de développement Windows :

```powershell
npm ci --include=dev
npm run build
cargo build --release --manifest-path src-tauri\Cargo.toml `
  --features server --bin atelierpro-server
```

Copiez ensuite sur le serveur `dist\`,
`src-tauri\target\release\atelierpro-server.exe`, `nginx\nginx.conf`,
`outils\nginx\`, `start.ps1`, `start.bat`, `stop.ps1`, `stop.bat` (et
`outils\archives\vc_redist.x64.exe` si le runtime VC++ manque).

```powershell
cd "C:\chemin\vers\app gestion de stock"
.\start.ps1
```

`start.ps1` est le **lanceur de production** : il ne compile rien et n'exige ni
Rust/Cargo ni Node.js/npm. Il :

1. vérifie la présence du binaire Windows `atelierpro-server.exe`, du frontend
   `dist\index.html`, de `outils\nginx\nginx.exe` et de `nginx\nginx.conf` ;
2. démarre le backend Rust en arrière-plan et attend `/api/health` ;
3. génère `run\nginx.conf` (port, chemins absolus, adresse du backend) puis
   démarre ou recharge nginx ;
4. affiche l'URL locale et les adresses réseau intranet. Si le port 80 est
   demandé sans droits administrateur, le script bascule automatiquement sur
   8088.

`outils\verifier.ps1` vérifie l'environnement de **développement** (Rust, Node.js,
Build Tools, WebView2, etc.) ; il n'est pas nécessaire sur le serveur de
production. Arrêt de l'application :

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
| `link.exe` introuvable pendant `cargo build` | Les Build Tools C++ ne sont pas installés sur la machine de développement : relancez `outils\installer.bat` en acceptant l'UAC, ou installez la charge *Développement Desktop en C++*. |
| `'tsc' n'est pas reconnu...` | Sur la machine de développement, `node_modules` est incomplet ou copié depuis Linux/macOS. Supprimez-le puis relancez `npm ci --include=dev` et `npm run build`. |
| `vite` refuse de démarrer / version de Node | Vite 7 exige Node.js 20.19+. Utilisez le Node.js fourni dans `outils\nodejs` (22 LTS). |
| `start.ps1` : binaire serveur Windows introuvable ou non PE | Compilez `atelierpro-server.exe` sous Windows sur la machine de développement (`cargo build --release --features server --bin atelierpro-server`) puis copiez `src-tauri\target\release\atelierpro-server.exe` sur le serveur. |
| `start.ps1` : frontend compilé introuvable (`dist\index.html`) | Exécutez `npm run build` sur la machine de développement puis copiez le dossier `dist\` sur le serveur. |
| Port 80 occupé ou accès refusé pour nginx | Lancez `start.bat` en administrateur, ou utilisez un port >= 1024 (bascule automatique sur 8088 si la session n'est pas élevée). |
| nginx ne démarre pas | Consultez `logs\nginx-error.log` ; vérifiez que le port choisi est libre (`netstat -ano | findstr :80`) et que `nginx.exe` est autorisé par le pare-feu. |
| Chemin trop long (`ENAMETOOLONG`, `MAX_PATH`) | Placez le projet dans un dossier court, par exemple `C:\AtelierPro`, et évitez d'imbriquer plusieurs copies dans `Downloads`. |
| Windows demande l'autorisation réseau pour nginx | Acceptez pour les réseaux privés : c'est le pare-feu Windows qui autorise l'accès intranet. |
| Antivirus lent pendant `npm install` | Ajoutez le dossier du projet aux exclusions (optionnel). |

## Sécurité

- Les archives proviennent des sites officiels : nginx.org, nodejs.org,
  static.rust-lang.org, aka.ms (Microsoft). Leurs empreintes sont dans
  `outils\checksums.sha256`.
- Vérifiez les empreintes avec :

```powershell
Get-FileHash .\outils\archives\nginx-1.30.8.zip -Algorithm SHA256
Get-FileHash .\outils\archives\node-v22.23.5-win-x64.zip -Algorithm SHA256
```

et comparez avec `outils\checksums.sha256`.
- Ne lancez pas `installer.ps1` depuis un dossier partagé non fiable : les
  exécuteurs qu'il contient seraient exécutés.
