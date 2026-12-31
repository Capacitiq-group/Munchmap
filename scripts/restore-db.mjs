/**
 * PocketBase pb_data restore. STOPS the caller's responsibility: stop PB
 * before restoring (see PILOT_RUNBOOK §Incidents). Env: BACKUP_FILE (required),
 * PB_DATA_DIR (default ./pb_data).
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";

const file = process.env.BACKUP_FILE ?? "";
const dataDir = process.env.PB_DATA_DIR ?? "pb_data";
if (!file || !existsSync(file)) {
  console.error(`FAIL: BACKUP_FILE "${file}" does not exist.`);
  process.exit(2);
}
if (process.env.PB_DATA_DIR === undefined && dataDir === "pb_data") {
  console.error("NOTE: restoring into ./pb_data. Stop PocketBase first (docker compose stop pocketbase).");
}
execSync(`rm -rf "${dataDir}" && mkdir -p "${dataDir}" && tar -xzf "${file}" -C "${dataDir}"`, { stdio: "inherit" });
console.log(`restore complete: ${file} -> ${dataDir}. Start PocketBase, then run scripts/smoke-pilot.mjs.`);
