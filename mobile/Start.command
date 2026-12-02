#!/bin/zsh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo 'Node.js is required. Install it from https://nodejs.org/ and try again.'
  read -k 1
  exit 1
fi
if curl --silent --fail http://localhost:3211/glyphs.json >/dev/null 2>&1; then
  open 'http://localhost:3211'
  exit 0
fi
if [ ! -d node_modules/socket.io ]; then
  npm install --no-audit --no-fund || exit 1
fi
node server.cjs &
demo_pid=$!
trap 'kill "$demo_pid" 2>/dev/null' EXIT INT TERM
for attempt in {1..30}; do
  if curl --silent --fail http://localhost:3211/glyphs.json >/dev/null 2>&1; then
    open 'http://localhost:3211'
    break
  fi
  sleep 0.2
done
wait "$demo_pid"
