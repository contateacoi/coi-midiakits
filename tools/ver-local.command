#!/bin/bash
# Abre o site neste computador, sem publicar nada. Dois cliques no Finder.
# Para fechar: Ctrl+C ou fechar a janela do Terminal.
cd "$(dirname "$0")/.." || exit 1
PORTA=8080
while lsof -iTCP:$PORTA -sTCP:LISTEN >/dev/null 2>&1; do PORTA=$((PORTA + 1)); done
echo "Site local: http://localhost:$PORTA/"
(sleep 1; open "http://localhost:$PORTA/") &
exec python3 -m http.server "$PORTA" --bind 127.0.0.1
