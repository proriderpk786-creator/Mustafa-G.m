import fs from 'node:fs';
import path from 'node:path';
import { db, DB_PATH } from './db.ts';

const BACKUP_DIR = path.resolve(path.dirname(DB_PATH), 'backups');
const BACKUP_FILENAME_RE = /^prorider-backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.db$/;
const MAX_BACKUPS_TO_KEEP = 7;
const AUTO_BACKUP_MIN_AGE_MS = 12 * 60 * 60 * 1000; // 12 hours
const SCHEDULER_INTERVAL_MS = 6 * 60 * 60 * 1000; // check every 6 hours

export interface BackupMeta {
  name: string;
  sizeBytes: number;
  createdAt: string;
}

let backupInProgress = false;

function ensureBackupDir(): void {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
}

function buildBackupFileName(date = new Date()): string {
  const stamp = date.toISOString().replace(/[:.]/g, '-').slice(0, 19) + 'Z';
  return `prorider-backup-${stamp}.db`;
}

export function getSafeBackupFilePath(fileName: string): string | null {
  const clean = String(fileName || '').trim();
  if (!BACKUP_FILENAME_RE.test(clean)) {
    return null;
  }
  const resolved = path.resolve(BACKUP_DIR, clean);
  if (!resolved.startsWith(BACKUP_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function listDatabaseBackups(): BackupMeta[] {
  ensureBackupDir();
  const entries = fs.readdirSync(BACKUP_DIR, { withFileTypes: true });
  const results: BackupMeta[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !BACKUP_FILENAME_RE.test(entry.name)) continue;
    const fullPath = getSafeBackupFilePath(entry.name);
    if (!fullPath) continue;
    try {
      const stat = fs.statSync(fullPath);
      results.push({
        name: entry.name,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      });
    } catch {
      // ignore vanished file
    }
  }
  results.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return results;
}

function pruneOldBackups(): void {
  const all = listDatabaseBackups();
  if (all.length <= MAX_BACKUPS_TO_KEEP) return;
  for (const old of all.slice(MAX_BACKUPS_TO_KEEP)) {
    const target = getSafeBackupFilePath(old.name);
    if (!target) continue;
    try {
      fs.unlinkSync(target);
    } catch {
      // ignore cleanup error
    }
  }
}

export async function createDatabaseBackup(): Promise<BackupMeta> {
  if (backupInProgress) {
    const latest = listDatabaseBackups()[0];
    if (latest) return latest;
    throw new Error('A backup is already running');
  }
  backupInProgress = true;
  try {
    ensureBackupDir();
    const fileName = buildBackupFileName();
    const destPath = getSafeBackupFilePath(fileName);
    if (!destPath) {
      throw new Error('Invalid backup target path');
    }
    // Online WAL-safe hot backup: zero downtime for live riders & drivers
    await db.backup(destPath);
    const stat = fs.statSync(destPath);
    pruneOldBackups();
    return {
      name: fileName,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
    };
  } finally {
    backupInProgress = false;
  }
}

export function startAutomatedBackupScheduler(): void {
  const runIfDue = () => {
    try {
      const existing = listDatabaseBackups();
      const newestMs = existing[0] ? Date.parse(existing[0].createdAt) : 0;
      if (!newestMs || Date.now() - newestMs >= AUTO_BACKUP_MIN_AGE_MS) {
        void createDatabaseBackup()
          .then((meta) => {
            console.log(`[PRO RIDER AI] Automated backup saved: ${meta.name} (${meta.sizeBytes} bytes)`);
          })
          .catch((err) => {
            console.error('[PRO RIDER AI] Automated backup failed:', err?.message || err);
          });
      }
    } catch (err: any) {
      console.error('[PRO RIDER AI] Backup check error:', err?.message || err);
    }
  };

  const startupTimer = setTimeout(runIfDue, 15_000);
  if (typeof startupTimer.unref === 'function') startupTimer.unref();

  const intervalTimer = setInterval(runIfDue, SCHEDULER_INTERVAL_MS);
  if (typeof intervalTimer.unref === 'function') intervalTimer.unref();
}
