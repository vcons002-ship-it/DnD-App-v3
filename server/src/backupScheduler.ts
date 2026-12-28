// Automatic periodic backups of every session — and the cross-session
// creature/character/item libraries — to disk, so a lost/corrupt game.db isn't
// a lost campaign even if the DM never clicks "export".
//
// Persist the last attempt, successful check and actual snapshot separately.
// A check with unchanged data advances the schedule without rotating history.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { getMeta, setMeta } from './db.js';
import { listSessions } from './sessions.js';
import { exportLibrary, exportSession, type LibraryBundle, type SessionBundle } from './backup.js';

const DAY = 24 * 60 * 60 * 1000;
const interval = Number(process.env.BACKUP_INTERVAL_DAYS);
const INTERVAL = (Number.isFinite(interval) && interval > 0 ? interval : 3.5) * DAY;
const RETRY_DELAY = Math.min(DAY, INTERVAL);
const keep = Number(process.env.BACKUP_KEEP);
const KEEP = Number.isSafeInteger(keep) && keep > 0 ? keep : 8;
const RESERVE_BYTES = 512 * 1024 * 1024;
const CHECK_EVERY = 3 * 60 * 60 * 1000; // re-check cadence (restart-safe, not the interval)
const META_KEY = 'last_auto_backup_at';
const CHECKED_KEY = 'last_auto_backup_checked_at';
const ATTEMPT_KEY = 'last_auto_backup_attempt_at';
const DAMAGED_MARKER = 'verification-failed.txt';

const backupsDir = (): string => path.join(config.dataDir, 'backups');
const timestamp = (now: number): string => new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-');
const digest = (bytes: string | Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');

/** Leave working space for SQLite and the OS, even if a single session is huge. */
function requireSpace(bytes: number): void {
  const { bavail, bsize } = fs.statfsSync(backupsDir());
  if (bavail * bsize < bytes + RESERVE_BYTES) {
    throw Object.assign(new Error('Too little free space for backup (512 MiB reserve)'), { code: 'ENOSPC' });
  }
}

/** Use the saved values for export time and transient fields that import resets.
 *  All other fields, including game timestamps and durable ownership, must match. */
function comparableBundle(bundle: SessionBundle | LibraryBundle, saved: Buffer) {
  // v1 puts the session and characters before the large base64 assets. Parse
  // only that prefix. The final digest still covers every byte of the bundle.
  const assets = saved.indexOf(',"assets":{');
  const prior = JSON.parse(assets < 0 ? saved.toString('utf8') : saved.toString('utf8', 0, assets) + '}');
  if (!('session' in bundle)) return { ...bundle, exportedAt: prior.exportedAt };
  return {
    ...bundle,
    exportedAt: prior.exportedAt,
    session: { ...bundle.session, last_played_at: prior.session.last_played_at },
    characters: bundle.characters?.map((row, i) => ({
      ...row, claimed_by: prior.characters?.[i]?.claimed_by,
    })),
  };
}

/** Compare against the last actual restore point, including its on-disk bytes.
 *  Older v1 manifests work immediately. Missing or damaged files require a
 *  fresh snapshot even if all the live campaign data is unchanged. */
function checkLastBackup(
  sessions: ReturnType<typeof listSessions>, library: ReturnType<typeof exportLibrary> | null,
): { unchanged: boolean; damage?: { dir: string; file: string } } {
  const changed = { unchanged: false };
  const last = Number(getMeta(META_KEY));
  if (!last) return changed;
  try {
    const dir = path.join(backupsDir(), timestamp(last));
    if (fs.existsSync(path.join(dir, DAMAGED_MARKER))) return changed;
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    if (manifest.version !== 1 || manifest.createdAt !== last || manifest.complete !== true ||
        manifest.expectedSessions !== sessions.length || manifest.library !== !!library ||
        !Array.isArray(manifest.files) || manifest.files.length !== sessions.length + Number(!!library) ||
        !Array.isArray(manifest.warnings) || manifest.warnings.length) return changed;
    const hashes = new Map(manifest.files.map(({ file, sha256 }: { file: string; sha256: string }) => [file, sha256]));
    let damage: { dir: string; file: string } | undefined;
    const matches = (file: string, bundle: SessionBundle | LibraryBundle | null) => {
      const expected = hashes.get(file);
      if (!expected || !bundle || bundle.assetWarnings?.length) return false;
      let bytes: Buffer;
      try {
        bytes = fs.readFileSync(path.join(dir, file));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') damage = { dir, file };
        return false;
      }
      if (digest(bytes) !== expected) {
        damage = { dir, file };
        return false;
      }
      return digest(JSON.stringify(comparableBundle(bundle, bytes))) === expected;
    };
    // Compare one bundle at a time to bound memory even for many large campaigns.
    const unchanged = (!library || matches('library.json', library)) &&
      sessions.every(s => matches(`session-${s.code}.json`, exportSession(s.code)));
    return { unchanged, damage };
  } catch {
    // Let the normal write path handle export errors and report any warnings.
    return changed;
  }
}

/** Write a fresh snapshot only when needed. Returns the number of sessions written. */
export function runBackupNow(now = Date.now()): number {
  // Record this before export so even a thrown exception backs off across restarts.
  setMeta(ATTEMPT_KEY, String(now));
  fs.mkdirSync(backupsDir(), { recursive: true });
  requireSpace(0);
  const sessions = listSessions();
  const library = exportLibrary();
  const hasLibrary = library.creatures.length + library.characters.length + library.items.length > 0;
  if (!sessions.length && !hasLibrary) {
    // An empty install should still pick up its first campaign on the next check.
    setMeta(ATTEMPT_KEY, '0');
    return 0;
  }
  const { unchanged, damage } = checkLastBackup(sessions, hasLibrary ? library : null);
  if (unchanged) {
    setMeta(CHECKED_KEY, String(now));
    console.log('  [backup] unchanged; previous snapshot verified, history retained');
    return 0;
  }

  const stamp = timestamp(now);
  const dir = path.join(backupsDir(), stamp);
  // Exclusive creation prevents overwriting a snapshot from the same second.
  fs.mkdirSync(dir);
  let result;
  try {
    result = writeSnapshot(dir, now, sessions, library, hasLibrary);
  } catch (err) {
    // No published manifest. Only discard this attempt's scratch files.
    fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
  const { written, complete, warnings } = result;
  if (complete) {
    setMeta(META_KEY, String(now));
    setMeta(CHECKED_KEY, String(now));
  }
  pruneOldBackups(complete, damage);
  console.log(`  [backup] ${complete ? 'verified' : 'INCOMPLETE'}: ${written} session backup(s)${hasLibrary ? ' + library' : ''} → data/backups/${stamp}`);
  if (!complete) console.warn('  [backup] See manifest.json for details:', warnings[0]);
  return written;
}

function writeSnapshot(
  dir: string, now: number, sessions: ReturnType<typeof listSessions>,
  library: ReturnType<typeof exportLibrary>, hasLibrary: boolean,
) {
  let written = 0;
  const files: { file: string; sha256: string }[] = [];
  const warnings: string[] = [];
  // Verify written bytes before making each file final.
  const writeVerified = (file: string, serialized: string) => {
    const filePath = path.join(dir, file);
    requireSpace(Buffer.byteLength(serialized));
    fs.writeFileSync(`${filePath}.partial`, serialized);
    const sha256 = digest(serialized);
    if (digest(fs.readFileSync(`${filePath}.partial`)) !== sha256) throw new Error('Backup verification failed');
    fs.renameSync(`${filePath}.partial`, filePath);
    files.push({ file, sha256 });
  };
  for (const s of sessions) {
    try {
      const bundle = exportSession(s.code);
      if (!bundle) { warnings.push(`Missing session: ${s.code}`); continue; }
      writeVerified(`session-${s.code}.json`, JSON.stringify(bundle));
      warnings.push(...(bundle.assetWarnings ?? []).map(w => `${s.code}: ${w}`));
      written++;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw err;
      warnings.push(`Export failed: ${s.code}`);
      console.warn(`  [backup] could not export ${s.code}:`, (err as Error).message);
    }
  }
  // The app-wide libraries (saved creatures, characters, items) live outside any
  // session, so they get their own file in the same folder.
  let libraryWritten = !hasLibrary;
  if (hasLibrary) {
    try {
      writeVerified('library.json', JSON.stringify(library));
      warnings.push(...(library.assetWarnings ?? []).map(w => `library: ${w}`));
      libraryWritten = true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw err;
      warnings.push('Export failed: library');
      console.warn('  [backup] could not export the library:', (err as Error).message);
    }
  }
  const complete = written === sessions.length && libraryWritten && warnings.length === 0;
  const manifest = {
    version: 1, complete, createdAt: now, expectedSessions: sessions.length, library: hasLibrary, files, warnings,
    // Only new failed attempts opt into rotation. Historical incomplete folders
    // may be the sole surviving copy of a campaign and need a separate review.
    ...(!complete && { rotateIncomplete: true }),
  };
  fs.writeFileSync(path.join(dir, 'manifest.json.partial'), JSON.stringify(manifest, null, 2));
  fs.renameSync(path.join(dir, 'manifest.json.partial'), path.join(dir, 'manifest.json'));
  return { written, complete, warnings };
}

/** Independent pools: KEEP verified snapshots, one recent failed attempt.
 *  A failed run never prunes a verified snapshot. */
function pruneOldBackups(complete: boolean, damage?: { dir: string; file: string }): void {
  const limit = complete ? KEEP : 1;
  try {
    // Keep recoverable files intact and exclude known damage on future runs.
    // If marking fails, skip pruning without blocking the replacement backup.
    if (damage) {
      const marker = path.join(damage.dir, DAMAGED_MARKER);
      fs.writeFileSync(marker, `Missing file or checksum mismatch: ${damage.file}\n`, { flag: 'wx' });
      console.warn('  [backup] snapshot excluded from retention:', marker);
    }
    const dirs = fs
      .readdirSync(backupsDir(), { withFileTypes: true })
      .filter((d) => {
        if (!d.isDirectory() || !/^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/.test(d.name)) return false;
        try {
          const dir = path.join(backupsDir(), d.name);
          if (fs.existsSync(path.join(dir, DAMAGED_MARKER))) return false;
          const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
          return m.version === 1 && timestamp(m.createdAt) === d.name && m.complete === complete &&
            (complete || m.rotateIncomplete === true);
        }
        catch { return false; }
      })
      .map((d) => d.name)
      .sort(); // ISO-ish timestamp names sort chronologically
    for (const old of dirs.slice(0, Math.max(0, dirs.length - limit))) {
      fs.rmSync(path.join(backupsDir(), old), { recursive: true, force: true });
    }
  } catch (err) {
    console.warn('  [backup] retention failed:', (err as Error).message);
  }
}

/** Start the periodic check. Safe to call once at boot. */
export function startBackupScheduler(): void {
  const check = () => {
    try {
      const now = Date.now();
      const last = Math.max(Number(getMeta(META_KEY)) || 0, Number(getMeta(CHECKED_KEY)) || 0);
      const attempt = Number(getMeta(ATTEMPT_KEY)) || 0;
      if (now - last >= INTERVAL && now - attempt >= RETRY_DELAY) runBackupNow(now);
    } catch (err) {
      console.warn('  [backup] scheduler check failed:', (err as Error).message);
    }
  };
  // First check shortly after boot (never blocks startup), then on a cadence.
  // unref() so these timers never keep the process alive on their own.
  setTimeout(() => {
    // Align checks to the first attempt. Starting the interval eight seconds
    // earlier would miss an exact retry/backup deadline by eight seconds.
    setInterval(check, CHECK_EVERY).unref?.();
    check();
  }, 8000).unref?.();
}
