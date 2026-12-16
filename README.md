# AtelierPro — Gestion de matériel & maintenance

Application de gestion de matériel et de maintenance pour des ateliers
paramétrables : **stock**, **réparation** ou **les deux**. Trois ateliers initiaux
(**Radar**, **Radio**, **Informatique**) sont créés au premier lancement ; d'autres
peuvent ensuite être ajoutés par un administrateur. Construite avec **Tauri v2**,
**Rust**, **SQLite**, **React**, **TypeScript**, **Tailwind CSS**, **Lucide** et
**Recharts**.

Deux modes de déploiement partagent la même logique métier :

| Mode | Interface | Backend | Session |
| --- | --- | --- | --- |
| **Desktop** | fenêtre Tauri | commandes IPC Tauri | mémoire Rust (mono-utilisateur) |
| **Web** | navigateur (nginx) | API HTTP `axum` sous `/api` | cookie `HttpOnly` (multi-utilisateurs) |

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
- Erreurs SQL jamais exposées à l'interface ; messages génériques côté client.
- **Content Security Policy** restrictive en production (`script-src 'self'`, IPC
  limité côté desktop, CSP nginx côté web) et CSP dédiée au serveur de développement.
- API HTTP : cookie de session `HttpOnly`/`SameSite=Strict`, réponses `no-store`,
  écoute locale derrière nginx, en-têtes de sécurité et fallback SPA fournis.
- Fichiers de données protégés : dossier `app_data_dir` en `0700`, base et fichiers
  `-wal`/`-shm` en `0600` sur Unix.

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
│   ├── nodejs/                  # Node.js 22 LTS portable (extrait)
│   ├── archives/                # supprimé pour alléger (voir outils/LISEZMOI.md)
│   ├── installer.ps1/.bat       # installation guidée des outils
│   ├── verifier.ps1/.bat        # contrôle de l'environnement
│   └── environnement.ps1        # PATH pour une session PowerShell
├── deploy/
│   ├── nginx.conf               # Variante pour installation système
│   └── atelierpro.service       # Unité systemd durcie
├── start.sh / stop.sh           # Démarrage / arrêt Linux
├── start.ps1 / stop.ps1         # Démarrage / arrêt Windows (PowerShell)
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

Contraintes SQL : rôles, états et statuts de réparation vérifiés par
`CHECK`, quantité positive, date de sortie cohérente contrôlée côté Rust, index sur
les colonnes filtrées et **unicité `(service_id, numero_reparation)`**.
Le schéma est versionné par `PRAGMA user_version` ; `db.rs` applique les migrations
nécessaires aux bases existantes (ajout idempotent des tables réparations et de la
colonne `audit_logs.reparation_id`).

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

- **Node.js** 20.19+ (ou 22.12+) et npm
- **Rust** 1.92+ (stable) avec Cargo
- Dépendances système Tauri v2 pour Linux (WebKitGTK, etc.) :
  <https://v2.tauri.app/start/prerequisites/>
- **nginx** (uniquement pour le déploiement web)

Sous **Windows**, aucun de ces outils n'est nécessaire au départ : le dossier
`outils/` fournit nginx et Node.js portables, et `outils/installer.bat` installe
Rust, les Build Tools C++ (MSVC) et WebView2. Voir `outils/LISEZMOI.md`.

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

## Démarrage intranet avec les scripts

Les scripts de la racine automatisent tout le cycle : vérification des outils,
installation contrôlée des dépendances npm (`npm ci --include=dev`), `npm run build`,
compilation Rust en release, lancement du backend en arrière-plan, génération de la
configuration nginx et démarrage ou rechargement de nginx.

### Linux (Arch Linux)

```bash
# Prérequis
sudo pacman -S --needed nodejs npm rust nginx curl

# Démarrage (port 80 ; sudo est demandé si nécessaire)
./start.sh
# Variante sans privilège root : port non privilégié
ATELIERPRO_HTTP_PORT=8088 ./start.sh

# Arrêt
./stop.sh
```

`start.sh` utilise `nginx/nginx.conf` et écrit une copie adaptée dans
`run/nginx.conf` (port et utilisateur des processus). Les fichiers d'exécution sont :

| Élément | Chemin |
| --- | --- |
| Base SQLite | `data/atelierpro.db` |
| Sauvegardes | `data/backups/` |
| Journal backend | `logs/backend.log` |
| Journaux nginx | `logs/nginx-error.log`, `logs/nginx-access.log` |
| PID | `run/backend.pid`, `run/nginx.pid` |

Si le port 80 est déjà utilisé, choisissez un autre port avec
`ATELIERPRO_HTTP_PORT`. Si nginx n'est pas installé, le script s'arrête avec la
commande d'installation à exécuter.

> Lancez `./start.sh` en tant qu'utilisateur normal : le script n'élève les
> privilèges que pour nginx. Évitez `sudo ./start.sh`, qui ferait tourner le
> backend et créerait `data/` avec les droits de root.

### Windows (PowerShell)

Le dossier `outils/` contient les outils nécessaires (nginx et Node.js portables,
installateurs Rust/Build Tools/WebView2). Installation initiale :

```powershell
# 1. Installer Rust, les Build Tools C++ et WebView2 (UAC pour ces deux derniers)
.\outils\installer.bat

# 2. Vérifier que tout est prêt
.\outils\verifier.bat

# 3. Démarrer l'application (ou double-cliquer sur start.bat)
.\start.ps1
# ou : $env:ATELIERPRO_HTTP_PORT = "8088"; .\start.ps1

# 4. Arrêter (ou double-cliquer sur stop.bat)
.\stop.ps1
```

Les fichiers `start.bat` et `stop.bat` à la racine lancent les scripts PowerShell
avec la stratégie d'exécution contournée : ils peuvent être double-cliqués sans
modifier la configuration de Windows.

`start.ps1` utilise automatiquement `outils\nodejs` et `outils\nginx\nginx.exe`
lorsqu'ils existent ; il n'est pas nécessaire de modifier le `PATH` de Windows.
Pour travailler manuellement dans une session PowerShell :

```powershell
. .\outils\environnement.ps1
npm run dev
cargo run --manifest-path src-tauri\Cargo.toml --features server --bin atelierpro-server
```

Les chemins de données, journaux et PID sont les mêmes que sous Linux (`data\`,
`logs\`, `run\`). Les détails, tailles, prérequis Internet et dépannage sont dans
`outils/LISEZMOI.md`.

Points spécifiques à Windows :

- **Port 80** : nginx ne peut l'ouvrir qu'avec des droits administrateur. Si
  `start.bat` est double-cliqué sans élévation, le script bascule automatiquement
  sur le port **8088** et affiche l'URL. Pour imposer un port, définissez
  `ATELIERPRO_HTTP_PORT` et lancez le script en administrateur si le port est
  inférieur à 1024.
- **Ne copiez pas `node_modules`** depuis Linux/macOS : les binaires `.bin\tsc.cmd`
  et `vite.cmd` propres à Windows seraient absents. `start.ps1` détecte ce cas et
  réinstalle les dépendances avec `npm ci --include=dev`.
- **Chemin court** : évitez les dossiers très profonds (`Downloads\...\...`) à
  cause de la limite de 260 caractères de Windows. Préférez par exemple
  `C:\AtelierPro`.
- **Pare-feu** : au premier démarrage, Windows peut demander l'autorisation pour
  `nginx.exe`. Acceptez pour les réseaux privés afin de rendre l'intranet
  accessible aux autres postes.
- **Mode desktop** : `npm run tauri build` produit un installateur NSIS dans
  `src-tauri\target\release\bundle\nsis\` (WiX/MSI peut nécessiter Internet).

> Si le port 80 est déjà utilisé (IIS, service Windows, autre serveur web),
> utilisez `ATELIERPRO_HTTP_PORT` avec un port libre, par exemple 8088.

### Variables reconnues par les scripts

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `ATELIERPRO_HTTP_PORT` | `80` | port d'écoute nginx (intranet) |
| `ATELIERPRO_BIND` | `127.0.0.1:8080` | adresse d'écoute du backend Rust |
| `ATELIERPRO_DATA_DIR` | `./data` | dossier de la base et des sauvegardes |
| `ATELIERPRO_SECURE_COOKIES` | désactivé | `1` pour ajouter `Secure` au cookie (HTTPS) |

> Sans `ATELIERPRO_DATA_DIR`, le serveur autonome utilise
> `$XDG_DATA_HOME/com.ateliers.gestionmateriel` (ou `~/.local/share/...`) sous Linux
> et `%APPDATA%\com.ateliers.gestionmateriel` (repli `%LOCALAPPDATA%`) sous Windows.
> Les scripts `start.sh` / `start.ps1` imposent `./data`.

> Pour un accès distant, placez nginx derrière TLS (reverse proxy d'entreprise ou
> certificat) et activez `ATELIERPRO_SECURE_COOKIES=1` avant le démarrage.

## Déploiement web (nginx + systemd)

Le frontend est servi statiquement par nginx ; les appels `/api/...` sont relayés
vers le binaire `atelierpro-server` qui réutilise exactement les mêmes règles métier
que la version desktop.

### 1. Préparer les fichiers

```bash
# Depuis la racine du projet
npm ci
npm run build                                  # produit dist/
cargo build --release --manifest-path src-tauri/Cargo.toml \
  --features server --bin atelierpro-server

sudo groupadd --system atelierpro 2>/dev/null || true
sudo useradd --system --gid atelierpro --home-dir /var/lib/atelierpro \
  --shell /usr/sbin/nologin atelierpro 2>/dev/null || true
sudo install -d -o atelierpro -g atelierpro -m 0700 /var/lib/atelierpro
sudo install -d -o root -g root -m 0755 /opt/atelierpro /var/www/atelierpro

sudo install -o root -g root -m 0755 \
  src-tauri/target/release/atelierpro-server /opt/atelierpro/
sudo cp -r dist/. /var/www/atelierpro/
sudo chown -R root:root /var/www/atelierpro
```

### 2. Service système

```bash
sudo cp deploy/atelierpro.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now atelierpro
systemctl status atelierpro
```

Variables d'environnement reconnues :

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `ATELIERPRO_DATA_DIR` | `~/.local/share/com.ateliers.gestionmateriel` (ou `/var/lib/atelierpro` via l'unité systemd) | dossier de la base SQLite |
| `ATELIERPRO_BIND` | `127.0.0.1:8080` | adresse d'écoute de l'API |
| `ATELIERPRO_SECURE_COOKIES` | désactivé | `1` pour ajouter `Secure` au cookie (HTTPS) |

### 3. nginx

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/atelierpro
# Adapter server_name et root si besoin
sudo ln -s /etc/nginx/sites-available/atelierpro /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

`deploy/nginx.conf` est la variante pour une installation nginx système
(`sites-available`, service `systemctl`). Le fichier `nginx/nginx.conf` est la
configuration autonome utilisée par `start.sh` / `start.ps1` : elle possède ses
propres blocs `events`/`http` et doit être lancée avec la racine du projet comme
préfixe nginx.

Le site est alors accessible sur `http://<serveur>/`. Pour un accès distant,
placez nginx derrière TLS (certbot ou proxy d'entreprise) et activez
`ATELIERPRO_SECURE_COOKIES=1` avant de redémarrer le service.

> La base web est **distincte** de celle du desktop : elle est créée au premier
> démarrage dans `ATELIERPRO_DATA_DIR`. Le mot de passe du compte initial `admin`
> provient de `ATELIERPRO_ADMIN_PASSWORD` ou, à défaut, est généré aléatoirement et
> affiché une seule fois au démarrage. Ce mot de passe temporaire doit être changé à
> la première connexion.

## Notes d'exploitation

- Desktop : l'export CSV / Excel est écrit dans le dossier **Téléchargements** (repli :
  dossier de données applicatif, puis dossier temporaire). Le chemin exact est affiché
  après l'export et l'opération est journalisée.
- Web : l'export est renvoyé par l'API avec `Content-Disposition` et téléchargé par le
  navigateur ; l'opération est journalisée de la même façon.
- Les sauvegardes SQLite sont conservées dans `data/backups/` (ou
  `$ATELIERPRO_DATA_DIR/backups/`). Une restauration crée automatiquement une copie de
  sécurité de l'état courant et invalide toutes les sessions.
- Après 5 échecs consécutifs, un compte est verrouillé 15 minutes. Un administrateur
  peut le déverrouiller immédiatement depuis **Administration → Utilisateurs**.
- La fiche imprimable utilise le CSS `@media print` : seule la fiche est imprimée.
- Les graphiques et KPI sont calculés côté Rust, jamais côté navigateur.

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
| `GET`/`DELETE` | `/api/backups/{filename}` | téléchargement / suppression (ADMIN) |
| `POST` | `/api/backups/{filename}/restore` | restauration SQLite (ADMIN) |

Les filtres de liste et d'export acceptent `search`, `etat`,
`serviceId` (accès global), `dateFrom` et `dateTo` (`AAAA-MM-JJ`, bornes incluses).
Les réparations acceptent `search`, `statut`, `priorite`,
`serviceId` (accès global), `dateFrom` et `dateTo` (période de réception).

## Tests rapides (Arch Linux)

```bash
# 1. Outils et compilation
sudo pacman -S --needed nodejs npm rust nginx curl
npm ci
npm run build
cargo build --release --manifest-path src-tauri/Cargo.toml \
  --features server --bin atelierpro-server

# 2. Démarrage (utiliser 8088 si le port 80 est occupé)
#    Choisir explicitement le mot de passe initial du compte admin :
export ATELIERPRO_ADMIN_PASSWORD='Admin123!'
./start.sh
# ou : ATELIERPRO_HTTP_PORT=8088 ./start.sh
# Sans cette variable, un mot de passe aléatoire est affiché dans logs/backend.log

# 3. Santé de l'API
curl -fsS http://localhost/api/health

# 4. Connexion (le compte initial doit changer son mot de passe)
curl -i -c /tmp/atelierpro.cookies \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"Admin123!"}' \
  http://localhost/api/login

# 5. Changement obligatoire du mot de passe
curl -i -b /tmp/atelierpro.cookies \
  -H 'Content-Type: application/json' \
  -d '{"currentPassword":"Admin123!","newPassword":"Admin456!"}' \
  http://localhost/api/change-password

# 6. Accès aux données après changement
curl -fsS -b /tmp/atelierpro.cookies http://localhost/api/stats

# 7. Filtre par période (bornes incluses)
curl -fsS -b /tmp/atelierpro.cookies \
  'http://localhost/api/equipements?dateFrom=2026-01-01&dateTo=2026-01-31'

# 7 bis. Réparations : réception, liste filtrée, export CSV
curl -fsS -b /tmp/atelierpro.cookies \
  -H 'Content-Type: application/json' \
  -d '{"serviceId":1,"numeroReparation":"","provenance":"Service opérations","dateReception":"2026-12-05","panneDeclaree":"Écran noir","nomMateriel":"Module test","quantite":1,"unite":"Unité","technicienResponsable":"Tech","priorite":"NORMALE"}' \
  http://localhost/api/reparations
curl -fsS -b /tmp/atelierpro.cookies \
  'http://localhost/api/reparations?statut=EN_ATTENTE_DIAGNOSTIC&priorite=NORMALE'
curl -fsS -b /tmp/atelierpro.cookies -o /tmp/reparations.csv \
  http://localhost/api/reparations/export.csv

# 8. Sauvegarde SQLite (ADMIN)
curl -fsS -b /tmp/atelierpro.cookies -X POST http://localhost/api/backups

# 9. Arrêt
./stop.sh
```

En cas de problème, consulter `logs/backend.log` et
`logs/nginx-error.log`. Le port de l'URL doit être remplacé (`http://localhost:8088`)
si `ATELIERPRO_HTTP_PORT=8088` a été utilisé.
# gestion-de-stock-
