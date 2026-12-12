#!/bin/sh
# Browser checks with Google mocked. Needs Python Playwright and Chrome.
# Usage: tests/browser/run.sh   (serves the repo on port 8766 while it runs)
cd "$(dirname "$0")/../.." || exit 1
python3 -m http.server 8766 >/dev/null 2>&1 & SERVER=$!
sleep 1
for t in tests/browser/*.py; do echo "== $t"; python3 "$t" 2>&1 | grep -v '^\[agent-proxy\]'; done
kill $SERVER
