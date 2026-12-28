import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { getMeta, setMeta } from './db.js';

const mocks = vi.hoisted(() => {
  // Exercise the defaults regardless of the host's .env or shell settings.
  vi.stubEnv('BACKUP_INTERVAL_DAYS', '');
  vi.stubEnv('BACKUP_KEEP', '');
  return { sessions: vi.fn(), export: vi.fn(), library: vi.fn() };
});
afterAll(() => { vi.unstubAllEnvs(); });
vi.mock('./sessions.js', () => ({ listSessions: mocks.sessions }));
vi.mock('./backup.js', () => ({ exportSession: mocks.export, exportLibrary: mocks.library }));
const emptyLibrary = { version: 1, kind: 'library', exportedAt: 1_800_000_000_000, creatures: [], characters: [], items: [], assets: {} };
import { runBackupNow, startBackupScheduler } from './backupScheduler.js';

const testRoot = config.dataDir;
beforeEach(() => {
  setMeta('last_auto_backup_checked_at', '0');
  mocks.library.mockReset();
  mocks.library.mockReturnValue(emptyLibrary);
  config.dataDir = fs.mkdtempSync(path.join(testRoot, 'rotation-'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  const dir = config.dataDir;
  config.dataDir = testRoot;
  if (path.dirname(dir) !== testRoot || !path.basename(dir).startsWith('rotation-'))
    throw new Error('Unsafe cleanup');
  fs.rmSync(dir, { recursive: true, force: true });
});
function dirAt(now: number) {
  return path.join(
    config.dataDir,
    'backups',
    new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-'),
  );
}
function manifestAt(now: number) {
  const dir = dirAt(now);
  return {
    dir,
    manifest: JSON.parse(
      fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'),
    ),
  };
}
describe('verified backup completion', () => {
  it('preserves all eight restore points through an idle month, then rotates once after play resumes', () => {
    vi.useFakeTimers();
    const interval = 84 * 3_600_000;
    const now = 1_800_000_000_000;
    let round = 0;
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockImplementation(() => ({
      version: 1, exportedAt: Date.now(), session: { code: 'SAFE', combat_round: round }, assets: {},
    }));
    mocks.library.mockImplementation(() => ({
      ...emptyLibrary, exportedAt: Date.now(), items: [{ name: 'Rope' }],
    }));
    const original: string[] = [];
    for (let i = 0; i < 8; i++) {
      const time = now - (7 - i) * interval;
      vi.setSystemTime(time);
      round++;
      runBackupNow(time);
      original.push(path.basename(dirAt(time)));
    }
    const folders = () => fs.readdirSync(path.dirname(dirAt(now))).sort();
    expect(folders()).toEqual(original);
    const write = vi.spyOn(fs, 'writeFileSync');
    startBackupScheduler();
    // Nine more scheduled checks span 31.5 days. Only the export timestamps change.
    vi.advanceTimersByTime(8000 + 9 * interval);
    expect(folders()).toEqual(original);
    expect(write).not.toHaveBeenCalled();
    expect(getMeta('last_auto_backup_at')).toBe(String(now));
    const lastCheck = Date.now();
    expect(getMeta('last_auto_backup_checked_at')).toBe(String(lastCheck));

    // A restart should respect the last unchanged check, even with a month-old backup.
    vi.clearAllTimers();
    vi.setSystemTime(lastCheck);
    startBackupScheduler();
    round++;
    vi.advanceTimersByTime(8000 + interval - 1);
    expect(folders()).toEqual(original);
    vi.advanceTimersByTime(1);
    const { dir, manifest } = manifestAt(Date.now());
    expect(manifest.complete).toBe(true);
    expect(folders()).toEqual([...original.slice(1), path.basename(dir)]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'session-SAFE.json'), 'utf8')).session.combat_round).toBe(9);
  });

  it('ignores join and claim changes but preserves durable character edits', () => {
    const now = 1_800_000_000_000;
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    let joined = false;
    let hp = 22;
    mocks.export.mockImplementation(() => ({
      version: 1, exportedAt: Date.now(),
      session: { code: 'SAFE', last_played_at: joined ? now + 1000 : now },
      characters: [{ id: 'hero', claimed_by: joined ? 'socket' : null, cur_hp: hp }],
      assets: {},
    }));
    expect(runBackupNow(now)).toBe(1);
    joined = true;
    expect(runBackupNow(now + 1000)).toBe(0);
    expect(fs.existsSync(dirAt(now + 1000))).toBe(false);
    hp--;
    expect(runBackupNow(now + 2000)).toBe(1);
    const file = path.join(dirAt(now + 2000), 'session-SAFE.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).characters[0]).toMatchObject({
      claimed_by: 'socket', cur_hp: 21,
    });
  });

  it('backs up changes to library entries and image bytes even when session rows are unchanged', () => {
    const now = 1_800_000_000_000;
    let icon = 'YQ==';
    let item = 'Rope';
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockImplementation(() => ({
      version: 1, exportedAt: Date.now(), session: { code: 'SAFE' }, assets: { 'icon.png': icon },
    }));
    mocks.library.mockImplementation(() => ({
      ...emptyLibrary, exportedAt: Date.now(), items: [{ name: item }],
    }));
    runBackupNow(now);
    expect(runBackupNow(now + 1000)).toBe(0);
    expect(fs.existsSync(dirAt(now + 1000))).toBe(false);
    item = 'Torch';
    runBackupNow(now + 2000);
    expect(manifestAt(now + 2000).manifest.complete).toBe(true);
    icon = 'Yg==';
    runBackupNow(now + 3000);
    expect(manifestAt(now + 3000).manifest.complete).toBe(true);
  });

  it.each(['missing', 'corrupt'])('replaces a %s session file without displacing a good restore point', (problem) => {
    const now = 1_800_000_000_000;
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    const data = { version: 1, exportedAt: now, session: { code: 'SAFE' }, assets: {} };
    for (let i = 7; i > 0; i--) {
      mocks.export.mockReturnValue({ ...data, session: { code: 'SAFE', combat_round: i } });
      runBackupNow(now - i * 1000);
    }
    mocks.export.mockReturnValue(data);
    runBackupNow(now);
    const file = path.join(dirAt(now), 'session-SAFE.json');
    if (problem === 'missing') fs.unlinkSync(file);
    else fs.writeFileSync(file, JSON.stringify({ ...data, exportedAt: now + 1 }));
    expect(runBackupNow(now + 1000)).toBe(1);
    expect(manifestAt(now + 1000).manifest.complete).toBe(true);
    expect(fs.existsSync(dirAt(now - 7000))).toBe(true);
    expect(fs.readFileSync(path.join(dirAt(now), 'verification-failed.txt'), 'utf8')).toContain('session-SAFE.json');
    // The damaged folder must also stay out of the count on subsequent rotations.
    mocks.export.mockReturnValue({ ...data, session: { code: 'SAFE', combat_round: 8 } });
    runBackupNow(now + 2000);
    expect(fs.existsSync(dirAt(now - 7000))).toBe(false);
    expect(fs.existsSync(dirAt(now - 6000))).toBe(true);
    expect(fs.existsSync(dirAt(now))).toBe(true);
  });

  it('backs off after an incomplete attempt even across restarts, then resumes the normal interval', () => {
    vi.useFakeTimers();
    const hour = 3_600_000;
    const now = 1_800_000_000_000;
    vi.setSystemTime(now - 8000);
    setMeta('last_auto_backup_at', '123');
    setMeta('last_auto_backup_attempt_at', '0');
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockReset().mockReturnValueOnce({ assetWarnings: ['Unreadable upload: missing.png'] })
      .mockReturnValue({ version: 1, assets: {} });
    startBackupScheduler();
    vi.advanceTimersByTime(8000);
    expect(manifestAt(now).manifest.complete).toBe(false);
    expect(getMeta('last_auto_backup_attempt_at')).toBe(String(now));
    vi.clearAllTimers();
    vi.setSystemTime(now);
    startBackupScheduler();
    vi.advanceTimersByTime(8000 + 24 * hour - 1);
    expect(mocks.export).toHaveBeenCalledTimes(1);
    expect(getMeta('last_auto_backup_at')).toBe('123');
    vi.advanceTimersByTime(1);
    const next = now + 8000 + 24 * hour;
    expect(manifestAt(next).manifest.complete).toBe(true);
    expect(getMeta('last_auto_backup_at')).toBe(String(next));
    vi.advanceTimersByTime(84 * hour - 1);
    expect(mocks.export).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(mocks.export).toHaveBeenCalledTimes(3);
  });

  it('rotates only new failures separately from the eight verified snapshots', () => {
    const now = 1_800_000_000_000;
    const legacy = dirAt(now - 3000);
    const partial = dirAt(now - 2000);
    const historical = dirAt(now - 1000);
    for (const dir of [legacy, partial, historical]) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(partial, 'session-X.json.partial'), 'partial');
    fs.writeFileSync(path.join(historical, 'manifest.json'), JSON.stringify({
      version: 1, createdAt: now - 1000, complete: false, warnings: ['old warning'],
    }));
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    for (let i = 0; i < 8; i++) {
      mocks.export.mockReturnValue({ version: 1, session: { code: 'SAFE', combat_round: i }, assets: {} });
      runBackupNow(now + i * 1000);
    }
    mocks.export.mockReturnValue({ assetWarnings: ['Unreadable upload: missing.png'] });
    runBackupNow(now + 8000);
    runBackupNow(now + 9000);
    expect(fs.existsSync(dirAt(now + 8000))).toBe(false);
    expect(manifestAt(now + 9000).manifest.complete).toBe(false);
    expect(manifestAt(now).manifest.complete).toBe(true);
    expect(getMeta('last_auto_backup_at')).toBe(String(now + 7000));
    mocks.export.mockReturnValue({ version: 1, assets: {} });
    runBackupNow(now + 10000);
    expect(fs.existsSync(dirAt(now))).toBe(false);
    expect(manifestAt(now + 1000).manifest.complete).toBe(true);
    for (const dir of [legacy, partial, historical]) expect(fs.existsSync(dir)).toBe(true);
  });

  it('stops before a file would consume the disk reserve and retains prior snapshots', () => {
    const now = 1_800_000_000_000;
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockReturnValue({ version: 1, assets: {} });
    runBackupNow(now);
    mocks.export.mockReturnValue({ version: 1, assets: { 'map.png': 'YQ==' } });
    const stats = fs.statfsSync(testRoot);
    vi.spyOn(fs, 'statfsSync').mockReturnValue({ ...stats, bsize: 4096, bavail: 131072 });
    expect(() => runBackupNow(now + 1000)).toThrow(/free space/);
    expect(fs.existsSync(dirAt(now + 1000))).toBe(false);
    expect(manifestAt(now).manifest.complete).toBe(true);
    expect(getMeta('last_auto_backup_at')).toBe(String(now));
    expect(getMeta('last_auto_backup_attempt_at')).toBe(String(now + 1000));
  });

  it('cleans up a disk-full write and never overwrites an existing timestamp', () => {
    const now = 1_800_000_000_000;
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockReturnValue({ version: 1, assets: {} });
    runBackupNow(now);
    mocks.export.mockReturnValue({ version: 1, assets: { 'map.png': 'YQ==' } });
    expect(() => runBackupNow(now + 1)).toThrow(/EEXIST/);
    const write = fs.writeFileSync;
    vi.spyOn(fs, 'writeFileSync').mockImplementationOnce(file => {
      write(file, 'partial');
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    });
    expect(() => runBackupNow(now + 1000)).toThrow('disk full');
    expect(fs.existsSync(dirAt(now + 1000))).toBe(false);
    expect(manifestAt(now).manifest.complete).toBe(true);
    expect(getMeta('last_auto_backup_at')).toBe(String(now));
  });

  it('updates last success only after every session and file checksum is verified', () => {
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockReturnValue({
      version: 1,
      session: { code: 'SAFE' },
      assets: {},
    });
    const now = 1_800_000_000_000;
    expect(runBackupNow(now)).toBe(1);
    const { dir, manifest } = manifestAt(now);
    expect(manifest.complete).toBe(true);
    expect(getMeta('last_auto_backup_at')).toBe(String(now));
    const bytes = fs.readFileSync(path.join(dir, manifest.files[0].file));
    expect(crypto.createHash('sha256').update(bytes).digest('hex')).toBe(
      manifest.files[0].sha256,
    );
  });
  it('retains the last success marker and previous backups when any session fails', () => {
    setMeta('last_auto_backup_at', '123');
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }, { code: 'FAIL' }]);
    mocks.export.mockImplementation((code) => {
      if (code === 'FAIL') throw new Error('simulated export failure');
      return { version: 1, assets: {} };
    });
    const remove = vi.spyOn(fs, 'rmSync');
    const now = 1_800_000_010_000;
    expect(runBackupNow(now)).toBe(1);
    expect(manifestAt(now).manifest.complete).toBe(false);
    expect(getMeta('last_auto_backup_at')).toBe('123');
    expect(remove).not.toHaveBeenCalled();
  });
  it('does not declare missing or over-capacity images a complete backup', () => {
    setMeta('last_auto_backup_at', '456');
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockReturnValue({
      version: 1,
      assets: {},
      assetWarnings: ['Unreadable upload: missing.png'],
    });
    const now = 1_800_000_020_000;
    runBackupNow(now);
    const { manifest } = manifestAt(now);
    expect(manifest.complete).toBe(false);
    expect(manifest.warnings).toContain('SAFE: Unreadable upload: missing.png');
    expect(getMeta('last_auto_backup_at')).toBe('456');
  });

  it('writes a verified library.json alongside the sessions, even with no sessions', () => {
    mocks.sessions.mockReturnValue([]);
    mocks.library.mockReturnValue({ ...emptyLibrary, creatures: [{ id: 'c', name: 'Owlbear' }] });
    const now = 1_800_000_030_000;
    expect(runBackupNow(now)).toBe(0);
    const { dir, manifest } = manifestAt(now);
    expect(manifest.complete).toBe(true);
    expect(manifest.library).toBe(true);
    const entry = manifest.files.find((f: { file: string }) => f.file === 'library.json');
    const bytes = fs.readFileSync(path.join(dir, 'library.json'));
    expect(crypto.createHash('sha256').update(bytes).digest('hex')).toBe(entry.sha256);
    expect(JSON.parse(bytes.toString('utf8')).creatures[0].name).toBe('Owlbear');
  });
  it('does not declare a backup complete when the library export fails', () => {
    setMeta('last_auto_backup_at', '789');
    mocks.sessions.mockReturnValue([{ code: 'SAFE' }]);
    mocks.export.mockReturnValue({ version: 1, assets: {} });
    mocks.library.mockReturnValue({ ...emptyLibrary, items: [{ id: 'i', name: 'Rope' }] });
    const write = fs.writeFileSync;
    vi.spyOn(fs, 'writeFileSync').mockImplementation((file, ...rest) => {
      if (String(file).endsWith('library.json.partial')) throw new Error('disk full');
      return write(file, ...(rest as [never]));
    });
    const now = 1_800_000_040_000;
    expect(runBackupNow(now)).toBe(1);
    const { manifest } = manifestAt(now);
    expect(manifest.complete).toBe(false);
    expect(manifest.warnings).toContain('Export failed: library');
    expect(getMeta('last_auto_backup_at')).toBe('789');
  });
});
