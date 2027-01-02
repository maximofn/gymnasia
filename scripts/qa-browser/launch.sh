#!/usr/bin/env bash
# Abre el navegador de pruebas de Gymnasia: un Brave con perfil propio y
# permanente, solo para las sesiones de este proyecto. Si ya está abierto, no
# abre otro. El perfil vive fuera del repositorio porque guarda las claves API
# que el mantenedor escribe a mano en la app.
set -euo pipefail

PORT="${GYMNASIA_BROWSER_PORT:-9333}"
PROFILE="${GYMNASIA_BROWSER_PROFILE:-$HOME/.local/share/gymnasia-browser}"
URL="${1:-https://gymnasia.maximofn.com/}"
ENDPOINT="http://127.0.0.1:$PORT"

if curl -fsS --max-time 2 "$ENDPOINT/json/version" >/dev/null 2>&1; then
  echo "Ya estaba abierto: $ENDPOINT"
  exit 0
fi

# Brave y no el Chromium de Playwright: Ubuntu no deja a ese Chromium activar su
# aislamiento (sandbox), y aquí no se desactiva porque el perfil guarda claves.
BROWSER="$(command -v brave-browser || true)"
[ -n "$BROWSER" ] || { echo "Falta Brave (brave-browser)." >&2; exit 1; }

mkdir -p "$PROFILE"
chmod 700 "$PROFILE"
export DISPLAY="${DISPLAY:-:0}"
export XAUTHORITY="${XAUTHORITY:-/run/user/$(id -u)/gdm/Xauthority}"

# --disable-gpu: las GPU de wallabot se reservan para los modelos y las compilaciones.
systemd-run --user --quiet --collect --unit=gymnasia-browser \
  --setenv=DISPLAY="$DISPLAY" --setenv=XAUTHORITY="$XAUTHORITY" \
  "$BROWSER" --user-data-dir="$PROFILE" \
  --remote-debugging-address=127.0.0.1 --remote-debugging-port="$PORT" \
  --no-first-run --no-default-browser-check --disable-gpu \
  --window-size=1100,1000 "$URL"

for _ in $(seq 1 30); do
  if curl -fsS --max-time 2 "$ENDPOINT/json/version" >/dev/null 2>&1; then
    echo "Abierto: $ENDPOINT (perfil $PROFILE)"
    exit 0
  fi
  sleep 1
done
echo "El navegador no responde. Mira: journalctl --user -u gymnasia-browser" >&2
exit 1
