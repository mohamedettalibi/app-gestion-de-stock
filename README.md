# AtelierPro — Gestion de matériel & maintenance

Application de gestion de matériel et de maintenance pour des ateliers
paramétrables : **stock**, **réparation** ou **les deux**. Trois ateliers initiaux
(**Radar**, **Radio**, **Informatique**) sont créés au premier lancement ; d'autres
peuvent ensuite être ajoutés par un administrateur. Construite avec **Tauri v2**,
**Rust**, **SQLite**, **React**, **TypeScript**, **Tailwind CSS**, **Lucide** et
**Recharts**.

Le déploiement de production est une **application web intranet Windows** :
le serveur exécute le backend Rust précompilé et nginx ; les postes clients
ouvrent l'URL dans leur navigateur, sans rien installer.

Le projet conserve également le mode desktop Tauri (développement Windows), qui
partage la même logique métier :

| Mode | Interface | Backend | Session |
| --- | --- | --- | --- |
| **Web (production)** | navigateur (nginx) | API HTTP `axum` sous `/api` | cookie `HttpOnly` (multi-utilisateurs) |
| **Desktop (optionnel)** | fenêtre Tauri | commandes IPC Tauri | mémoire Rust (mono-utilisateur) |

## Fonctionnalités

### Tous les utilisateurs authentifiés
- Tableau de bord adapté au rôle (KPI, graphiques, derniers équipements).
- Consultation du matériel de **son atelier uniquement**.
- Recherche multi-critères (n° réparation, référence, n° série, nom, technicien).
- Filtres par état, atelier (selon le rôle) et **période de date
  d'entrée** (bornes incluses, format `AAAA-MM-JJ`).
- Fiche récapitulative imprimable (format A4).
- Export **CSV** et **Excel (.xlsx)** respectant automatiquement le périmètre et les
  filtres actifs (période comprise).
- **Suivi des réparations** de son atelier : réception, diagnostic, intervention,
  test, clôture et expédition/retour au service émetteur.
- **Rappel à l'ouverture de session** : notification listant les réparations
  **urgentes** et **critiques** encore en cours dans le périmètre de l'utilisateur.
- Filtres réparations par **statut**, **priorité**, atelier (ADMIN) et
  **période de réception** ; recherche multi-critères et fiche de réparation
  imprimable (Réception / Bon de réparation / Bon de retour).
- Export **CSV réparations** (séparateur `;`, BOM UTF-8 pour Excel).
- Modification du mot de passe personnel.
- **Changement de mot de passe obligatoire** lorsqu'un administrateur a créé le
  compte ou réinitialisé son mot de passe.

### Utilisateur (`USER`)
- Accès strictement cloisonné à son atelier.
- **Ajout de matériel** dans son propre atelier (l'atelier doit gérer le stock).
- Mise à jour des **seuls champs d'intervention** :
  `etat_materiel`, `date_sortie`, `technicien_responsable`, `observation`.
- Aucune suppression.
- **Réparations** : réception d'un matériel, mise à jour du diagnostic, des travaux,
  des pièces et du **statut** (transitions autorisées uniquement). L'**expédition**
  n'est possible qu'avec `date_sortie` + `bon_sortie`. La **suppression** d'un
  dossier reste réservée à l'ADMIN.

### Manager (`MANAGER`)
- **Accès global** à tous les ateliers, sans administration du logiciel.
- CRUD métier du matériel (création, modification, mise à jour terrain) dans
  n'importe quel atelier ; **pas de suppression définitive**.
- **Réparations** : réception, diagnostic, travaux, statut et expédition dans tous
  les ateliers.
- Aucun accès aux comptes, ateliers, sauvegardes ou journal d'audit.

### Consultation (`DASHBOARD`)
- **Lecture seule globale** : tableau de bord, statistiques, matériel et réparations
  de tous les ateliers.
- Toutes les écritures sont **refusées côté serveur** (création, modification,
  suppression, exports de sauvegarde).
- Aucun accès à l'administration ni aux comptes.

### Administrateur (`ADMIN`)
- Vue globale de tous les ateliers et filtre par atelier.
- CRUD complet du matériel (création, modification, suppression).
- **Création d'ateliers** avec choix de l'activité : gestion de stock, réparation ou
  les deux. Les modules accessibles aux utilisateurs de l'atelier en découlent.
- **Réparations** : vue globale de tous les ateliers, filtre par atelier,
  supervision des expéditions et suppression d'un dossier avec tout son historique.
- **Détection des doublons** : un n° de réparation est unique dans son atelier et
  un n° de série est unique tous ateliers confondus (comparaison insensible à la
  casse). La création/modification est refusée avec un message explicite.
- Gestion des comptes : création, modification, activation/désactivation,
  **changement du mot de passe d'un utilisateur** (avec option « changement
  obligatoire à la prochaine connexion »), affectation à un atelier, rôle.
- **Déverrouillage manuel** d'un compte bloqué après 5 échecs de connexion.
- Journal d'audit complet et paginé : chaque ligne indique l'utilisateur, son
  **identifiant de compte**, l'action, le détail et l'élément concerné (matériel,
  réparation, atelier…).
- **Sauvegarde / restauration SQLite** : création de copies cohérentes,
  téléchargement, restauration avec copie de sécurité automatique et suppression.
  L'administrateur planifie en outre les **sauvegardes automatiques** selon la
  périodicité de son choix : chaque semaine, tous les 15 jours, chaque mois ou
  une période personnalisée en jours.

## Sécurité

- Mots de passe hachés avec **Argon2**.
- **Aucun secret en dur** : le mot de passe initial de l'administrateur provient de
  `ATELIERPRO_ADMIN_PASSWORD` (8 caractères minimum) ou est généré aléatoirement au
  premier démarrage, puis affiché une seule fois.
- Session **exclusivement en mémoire** côté Rust : aucun jeton n'est stocké sur disque.
- Desktop : session mémoire mono-utilisateur. Web : cookie de session `HttpOnly`,
  `SameSite=Strict` (`Secure` en HTTPS), opaque et aléatoire, stocké uniquement en
  mémoire serveur.
- Expiration après **12 h d'inactivité** dans les deux modes.
- Le rôle, l'atelier et l'état du compte sont **rechargés depuis SQLite à chaque
  commande** : le frontend ne fournit jamais son rôle ni son périmètre.
- Toutes les commandes Tauri et routes HTTP vérifient la session ; les commandes
  d'administration vérifient explicitement le rôle `ADMIN`, les écritures métier
  exigent un rôle autorisé (`ADMIN`, `MANAGER` ou `USER` selon l'atelier) et le
  compte `DASHBOARD` est limité à la lecture.
- Cloisonnement des requêtes par `service_id` pour les comptes `USER` ; les rôles
  `ADMIN`, `MANAGER` et `DASHBOARD` disposent d'un accès global.
- Garde-fous : impossible de désactiver, rétrograder ou supprimer son propre compte
  administrateur, ni de supprimer le dernier administrateur actif.
- Journal d'audit immuable depuis l'application (aucune commande de suppression).
- **Échecs de connexion journalisés** (`LOGIN_FAILED`) sans jamais enregistrer le mot
  de passe ; coût de vérification constant pour éviter l'énumération des comptes.
- **Verrouillage automatique après 5 échecs consécutifs** pendant 15 minutes
  (`LOCKED`, HTTP 423). Le compteur est remis à zéro après une connexion réussie ou
  un déverrouillage administrateur.
- **Mot de passe temporaire obligatoire** : un compte créé ou réinitialisé par un
  administrateur ne peut accéder aux données qu'après avoir défini un nouveau mot de
  passe (`PASSWORD_CHANGE_REQUIRED`, HTTP 403).
- **Sauvegardes SQLite** cohérentes (`VACUUM INTO`), restaurées via l'API de backup
  en ligne de SQLite, avec contrôle d'intégrité et copie de sécurité préalable.
- **Planification des sauvegardes** réservée aux administrateurs, stockée dans SQLite
  et vérifiée périodiquement par le serveur (toutes les 30 secondes) même sans
  navigateur ouvert ; une échéance dépassée pendant un arrêt est rattrapée au
  redémarrage.
- Erreurs SQL jamais exposées à l'interface ; messages génériques côté client.
- **Content Security Policy** restrictive en production (`script-src 'self'`, IPC
  limité côté desktop, CSP nginx côté web) et CSP dédiée au serveur de développement.
- API HTTP : cookie de session `HttpOnly`/`SameSite=Strict`, réponses `no-store`,
  écoute locale derrière nginx, en-têtes de sécurité et fallback SPA fournis.
- Fichiers de données protégés : sous Windows, le dossier `data\` doit rester
  accessible uniquement au compte Windows qui exécute le backend (droits NTFS
  restreints).

## Compte initial

Au premier lancement (base sans aucun utilisateur), la base est créée automatiquement
avec trois ateliers initiaux et un compte administrateur `admin`. **Aucun mot de passe
n'est écrit en dur** :

- si la variable d'environnement `ATELIERPRO_ADMIN_PASSWORD` est définie (8 caractères
  minimum), elle est utilisée ;
- sinon, un mot de passe aléatoire de 24 caractères est généré et **affiché une seule
  fois** au démarrage (sur la sortie standard / `logs/backend.log`) et écrit dans
  `admin-initial-password.txt` à côté de la base (droits `0600`, supprimé
  automatiquement dès le premier changement de mot de passe).

> Le compte initial doit changer son mot de passe dès la première connexion.
> Cette étape est obligatoire avant tout accès aux données.

Sur une installation existante, le mot de passe actuel est conservé : cette règle ne
s'applique qu'à la création initiale du compte.

Le compte initial n'est jamais recréé automatiquement : renommer ou supprimer le
compte `admin` ne réintroduit pas de mot de passe par défaut.

La base `atelierpro.db` est stockée dans le dossier de données applicatives
(`app_data_dir`) en mode desktop. Les scripts intranet utilisent par défaut
`./data/atelierpro.db` (surchargeable avec `ATELIERPRO_DATA_DIR`).

## Architecture

```
.
├── src/                         # Interface React + TypeScript
│   ├── components/              # UI, modales, sidebar, toasts
│   ├── context/AuthContext.tsx  # Session, services, événement d'expiration
│   ├── lib/                     # API Tauri/HTTP, formatage, thème, audit
│   ├── pages/                   # Login, Dashboard, Matériel, Réparations, Admin, Sauvegardes
│   ├── types.ts                 # Types alignés sur les modèles Rust
│   ├── App.tsx
│   ├── main.tsx
│   └── index.css                # Tailwind + styles d'impression
├── src-tauri/
│   ├── src/
│   │   ├── db.rs                # Schéma SQLite + migrations + seed
│   │   ├── auth.rs              # Argon2, sessions, verrouillage, garde-fous
│   │   ├── equipements.rs       # CRUD, filtres (dont période), doublons, exports
│   │   ├── reparations.rs       # Cycle réparation, statuts, expédition, stats
│   │   ├── users.rs             # CRUD comptes, déverrouillage
│   │   ├── stats.rs             # Agrégats dashboard
│   │   ├── audit.rs             # Journal d'audit
│   │   ├── backup.rs            # Sauvegarde / restauration SQLite
│   │   ├── http.rs              # API HTTP axum (mode web)
│   │   ├── bin/
│   │   │   └── atelierpro-server.rs  # Binaire serveur autonome
│   │   ├── models.rs            # Structures Serde (camelCase)
│   │   ├── error.rs             # Erreurs { code, message }
│   │   └── lib.rs               # Commandes Tauri + point d'entrée HTTP
│   ├── capabilities/            # Permissions Tauri
│   ├── icons/
│   └── tauri.conf.json
├── nginx/
│   └── nginx.conf               # Frontend statique + proxy /api + CSP
├── outils/                      # Outils Windows prêts à l'emploi (voir outils/LISEZMOI.md)
│   ├── nginx/                   # nginx 1.30.8 portable (extrait)
│   ├── nodejs/                  # Node.js 22 LTS portable (extrait, dev uniquement)
│   ├── archives/                # archives d'installation (voir outils/LISEZMOI.md)
│   ├── installer.ps1/.bat       # installation des outils de développement
│   ├── verifier.ps1/.bat        # contrôle de l'environnement
│   └── environnement.ps1        # PATH pour une session PowerShell
├── start.ps1 / stop.ps1         # Démarrage / arrêt Windows (production)
├── start.bat / stop.bat         # Raccourcis Windows double-cliquables
├── package.json
└── vite.config.ts
```

### Base de données

- `services` : les ateliers et leurs activités (`gestion_stock`,
  `gestion_reparation`) ; seed initial de trois ateliers, sans doublon.
- `users` : comptes, rôles `ADMIN`, `MANAGER`, `USER` et `DASHBOARD`, atelier
  obligatoire uniquement pour un `USER`, `must_change_password`, compteur d'échecs
  et date de verrouillage.
- `equipements` : 14 champs métier + `created_by` et `updated_at`.
- `reparations` : dossier de réparation lié à un atelier et, facultativement, à un
  équipement du stock. Numéro `REP-AAAA-0001` **unique par atelier**, provenance,
  panne déclarée, statut, priorité, diagnostic, travaux, pièces, technicien, dates de
  réception/fin/sortie, destinataire et bon de sortie.
- `reparation_events` : timeline horodatée de chaque création, modification,
  changement de statut et expédition (utilisateur + détail).
- `audit_logs` : historique horodaté. `user_id`, `equipement_id` et `reparation_id`
  sont volontairement non contraints pour conserver la trace après suppression d'un
  compte, d'un matériel ou d'un dossier.
- `backup_schedule` : réglage unique de la sauvegarde automatique (activation,
  périodicité, période personnalisée en jours, prochaine échéance, dernière
  exécution et dernier fichier créé).

Contraintes SQL : rôles, états et statuts de réparation vérifiés par
`CHECK`, quantité positive, date de sortie cohérente contrôlée côté Rust, index sur
les colonnes filtrées et **unicité `(service_id, numero_reparation)`**.
Le schéma est versionné par `PRAGMA user_version` ; `db.rs` applique les migrations
nécessaires aux bases existantes (ajout idempotent des tables réparations,
`backup_schedule` et de la colonne `audit_logs.reparation_id`).

### Cycle des réparations

| Statut | Signification | Transitions autorisées |
| --- | --- | --- |
| `EN_ATTENTE_DIAGNOSTIC` | matériel réceptionné | `EN_COURS_REPARATION`, `EN_ATTENTE_PIECES`, `REPARE`, `IRREPARABLE` |
| `EN_COURS_REPARATION` | intervention en cours | `EN_ATTENTE_PIECES`, `REPARE`, `IRREPARABLE` |
| `EN_ATTENTE_PIECES` | attente d'approvisionnement | `EN_COURS_REPARATION`, `REPARE`, `IRREPARABLE` |
| `REPARE` / `IRREPARABLE` | clôture technique | expédition contrôlée uniquement |
| `EXPEDIE_RETOURNE` | rendu au service émetteur | terminal |

Priorités : `NORMALE`, `URGENTE`, `CRITIQUE`. L'**expédition** exige le statut
`REPARE` ou `IRREPARABLE`, une `date_sortie` et un `bon_sortie`. Chaque transition
et expédition est horodatée dans `reparation_events` et `audit_logs`.

## Prérequis

### Serveur de production (Windows)

- **Windows 10/11 ou Windows Server 2016+** (64 bits), réseau intranet.
- **Visual C++ Redistributable (x64)** : fourni dans `outils\archives\vc_redist.x64.exe`
  (installation hors ligne).
- **nginx** portable : fourni dans `outils\nginx\nginx.exe`.
- **Backend Windows précompilé** : `src-tauri\target\release\atelierpro-server.exe`.
- **Frontend précompilé** : dossier `dist\`.

Le serveur de production n'a besoin ni de Rust/Cargo, ni de Node.js/npm, ni de
Visual Studio Build Tools, ni de WebView2. Les postes clients n'installent rien :
ils utilisent simplement leur navigateur.

### Machine de développement / compilation (Windows)

- **Windows 10/11** (64 bits) et accès Internet pour l'installation des outils.
- **Node.js** 20.19+ (ou 22.12+) et npm — ou le Node.js portable `outils\nodejs`.
- **Rust** 1.92+ stable avec Cargo.
- **Visual Studio Build Tools** (compilateur C++ MSVC + Windows SDK).
- Les scripts `outils\installer.ps1` et `outils\verifier.ps1` facilitent
  l'installation et le contrôle de ces outils. Voir `outils/LISEZMOI.md`.

## Développement

```bash
# Desktop (Tauri)
npm install
npm run tauri dev
```

```bash
# Web (navigateur) : API Rust + Vite qui relaie /api vers 127.0.0.1:8080
cargo run --manifest-path src-tauri/Cargo.toml --features server --bin atelierpro-server
npm run dev
```

## Vérifications et build

```bash
# Vérification TypeScript + build frontend
npm run build

# Vérification Rust (desktop)
cargo check --manifest-path src-tauri/Cargo.toml

# Vérification + build du serveur HTTP
cargo check --manifest-path src-tauri/Cargo.toml --features server --bin atelierpro-server
cargo build --release --manifest-path src-tauri/Cargo.toml --features server --bin atelierpro-server

# Build de l'application desktop
npm run tauri build
```

Les binaires et installeurs sont générés dans `src-tauri/target/release/bundle/`.
Le serveur HTTP est produit dans `src-tauri/target/release/atelierpro-server`.

## Déploiement intranet Windows

### 1. Compiler sur une machine de développement Windows

Le paquet de production se prépare sur une machine Windows disposant de Node.js
et Rust (cette étape n'est jamais nécessaire sur le serveur) :

```powershell
cd "C:\chemin\vers\app gestion de stock"

npm ci --include=dev
npm run build

cargo build --release --manifest-path src-tauri\Cargo.toml `
  --features server --bin atelierpro-server
```

Cette étape produit :

- le frontend compilé dans `dist\` ;
- le serveur Windows `src-tauri\target\release\atelierpro-server.exe`.

### 2. Copier le paquet sur le serveur Windows

Copiez sur le serveur l'application avec les éléments suivants (idéalement dans
un dossier court comme `C:\AtelierPro`) :

```text
C:\AtelierPro\
├── dist\                                   # frontend compile
├── src-tauri\target\release\atelierpro-server.exe
├── nginx\nginx.conf                        # configuration modele
├── outils\nginx\                           # nginx portable
├── outils\archives\vc_redist.x64.exe       # si le runtime VC++ manque
├── start.ps1 / start.bat
└── stop.ps1 / stop.bat
```

Aucun outil de compilation (Rust, Cargo, Node.js, npm, Visual Studio Build Tools,
WebView2) n'est requis sur le serveur.

### 3. Installer le runtime Visual C++ (si nécessaire)

Si le serveur ne dispose pas déjà du Visual C++ Redistributable x64, double-cliquez
sur `outils\archives\vc_redist.x64.exe` (ou en ligne de commande administrateur) :

```powershell
.\outils\archives\vc_redist.x64.exe /install /quiet /norestart
```

Cette installation est hors ligne et ne demande aucun accès Internet.

### 4. Démarrer l'application

```powershell
.\start.bat
# ou
.\start.ps1

# Variante avec un port explicite
$env:ATELIERPRO_HTTP_PORT = "8088"
.\start.ps1
```

`start.ps1` est le **lanceur de production** :

1. il vérifie la présence du binaire Windows `atelierpro-server.exe`, du frontend
   `dist\index.html`, de `nginx.exe` et de `nginx\nginx.conf` — sans compiler ;
2. il démarre le backend en arrière-plan et attend que `/api/health` réponde ;
3. il génère `run\nginx.conf` (port, chemins absolus, adresse du backend) et
   démarre ou recharge nginx ;
4. il affiche l'URL locale (`http://localhost/` ou `http://localhost:8088/`) et
   les adresses réseau du serveur.

Si le port 80 est demandé sans droits administrateur, le script bascule
automatiquement sur le port **8088** (nginx sous Windows a besoin des droits
administrateur pour ouvrir un port inférieur à 1024).

### 5. Arrêter l'application

```powershell
.\stop.bat
# ou
.\stop.ps1
```

Les données (`data\`) et les journaux (`logs\`) sont conservés.

### Fichiers d'exécution

| Élément | Chemin |
| --- | --- |
| Base SQLite | `data\atelierpro.db` |
| Sauvegardes | `data\backups\` |
| Journal backend | `logs\backend.log`, `logs\backend.err.log` |
| Journaux nginx | `logs\nginx-error.log`, `logs\nginx-access.log` |
| Configuration nginx générée | `run\nginx.conf` |
| PID | `run\backend.pid`, `run\nginx.pid` |

### Accès depuis les postes clients

Les postes clients n'installent rien : ils ouvrent dans leur navigateur
`http://<nom-ou-ip-du-serveur>/` (ou `http://<nom-ou-ip-du-serveur>:8088/`).

Au premier démarrage, autorisez `nginx.exe` dans le pare-feu Windows pour les
réseaux privés, ou créez la règle en administrateur :

```powershell
New-NetFirewallRule -DisplayName "AtelierPro (nginx 8088)" `
  -Direction Inbound -Protocol TCP -LocalPort 8088 -Action Allow -Profile Private
```

Adaptez le port si nécessaire. Si le port 80 est déjà utilisé (IIS, service
Windows, autre serveur web), utilisez `ATELIERPRO_HTTP_PORT` avec un port libre.

### Variables reconnues par les scripts

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `ATELIERPRO_HTTP_PORT` | `80` | port d'écoute nginx (intranet) |
| `ATELIERPRO_BIND` | `127.0.0.1:8080` | adresse d'écoute du backend Rust |
| `ATELIERPRO_DATA_DIR` | `.\data` | dossier de la base et des sauvegardes |
| `ATELIERPRO_SECURE_COOKIES` | désactivé | `1` pour ajouter `Secure` au cookie (HTTPS) |
| `ATELIERPRO_BACKEND_BIN` | `src-tauri\target\release\atelierpro-server.exe` | chemin du binaire serveur Windows |
| `ATELIERPRO_ADMIN_PASSWORD` | généré aléatoirement | mot de passe initial du compte `admin` (8 caractères minimum) |

> Sans `ATELIERPRO_DATA_DIR`, le serveur autonome utilise
> `%APPDATA%\com.ateliers.gestionmateriel` (repli `%LOCALAPPDATA%`) sous Windows.
> Les scripts `start.ps1` / `stop.ps1` imposent `.\data`.

> Pour un accès distant hors intranet, placez nginx derrière TLS (reverse proxy
> d'entreprise ou certificat) et activez `ATELIERPRO_SECURE_COOKIES=1` avant le
> démarrage.

### Configuration nginx

Le fichier `nginx\nginx.conf` est la configuration modèle utilisée par
`start.ps1`. Il sert le dossier `dist\` et relaie `/api/` vers le backend local.
Au démarrage, le script écrit une copie adaptée dans `run\nginx.conf` avec les
chemins absolus et le port choisis, sans modifier le fichier modèle.

## Notes d'exploitation

- Les exports CSV / Excel sont renvoyés par l'API web et téléchargés par le
  navigateur ; l'opération est journalisée.
- Les sauvegardes SQLite sont conservées dans `data\backups\` (ou
  `%ATELIERPRO_DATA_DIR%\backups\`). Une restauration crée automatiquement une
  copie de sécurité de l'état courant et invalide toutes les sessions.
- La **planification des sauvegardes** se règle dans
  **Administration → Sauvegardes** : activation, périodicité (hebdomadaire,
  tous les 15 jours, mensuelle ou personnalisée de 1 à 3650 jours), date de la
  prochaine échéance et dernière sauvegarde automatique. Chaque sauvegarde
  automatique est créée par le serveur et journalisée (`BACKUP_DATABASE_AUTO`) ;
  aucune tâche système Windows ni accès Internet n'est nécessaire.
- Après 5 échecs consécutifs, un compte est verrouillé 15 minutes. Un administrateur
  peut le déverrouiller immédiatement depuis **Administration → Utilisateurs**.
- La fiche imprimable utilise le CSS `@media print` : seule la fiche est imprimée.
- Les graphiques et KPI sont calculés côté Rust, jamais côté navigateur.
- Le mode desktop Tauri reste disponible pour le développement Windows
  (`npm run tauri dev` / `npm run tauri build`), mais n'est pas nécessaire au
  déploiement web intranet.

## API HTTP (mode web)

Toutes les routes sont préfixées par `/api` et protégées par le cookie de session,
sauf `POST /api/login` et `GET /api/health`.

| Méthode | Route | Rôle |
| --- | --- | --- |
| `POST` | `/api/login`, `/api/logout` | session |
| `GET` | `/api/session`, `/api/services`, `/api/stats` | lecture |
| `POST` | `/api/change-password` | changement de son propre mot de passe |
| `GET`/`POST` | `/api/equipements` | liste globale ou atelier / création (ADMIN, MANAGER, USER atelier) |
| `GET`/`PUT`/`DELETE` | `/api/equipements/{id}` | fiche / modification (ADMIN, MANAGER) / suppression (ADMIN) |
| `POST` | `/api/equipements/{id}/intervention` | mise à jour terrain (USER atelier, MANAGER, ADMIN) |
| `GET` | `/api/equipements/export.csv`, `/api/equipements/export.xlsx` | exports (périmètre du compte) |
| `GET`/`POST` | `/api/reparations` | liste globale ou atelier / réception d'un dossier (ADMIN, MANAGER, USER atelier) |
| `GET`/`PUT`/`DELETE` | `/api/reparations/{id}` | fiche + timeline / modification (ADMIN, MANAGER, USER atelier) / suppression (ADMIN) |
| `POST` | `/api/reparations/{id}/statut` | changement de statut contrôlé (ADMIN, MANAGER, USER atelier) |
| `POST` | `/api/reparations/{id}/expedition` | expédition contrôlée (date + bon) |
| `GET` | `/api/reparations/export.csv` | export CSV `;` BOM UTF-8 |
| `GET` | `/api/reparations/export.xlsx` | export Excel des réparations |
| `GET`/`POST` | `/api/users` | comptes (ADMIN) |
| `PUT`/`DELETE` | `/api/users/{id}` | comptes (ADMIN) |
| `POST` | `/api/users/{id}/reset-password` | changement du mot de passe (ADMIN, changement obligatoire optionnel) |
| `POST` | `/api/users/{id}/actif` | activation/désactivation (ADMIN) |
| `POST` | `/api/users/{id}/unlock` | déverrouillage après 5 échecs (ADMIN) |
| `GET` | `/api/audit` | journal (ADMIN) |
| `GET`/`POST` | `/api/backups` | liste / création de sauvegarde (ADMIN) |
| `GET`/`PUT` | `/api/backups/schedule` | consultation / réglage de la planification des sauvegardes (ADMIN) |
| `GET`/`DELETE` | `/api/backups/{filename}` | téléchargement / suppression (ADMIN) |
| `POST` | `/api/backups/{filename}/restore` | restauration SQLite (ADMIN) |

Les filtres de liste et d'export acceptent `search`, `etat`,
`serviceId` (accès global), `dateFrom` et `dateTo` (`AAAA-MM-JJ`, bornes incluses).
Les réparations acceptent `search`, `statut`, `priorite`,
`serviceId` (accès global), `dateFrom` et `dateTo` (période de réception).

## Tests rapides (Windows)

```powershell
# 1. Compilation sur la machine de developpement Windows
npm ci --include=dev
npm run build
cargo build --release --manifest-path src-tauri\Cargo.toml `
  --features server --bin atelierpro-server

# 2. Demarrage (choisir un mot de passe initial et un port libre)
$env:ATELIERPRO_ADMIN_PASSWORD = "Admin123!"
$env:ATELIERPRO_HTTP_PORT = "8088"
.\start.ps1
# Sans ATELIERPRO_ADMIN_PASSWORD, un mot de passe aleatoire est affiche dans
# logs\backend.log au premier demarrage.

# 3. Sante de l'API
curl.exe -fsS http://localhost:8088/api/health

# 4. Connexion (le compte initial doit changer son mot de passe)
curl.exe -i -c "$env:TEMP\atelierpro.cookies" `
  -H "Content-Type: application/json" `
  -d '{\"username\":\"admin\",\"password\":\"Admin123!\"}' `
  http://localhost:8088/api/login

# 5. Changement obligatoire du mot de passe
curl.exe -i -b "$env:TEMP\atelierpro.cookies" `
  -H "Content-Type: application/json" `
  -d '{\"currentPassword\":\"Admin123!\",\"newPassword\":\"Admin456!\"}' `
  http://localhost:8088/api/change-password

# 6. Acces aux donnees apres changement
curl.exe -fsS -b "$env:TEMP\atelierpro.cookies" http://localhost:8088/api/stats

# 7. Filtre par periode (bornes incluses)
curl.exe -fsS -b "$env:TEMP\atelierpro.cookies" `
  "http://localhost:8088/api/equipements?dateFrom=2026-01-01&dateTo=2026-01-31"

# 7 bis. Reparations : reception, liste filtree, export CSV
curl.exe -fsS -b "$env:TEMP\atelierpro.cookies" `
  -H "Content-Type: application/json" `
  -d '{\"serviceId\":1,\"numeroReparation\":\"\",\"provenance\":\"Service operations\",\"dateReception\":\"2026-12-05\",\"panneDeclaree\":\"Ecran noir\",\"nomMateriel\":\"Module test\",\"quantite\":1,\"unite\":\"Unite\",\"technicienResponsable\":\"Tech\",\"priorite\":\"NORMALE\"}' `
  http://localhost:8088/api/reparations
curl.exe -fsS -b "$env:TEMP\atelierpro.cookies" `
  "http://localhost:8088/api/reparations?statut=EN_ATTENTE_DIAGNOSTIC&priorite=NORMALE"
curl.exe -fsS -b "$env:TEMP\atelierpro.cookies" -o reparations.csv `
  http://localhost:8088/api/reparations/export.csv

# 8. Sauvegarde SQLite (ADMIN)
curl.exe -fsS -b "$env:TEMP\atelierpro.cookies" -X POST http://localhost:8088/api/backups

# 9. Arret
.\stop.ps1
```

En cas de problème, consulter `logs\backend.log`, `logs\backend.err.log` et
`logs\nginx-error.log`. Remplacez le port par celui utilise (`80` par defaut, ou
`8088` apres bascule automatique / configuration `ATELIERPRO_HTTP_PORT`).
