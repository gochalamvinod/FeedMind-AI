#!/bin/sh
set -e

CHROMA_URL_VAL="${CHROMA_URL:-http://127.0.0.1:8000}"
CHROMA_DATA_VAL="${CHROMA_DATA_DIR:-/tmp/chroma_data}"

case "$CHROMA_URL_VAL" in
  http://127.0.0.1*|http://localhost*|127.0.0.1*|localhost*|"")
    if command -v chroma >/dev/null 2>&1; then
      mkdir -p "$CHROMA_DATA_VAL"
      echo "[RenderStart] Starting local ChromaDB at 127.0.0.1:8000 (path: $CHROMA_DATA_VAL)..."
      chroma run --path "$CHROMA_DATA_VAL" --host 127.0.0.1 --port 8000 >/tmp/chroma.log 2>&1 &
      node -e "
        const http = require('http');
        const deadline = Date.now() + 25000;
        (function poll() {
          const req = http.get('http://127.0.0.1:8000/api/v2/heartbeat', (res) => {
            if (res.statusCode >= 200 && res.statusCode < 500) process.exit(0);
            retry();
          });
          req.on('error', retry);
          function retry() {
            if (Date.now() > deadline) {
              console.warn('[RenderStart] ChromaDB slow to start; continuing startup.');
              process.exit(0);
            }
            setTimeout(poll, 400);
          }
        })();
      "
    else
      echo "[RenderStart] chroma CLI not found; expecting external CHROMA_URL=$CHROMA_URL_VAL"
    fi
    ;;
  *)
    echo "[RenderStart] Using external ChromaDB at $CHROMA_URL_VAL"
    ;;
esac

exec node server/server.js
