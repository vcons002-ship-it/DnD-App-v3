import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CORE_CLASSES_2024 } from '../../shared/characterProgression.js';
import { CLASS_OPTIONS } from '../../shared/multiclass.js';
import { db } from './db.js';
import { config } from './config.js';
import { createApiRouter } from './routes.js';
import type { IOServer } from './connections.js';
import { createSession, createMap, addMeasurement, addAnnotation, deleteMap, getCharacter, listMeasurements, listAnnotations, createToken, createCharacter, setActiveMap, createMonsterTemplate, instantiateMonster, setSheetAbility } from './sessions.js';
import { exportSession, importSession } from './backup.js';
import { deferCast, heldCasts, pruneExpiredHeldCasts, finishHeldCast } from './counterspell.js';

describe('high severity bug regression checks', () => {
  it('breaks shared characterProgression/multiclass circular TDZ cleanly', () => {
    expect(CORE_CLASSES_2024).toContain('wizard');
    expect(CLASS_OPTIONS.length).toBe(CORE_CLASSES_2024.length);
  });

  it('deleteMap cleans up measurements and annotations for the deleted map', () => {
    const session = createSession('Map cleanup');
    const keepMap = createMap(session.id, { name: 'Keep' });
    const dropMap = createMap(session.id, { name: 'Drop' });
    addMeasurement(session.id, { mapId: dropMap.id, kind: 'circle', origin: { x: 10, y: 10 }, target: { x: 40, y: 10 }, createdBy: 'DM' });
    addAnnotation(session.id, { mapId: dropMap.id, kind: 'text', points: [], x: 20, y: 20, text: 'Note', color: '#fff', createdBy: 'DM' });
    addMeasurement(session.id, { mapId: keepMap.id, kind: 'circle', origin: { x: 10, y: 10 }, target: { x: 40, y: 10 }, createdBy: 'DM' });
    expect(listMeasurements(dropMap.id)).toHaveLength(1);
    expect(listAnnotations(dropMap.id)).toHaveLength(1);
    deleteMap(dropMap.id);
    expect(listMeasurements(dropMap.id)).toHaveLength(0);
    expect(listAnnotations(dropMap.id)).toHaveLength(0);
    expect(listMeasurements(keepMap.id)).toHaveLength(1);
  });

  it('backup import ignores orphaned measurement/annotation map references, neutralizes svg/html uploads, and cleans uploads on failure', () => {
    const session = createSession('Backup harden');
    createMap(session.id, { name: 'Room' });
    const bundle = exportSession(session.code)!;
    bundle.measurements.push({ id: 'orphan-m', session_id: session.id, map_id: 'deleted-map-id', kind: 'line', origin_x: 0, origin_y: 0, target_x: 10, target_y: 0, created_by: 'DM', created_at: Date.now() });
    bundle.annotations.push({ id: 'orphan-a', session_id: session.id, map_id: 'deleted-map-id', kind: 'text', points: '[]', x: 0, y: 0, text: 'orphan', color: '#fff', created_by: 'DM', created_at: Date.now() });
    bundle.assets['evil.svg'] = Buffer.from('<svg onload="alert(1)"/>').toString('base64');
    bundle.assets['page.html'] = Buffer.from('<script>alert(1)</script>').toString('base64');
    bundle.maps[0].image_path = '/uploads/evil.svg';

    const imported = importSession(bundle);
    const restoredSession = db.prepare('SELECT id FROM sessions WHERE code = ?').get(imported.code) as { id: string };
    const restoredMap = db.prepare('SELECT image_path FROM maps WHERE session_id = ?').get(restoredSession.id) as { image_path: string };
    expect(restoredMap.image_path).toMatch(/^\/uploads\/.+\.png$/);
    expect(restoredMap.image_path).not.toMatch(/\.(svg|html)$/i);
    expect(fs.readdirSync(config.uploadsDir).some((f) => /\.(svg|html)$/i.test(f))).toBe(false);

    const beforeFiles = new Set(fs.readdirSync(config.uploadsDir));
    const broken = exportSession(session.code)!;
    broken.assets['temp.png'] = Buffer.from([1, 2, 3, 4]).toString('base64');
    broken.maps = null as unknown as typeof broken.maps;
    expect(() => importSession(broken)).toThrow();
    const afterFiles = fs.readdirSync(config.uploadsDir).filter((f) => !beforeFiles.has(f));
    expect(afterFiles).toEqual([]);
  });

  it('prunes expired pending Counterspell holds so casters cannot remain permanently locked', () => {
    const session = createSession('Counterspell expiry');
    const map = createMap(session.id, { name: 'Arena' });
    setActiveMap(session.id, map.id);
    const pc = createCharacter(session.id, { name: 'Mage', className: 'Wizard', level: 5 });
    createToken({ mapId: map.id, kind: 'pc', refId: pc.id, x: 100, y: 100 });
    const ab = { id: 'firebolt', name: 'Fire Bolt', type: 'spell' as const, level: 0, meta: 'V, S', description: 'Hurl fire.' };
    setSheetAbility('pc', pc.id, ab);
    const enemy = instantiateMonster(createMonsterTemplate(session.id, { name: 'Enemy Mage', maxHp: 30 }).id)!;
    setSheetAbility('monster', enemy.id, { id: 'cs', name: 'Counterspell', type: 'spell', level: 3, description: 'Interrupt spell.' });
    createToken({ mapId: map.id, kind: 'monster', refId: enemy.id, x: 200, y: 100 });

    const held = deferCast(
      session.id,
      { kind: 'pc', refId: pc.id, abilityId: ab.id },
      getCharacter(pc.id)!.sheetAbilities[0],
      { sessionId: session.id, role: 'player', playerId: 'p1', viewMapId: null },
      'sock-1',
      'Mage',
    );
    expect(held).toBeDefined();
    expect(heldCasts(session.id)).toHaveLength(1);
    pruneExpiredHeldCasts(session.id, held!.expiresAt + 1001);
    expect(heldCasts(session.id)).toHaveLength(0);
    if (held) finishHeldCast(held);
  });

  describe('DM REST route gates', () => {
    let server: Server;
    let base: string;
    beforeAll(async () => {
      const app = express();
      app.use(express.json());
      app.use('/api', createApiRouter({} as IOServer));
      server = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => server.once('listening', resolve));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

    it('requires DM secret on sensitive read routes', async () => {
      const s = createSession('Route gate');
      const unauth = await Promise.all([
        fetch(`${base}/api/sessions/${s.code}/maps`),
        fetch(`${base}/api/rulebook/content`),
        fetch(`${base}/api/creatures?q=goblin`),
        fetch(`${base}/api/library/creatures`),
      ]);
      for (const res of unauth) expect(res.status).toBe(403);

      const headers = { 'x-dm-passphrase': config.dmPassphrase };
      const authed = await Promise.all([
        fetch(`${base}/api/sessions/${s.code}/maps`, { headers }),
        fetch(`${base}/api/creatures?q=goblin`, { headers }),
        fetch(`${base}/api/library/creatures`, { headers }),
      ]);
      for (const res of authed) expect(res.status).toBe(200);
    });
  });
});
