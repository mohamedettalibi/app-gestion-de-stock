#!/usr/bin/env bash
# =============================================================================
# AtelierPro — arrêt de l'intranet (backend Rust + nginx)
# =============================================================================
#
# Arrête proprement le backend et le master nginx lancés par start.sh.
# Les données (data/) et les journaux (logs/) sont conservés.
# =============================================================================

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

RUN_DIR="$ROOT/run"
LOGS_DIR="$ROOT/logs"
BACKEND_PID_FILE="$RUN_DIR/backend.pid"
NGINX_PID_FILE="$RUN_DIR/nginx.pid"
NGINX_RUNTIME="$RUN_DIR/nginx.conf"

log()  { printf '\033[1;36m[atelierpro]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[atelierpro]\033[0m %s\n' "$*" >&2; }

# ---------------------------------------------------------------------------
# Frontend Vite (mode local sans nginx : `npm run dev`)
# ---------------------------------------------------------------------------
FRONTEND_PID_FILE="$RUN_DIR/frontend.pid"
if [ -f "$FRONTEND_PID_FILE" ]; then
    FRONTEND_PID="$(cat "$FRONTEND_PID_FILE" 2>/dev/null || true)"
    if [ -n "${FRONTEND_PID:-}" ] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
        log "Arrêt du serveur de développement Vite (PID $FRONTEND_PID)…"
        kill "$FRONTEND_PID" 2>/dev/null || true
    fi
    rm -f "$FRONTEND_PID_FILE"
fi

# ---------------------------------------------------------------------------
# Backend
# ---------------------------------------------------------------------------
if [ -f "$BACKEND_PID_FILE" ]; then
    BACKEND_PID="$(cat "$BACKEND_PID_FILE" 2>/dev/null || true)"
    if [ -n "${BACKEND_PID:-}" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
        log "Arrêt du backend (PID $BACKEND_PID)…"
        kill "$BACKEND_PID" 2>/dev/null || true
        for _ in $(seq 1 40); do
            kill -0 "$BACKEND_PID" 2>/dev/null || break
            sleep 0.25
        done
        if kill -0 "$BACKEND_PID" 2>/dev/null; then
            warn "Le backend ne s'arrête pas, envoi de SIGKILL."
            kill -9 "$BACKEND_PID" 2>/dev/null || true
        fi
    else
        log "Aucun backend actif (fichier PID obsolète)."
    fi
    rm -f "$BACKEND_PID_FILE"
else
    log "Aucun backend à arrêter."
fi

# ---------------------------------------------------------------------------
# nginx
# ---------------------------------------------------------------------------
if [ -f "$NGINX_PID_FILE" ]; then
    NGINX_PID="$(cat "$NGINX_PID_FILE" 2>/dev/null || true)"
    if [ -n "${NGINX_PID:-}" ] && kill -0 "$NGINX_PID" 2>/dev/null; then
        USE_SUDO=0
        if [ "$(id -u)" -ne 0 ] && [ "$(stat -c %u "$NGINX_PID_FILE" 2>/dev/null || echo 1)" -eq 0 ]; then
            USE_SUDO=1
        fi

        NGINX_BIN="$(command -v nginx || true)"
        if [ -n "$NGINX_BIN" ] && [ -f "$NGINX_RUNTIME" ]; then
            log "Arrêt de nginx (PID $NGINX_PID)…"
            if [ "$USE_SUDO" -eq 1 ]; then
                sudo -v || true
                sudo "$NGINX_BIN" -p "$ROOT/" -c "$NGINX_RUNTIME" -s quit 2>/dev/null || true
            else
                "$NGINX_BIN" -p "$ROOT/" -c "$NGINX_RUNTIME" -s quit 2>/dev/null || true
            fi
        fi

        for _ in $(seq 1 40); do
            kill -0 "$NGINX_PID" 2>/dev/null || break
            sleep 0.25
        done

        if kill -0 "$NGINX_PID" 2>/dev/null; then
            warn "nginx ne s'arrête pas, envoi de SIGTERM."
            if [ "$USE_SUDO" -eq 1 ]; then
                sudo kill -TERM "$NGINX_PID" 2>/dev/null || true
            else
                kill -TERM "$NGINX_PID" 2>/dev/null || true
            fi
            sleep 1
            if kill -0 "$NGINX_PID" 2>/dev/null; then
                if [ "$USE_SUDO" -eq 1 ]; then
                    sudo kill -9 "$NGINX_PID" 2>/dev/null || true
                else
                    kill -9 "$NGINX_PID" 2>/dev/null || true
                fi
            fi
        fi
    else
        log "Aucun nginx actif (fichier PID obsolète)."
    fi
    rm -f "$NGINX_PID_FILE"
else
    log "Aucun nginx à arrêter."
fi

log "AtelierPro est arrêté. Données et journaux conservés dans data/ et logs/."
