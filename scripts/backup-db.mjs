/**
 * PocketBase pb_data backup: tar + metadata manifest.
 * Stops nothing — PB is SQLite (WAL); for a guaranteed-consistent snapshot,
 * use the PB admin UI backup or stop the container first (documented in the
 * runbook). Env: PB_DATA_DIR (default ./pb_data), BACKUP_DIR (default ./backups).
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dataDir = process.env.PB_DATA_DIR ?? "pb_data";
const backupDir = process.env.BACKUP_DIR ?? "backups";
mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const file = join(backupDir, `pb_data-${stamp}.tar.gz`);
execSync(`tar -czf "${file}" -C "${dataDir}" .`, { stdio: "inherit" });
writeFileSync(`${file}.meta.json`, JSON.stringify({ createdAt: new Date().toISOString(), dataDir }, null, 2));
console.log(`backup written: ${file}`);
