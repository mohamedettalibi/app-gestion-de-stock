#!/usr/bin/env bash
# =============================================================================
# AtelierPro — démarrage de l'intranet (backend Rust + frontend nginx)
# =============================================================================
#
# Utilisation :
#   ./start.sh                         # port 80 (sudo demandé si nécessaire)
#   ATELIERPRO_HTTP_PORT=8088 ./start.sh
#
# Le script :
#   1. vérifie cargo, node/npm et nginx ;
#   2. installe les dépendances npm si nécessaire ;
#   3. compile le frontend (`npm run build`) ;
#   4. compile le serveur Rust en release ;
#   5. lance le backend en arrière-plan (logs/backend.log, run/backend.pid) ;
#   6. génère run/nginx.conf puis démarre ou recharge nginx ;
#   7. affiche l'URL intranet.
# =============================================================================

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

# Si le script est lancé avec sudo, les outils installés pour l'utilisateur
# appelant (rustup, nvm) ne sont pas forcément dans le PATH de root.
INVOKER="${SUDO_USER:-$(id -un)}"
INVOKER_HOME="$(getent passwd "$INVOKER" 2>/dev/null | cut -d: -f6 || true)"
if [ -z "${INVOKER_HOME:-}" ]; then
    INVOKER_HOME="$HOME"
fi

PORT="${ATELIERPRO_HTTP_PORT:-80}"
BACKEND_BIND="${ATELIERPRO_BIND:-127.0.0.1:8080}"
DATA_DIR="${ATELIERPRO_DATA_DIR:-$ROOT/data}"
LOGS_DIR="$ROOT/logs"
RUN_DIR="$ROOT/run"
NGINX_SOURCE="$ROOT/nginx/nginx.conf"
NGINX_RUNTIME="$RUN_DIR/nginx.conf"
BACKEND_PID_FILE="$RUN_DIR/backend.pid"
NGINX_PID_FILE="$RUN_DIR/nginx.pid"
BACKEND_LOG="$LOGS_DIR/backend.log"
BACKEND_BIN="$ROOT/src-tauri/target/release/atelierpro-server"

log()  { printf '\033[1;36m[atelierpro]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[atelierpro]\033[0m %s\n' "$*" >&2; }
fail() { printf '\033[1;31m[atelierpro]\033[0m %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------------------
# 1. Vérification des outils
# ---------------------------------------------------------------------------
if ! command -v cargo >/dev/null 2>&1; then
    for candidate in "$INVOKER_HOME/.cargo/bin" "/usr/local/cargo/bin" "/opt/rust/bin"; do
        if [ -x "$candidate/cargo" ]; then
            export PATH="$candidate:$PATH"
            break
        fi
    done
fi

if ! command -v npm >/dev/null 2>&1; then
    # Node installé via nvm : récupère la dernière version disponible.
    for candidate in "$INVOKER_HOME"/.nvm/versions/node/*/bin; do
        if [ -x "$candidate/npm" ]; then
            export PATH="$candidate:$PATH"
            break
        fi
    done
fi

command -v cargo >/dev/null 2>&1 || fail "cargo est introuvable. Installez Rust : https://rustup.rs/"
command -v node  >/dev/null 2>&1 || fail "node est introuvable. Installez Node.js 18+ (ex. sudo pacman -S nodejs npm)."
command -v npm   >/dev/null 2>&1 || fail "npm est introuvable. Installez npm (ex. sudo pacman -S npm)."

NGINX_BIN="$(command -v nginx || true)"
if [ -z "$NGINX_BIN" ]; then
    fail "nginx est introuvable. Installez-le (ex. sudo pacman -S nginx) puis relancez ./start.sh."
fi

case "$PORT" in
    ''|*[!0-9]*) fail "ATELIERPRO_HTTP_PORT doit être un nombre entier (port TCP)." ;;
esac
if [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
    fail "ATELIERPRO_HTTP_PORT doit être compris entre 1 et 65535."
fi

BACKEND_PORT="${BACKEND_BIND##*:}"
if [ "$PORT" = "$BACKEND_PORT" ]; then
    fail "Le port nginx ($PORT) ne peut pas être identique au port du backend ($BACKEND_PORT)."
fi

# Cible réellement utilisée par nginx. Une écoute sur 0.0.0.0 (ou [::]) est
# jointe via la boucle locale, qui est toujours disponible sur la machine.
BACKEND_PROXY="$BACKEND_BIND"
case "$BACKEND_BIND" in
    0.0.0.0:*) BACKEND_PROXY="127.0.0.1:${BACKEND_BIND#*:}" ;;
    "[::]:"*)  BACKEND_PROXY="127.0.0.1:${BACKEND_BIND#*:}" ;;
esac

if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    fail "curl ou wget est requis pour vérifier que le backend répond."
fi

# ---------------------------------------------------------------------------
# 2. Dépendances et build frontend
# ---------------------------------------------------------------------------
need_install=0
if [ ! -d "$ROOT/node_modules" ] || \
   [ ! -x "$ROOT/node_modules/.bin/tsc" ] || \
   [ ! -x "$ROOT/node_modules/.bin/vite" ] || \
   { [ -f "$ROOT/package-lock.json" ] && [ "$ROOT/package-lock.json" -nt "$ROOT/node_modules/.package-lock.json" ]; }; then
    need_install=1
fi

if [ "$need_install" -eq 1 ]; then
    log "Installation des dépendances npm…"
    # --include=dev garantit typescript/vite même si NODE_ENV=production.
    if [ -f "$ROOT/package-lock.json" ]; then
        npm ci --include=dev || npm install --include=dev
    else
        npm install --include=dev
    fi
    if [ ! -x "$ROOT/node_modules/.bin/tsc" ] || [ ! -x "$ROOT/node_modules/.bin/vite" ]; then
        fail "Les outils de build npm (typescript/vite) sont introuvables après installation."
    fi
else
    log "Dépendances npm déjà présentes."
fi

log "Compilation du frontend (npm run build)…"
npm run build

# ---------------------------------------------------------------------------
# 3. Build du serveur Rust
# ---------------------------------------------------------------------------
log "Compilation du serveur Rust en release…"
cargo build --release \
    --manifest-path "$ROOT/src-tauri/Cargo.toml" \
    --features server \
    --bin atelierpro-server

[ -x "$BACKEND_BIN" ] || fail "Binaire serveur introuvable après compilation : $BACKEND_BIN"

# ---------------------------------------------------------------------------
# 4. Dossiers d'exécution et permissions
# ---------------------------------------------------------------------------
mkdir -p "$LOGS_DIR" "$RUN_DIR" "$DATA_DIR"
chmod 700 "$DATA_DIR" "$LOGS_DIR" "$RUN_DIR" 2>/dev/null || true

# ---------------------------------------------------------------------------
# 5. Démarrage du backend (arrêt préalable d'une instance éventuelle)
# ---------------------------------------------------------------------------
if [ -f "$BACKEND_PID_FILE" ]; then
    OLD_PID="$(cat "$BACKEND_PID_FILE" 2>/dev/null || true)"
    if [ -n "${OLD_PID:-}" ] && kill -0 "$OLD_PID" 2>/dev/null; then
        log "Arrêt du backend précédent (PID $OLD_PID)…"
        kill "$OLD_PID" 2>/dev/null || true
        for _ in $(seq 1 20); do
            kill -0 "$OLD_PID" 2>/dev/null || break
            sleep 0.25
        done
        kill -9 "$OLD_PID" 2>/dev/null || true
    fi
    rm -f "$BACKEND_PID_FILE"
fi

log "Démarrage du backend sur $BACKEND_BIND…"
nohup env \
    ATELIERPRO_DATA_DIR="$DATA_DIR" \
    ATELIERPRO_BIND="$BACKEND_BIND" \
    "$BACKEND_BIN" >>"$BACKEND_LOG" 2>&1 &
BACKEND_PID=$!
echo "$BACKEND_PID" > "$BACKEND_PID_FILE"

HEALTH_URL="http://${BACKEND_BIND}/api/health"
case "$BACKEND_BIND" in
    0.0.0.0:*) HEALTH_URL="http://127.0.0.1:${BACKEND_BIND#*:}/api/health" ;;
    "[::]:"*)  HEALTH_URL="http://127.0.0.1:${BACKEND_BIND#*:}/api/health" ;;
esac

HEALTHY=0
for _ in $(seq 1 80); do
    if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
        break
    fi
    if command -v curl >/dev/null 2>&1; then
        if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
            HEALTHY=1
            break
        fi
    elif wget -q -T 2 -O /dev/null "$HEALTH_URL" 2>/dev/null; then
        HEALTHY=1
        break
    fi
    sleep 0.25
done

if [ "$HEALTHY" -ne 1 ]; then
    warn "Le backend ne répond pas sur $HEALTH_URL."
    warn "Dernières lignes de $BACKEND_LOG :"
    tail -n 30 "$BACKEND_LOG" >&2 || true
    kill "$BACKEND_PID" 2>/dev/null || true
    rm -f "$BACKEND_PID_FILE"
    fail "Démarrage du backend interrompu."
fi
log "Backend prêt (PID $BACKEND_PID)."

# ---------------------------------------------------------------------------
# 6. Configuration nginx d'exécution
# ---------------------------------------------------------------------------
RUN_USER="$INVOKER"
USE_SUDO=0

if [ "$(id -u)" -ne 0 ]; then
    if [ "$PORT" -lt 1024 ]; then
        USE_SUDO=1
    elif [ -f "$NGINX_PID_FILE" ] && [ "$(stat -c %u "$NGINX_PID_FILE" 2>/dev/null || echo 1)" -eq 0 ]; then
        USE_SUDO=1
    fi
fi

if [ "$USE_SUDO" -eq 1 ]; then
    command -v sudo >/dev/null 2>&1 || fail "Le port $PORT nécessite les droits root et sudo est introuvable. Utilisez ATELIERPRO_HTTP_PORT=8088."
    log "Autorisation sudo nécessaire pour nginx (port $PORT)…"
    sudo -v || fail "Autorisation sudo refusée."
fi

nginx_cmd() {
    if [ "$USE_SUDO" -eq 1 ]; then
        sudo "$NGINX_BIN" "$@"
    else
        "$NGINX_BIN" "$@"
    fi
}

# Copie du fichier de configuration avec adaptation du port. Le préfixe nginx
# est la racine du projet : `root dist`, `logs/` et `run/` sont donc relatifs.
{
    if [ "$USE_SUDO" -eq 1 ] || [ "$(id -u)" -eq 0 ]; then
        printf 'user %s;\n' "$RUN_USER"
    fi
    sed -e "s|^[[:space:]]*listen 80;.*|    listen ${PORT};|" \
        -e "s|^[[:space:]]*listen \[::\]:80;.*|    listen [::]:${PORT};|" \
        -e "s|proxy_pass http://127.0.0.1:8080;|proxy_pass http://${BACKEND_PROXY};|" \
        "$NGINX_SOURCE"
} > "$NGINX_RUNTIME"

log "Vérification de la configuration nginx…"
nginx_cmd -p "$ROOT/" -c "$NGINX_RUNTIME" -t

if [ -f "$NGINX_PID_FILE" ]; then
    NGINX_PID="$(cat "$NGINX_PID_FILE" 2>/dev/null || true)"
else
    NGINX_PID=""
fi

if [ -n "${NGINX_PID:-}" ] && kill -0 "$NGINX_PID" 2>/dev/null; then
    log "Rechargement de nginx (PID $NGINX_PID)…"
    nginx_cmd -p "$ROOT/" -c "$NGINX_RUNTIME" -s reload
else
    log "Démarrage de nginx…"
    nginx_cmd -p "$ROOT/" -c "$NGINX_RUNTIME"
fi

# Laisse à nginx le temps d'écrire son fichier PID.
for _ in $(seq 1 20); do
    [ -f "$NGINX_PID_FILE" ] && break
    sleep 0.1
done

if [ ! -f "$NGINX_PID_FILE" ] || ! kill -0 "$(cat "$NGINX_PID_FILE" 2>/dev/null || echo 0)" 2>/dev/null; then
    warn "nginx ne semble pas avoir démarré. Consultez $LOGS_DIR/nginx-error.log."
    tail -n 30 "$LOGS_DIR/nginx-error.log" >&2 || true
    fail "Démarrage de nginx interrompu."
fi

# ---------------------------------------------------------------------------
# 7. URL finale
# ---------------------------------------------------------------------------
if [ "$PORT" -eq 80 ]; then
    URL="http://localhost/"
else
    URL="http://localhost:${PORT}/"
fi

log "AtelierPro est disponible sur : $URL"
log "API locale : http://${BACKEND_BIND}/api/health"
log "Journaux : $LOGS_DIR/backend.log et $LOGS_DIR/nginx-error.log"
log "Arrêt : ./stop.sh"
