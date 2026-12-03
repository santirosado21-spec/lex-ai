#!/bin/bash
# Script exacto que se corrió en el equipo de Pedro (MacBook Air Intel, 8 GB) el 2026-12-03.
# Todo queda en una carpeta aparte: Node portátil verificado por SHA256, clon superficial,
# dependencias y Chromium de Playwright locales. No instala nada en el sistema ni deja servicios.
set -euo pipefail
B=/Users/cordelius/rejon-medicion-8gb
NODE_V=v22.23.5
cd "$B"
echo "== inicio $(date -u +%FT%TZ)"
if [ ! -d "node-$NODE_V-darwin-x64" ]; then
  curl -fsSLO "https://nodejs.org/dist/$NODE_V/node-$NODE_V-darwin-x64.tar.gz"
  curl -fsSLO "https://nodejs.org/dist/$NODE_V/SHASUMS256.txt"
  grep " node-$NODE_V-darwin-x64.tar.gz\$" SHASUMS256.txt | shasum -a 256 -c -
  tar xzf "node-$NODE_V-darwin-x64.tar.gz"
fi
export PATH="$B/node-$NODE_V-darwin-x64/bin:$PATH"
export PLAYWRIGHT_BROWSERS_PATH="$B/pw-browsers"
node -v
if [ ! -d repo ]; then git clone --depth 1 https://github.com/santirosado21-spec/lex-ai repo; fi
cd repo
git rev-parse HEAD
npm ci --no-audit --no-fund
npx playwright install chromium
npm run build
echo "== preparado $(date -u +%FT%TZ)"
mkdir -p "$B/resultados"
for i in 1 2 3; do
  memory_pressure | tail -1 > "$B/resultados/memoria-antes-$i.txt" || true
  pmset -g therm > "$B/resultados/termico-antes-$i.txt" 2>&1 || true
  /usr/bin/time -l node scripts/measure-privacy-baseline.mjs --output "$B/resultados/baseline-$i.json" 2> "$B/resultados/time-$i.txt"
  memory_pressure | tail -1 > "$B/resultados/memoria-despues-$i.txt" || true
  sleep 20
done
echo "== fin $(date -u +%FT%TZ)"
