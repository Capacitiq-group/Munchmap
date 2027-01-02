#!/bin/bash
# One-command dev environment provision for the NUMO monorepo (sandbox or CI).
# Provisions PocketBase 0.29.3 + schema + superuser + demo seed + the
# 8090->8099 forwarder (client bundles were built against :8090) and starts
# the supervised PB process. Idempotent: safe to re-run after sandbox recycles.
#
# Usage: bash scripts/dev-env.sh
set -e
REPO="$(cd "$(dirname "$0")/.." && pwd)"
PB_DIR=/tmp/pbtest
RUN_DIR=/tmp/numo-run

mkdir -p "$PB_DIR" "$RUN_DIR"

# 1. PocketBase binary
if [ ! -x "$PB_DIR/pocketbase" ]; then
  curl -sL -o "$PB_DIR/pb.zip" "https://github.com/pocketbase/pocketbase/releases/download/v0.29.3/pocketbase_0.29.3_linux_amd64.zip"
  (cd "$PB_DIR" && unzip -o pb.zip > /dev/null)
fi

# 2. hooks adjacent to pb_data (loaded at startup)
mkdir -p "$PB_DIR/pb_data"
rm -rf "$PB_DIR/pb_data/pb_hooks"
cp -r "$REPO/database/pocketbase/pb_hooks" "$PB_DIR/pb_data/pb_hooks"

# 3. supervised serve (hooksWatch off — hooks are loaded once at start)
cat > "$RUN_DIR/pb-supervisor.sh" <<'SUPER'
#!/bin/bash
while true; do
  cd /tmp/pbtest
  ./pocketbase serve --http=127.0.0.1:8099 --dir=/tmp/pbtest/pb_data --hooksWatch=false >> /tmp/pbtest/pb.log 2>&1
  echo "$(date) PB exited, restarting" >> /tmp/pbtest/pb.log
  sleep 1
done
SUPER
chmod +x "$RUN_DIR/pb-supervisor.sh"
pkill -f "pocketbase serve" 2>/dev/null || true
sleep 1
setsid nohup "$RUN_DIR/pb-supervisor.sh" > /dev/null 2>&1 < /dev/null &
sleep 3

# 4. superuser
"$PB_DIR/pocketbase" superuser upsert admin@numo.local preview1234 --dir="$PB_DIR/pb_data" | tail -1

# 5. schema import
cd "$REPO/database/pocketbase"
PB_URL=http://127.0.0.1:8099 PB_SUPERUSER_EMAIL=admin@numo.local PB_SUPERUSER_PASSWORD=preview1234 node scripts/import-schema.mjs | tail -1

# 6. demo seed (pilot org + restaurants + orders + preview data)
cd "$REPO"
PB_URL=http://127.0.0.1:8099 PILOT_ADMIN_EMAIL=admin@numo.local PILOT_ADMIN_PASSWORD=preview1234 \
  PILOT_OWNER_EMAIL=owner@numo.demo PILOT_OWNER_PASSWORD=preview1234 ALLOW_PILOT_BOOTSTRAP=1 \
  node scripts/bootstrap-pilot.mjs | tail -1
PB_URL=http://127.0.0.1:8099 PB_ADMIN_EMAIL=admin@numo.local PB_ADMIN_PASSWORD=preview1234 \
  node scripts/seed-preview.mjs | tail -1

# 7. market_config trial_days=30 (iteration-14)
"$PB_DIR/pocketbase" >/dev/null 2>&1
TOKEN=$(curl -s -X POST http://127.0.0.1:8099/api/collections/_superusers/auth-with-password -H "Content-Type: application/json" -d '{"identity":"admin@numo.local","password":"preview1234"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).token))")
node -e "
const fs=require('fs');
const cfg=fs.readFileSync('$REPO/packages/fees/src/market-config.ts','utf8');
" 2>/dev/null
node --input-type=module -e "
import { ZA_MARKET_CONFIG } from '$REPO/packages/fees/src/market-config.ts';
const token='$TOKEN';
const d=await (await fetch('http://127.0.0.1:8099/api/collections/market_config/records',{headers:{Authorization:token}})).json();
const row=d.items[0];
const res=await fetch('http://127.0.0.1:8099/api/collections/market_config/records/'+row.id,{method:'PATCH',headers:{'Content-Type':'application/json',Authorization:token},body:JSON.stringify({config:ZA_MARKET_CONFIG, version:ZA_MARKET_CONFIG.version})});
console.log('market_config refreshed:', res.status);
"

# 8. port-forward 8090 -> 8099 (client bundles bake :8090)
cat > "$RUN_DIR/pb-forward.mjs" <<'FWD'
import { createServer, request } from "node:http";
createServer((req, res) => {
  const prox = request({ host: "127.0.0.1", port: 8099, path: req.url, method: req.method, headers: { ...req.headers, host: "127.0.0.1:8099" } }, (pr) => {
    res.writeHead(pr.statusCode, pr.headers);
    pr.pipe(res);
  });
  prox.on("error", () => { res.writeHead(502); res.end("upstream down"); });
  req.pipe(prox);
}).listen(8090, "127.0.0.1", () => console.log("forward 8090 -> 8099 ready"));
FWD
pkill -f pb-forward 2>/dev/null || true
sleep 1
setsid nohup node "$RUN_DIR/pb-forward.mjs" > "$RUN_DIR/pb-forward.log" 2>&1 < /dev/null &
sleep 1

echo "dev env ready: PB :8099 (supervised) | forward :8090 | superuser admin@numo.local / preview1234"
