import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { assessBattle, readBattleDraft, type BattleDraft } from '../../shared/battlePlanner.js';
import { groupFromCreature } from '../../shared/battleGroups.js';
import type { BattleAdvice } from '../../shared/battleAdvice.js';
import { aiAvailable, generateJson } from './ai/gateway.js';
import { battleAdviceOptions, rankBattleAdvice } from './battleAdvice.js';
import { createBattlePlanRouter } from './battlePlans.js';
import { getSrd } from './creatures/srd.js';
import { prepareBattlePlacement } from './battlePlacement.js';
import { createMap, createMonsterTemplate, createSession, createToken, deleteSession, deleteToken, getMonster, instantiateMonster, listCharacters, listTokens, updateMonster } from './sessions.js';

vi.mock('./ai/gateway.js', async importOriginal => ({
  ...await importOriginal<typeof import('./ai/gateway.js')>(), aiAvailable: vi.fn(() => false), generateJson: vi.fn(),
}));
afterEach(() => vi.resetAllMocks());

const draft: BattleDraft = { name: 'Bridge fight', target: 'Moderate', partyIds: [], allies: [], enemies: [], notes: 'Private draft notes' };
const party = [1, 2, 3, 4].map(index => ({ name: `Hero ${index}`, level: 1, curHp: 9, maxHp: 12, tempHp: 0, armorClass: 13 }));
const goblin = { name: 'Goblin', cr: .25, count: 1 };
const catalog = [getSrd('Goblin')!, getSrd('Wolf')!, getSrd('Ogre')!];

it('offers additions, removals and swaps that move toward the same computed budget', () => {
  const light = battleAdviceOptions({ ...draft, enemies: [goblin] }, party, catalog);
  expect(light.options[0].rating).toBe('Moderate');
  expect(light.options[0].changes[0]).toContain('Add');
  expect(light.options.every(option => option.xp === assessBattle({ ...draft, enemies: option.enemies }, party).enemyXp)).toBe(true);

  const heavy = battleAdviceOptions({ ...draft, enemies: [{ ...goblin, count: 8 }] }, party, catalog);
  expect(heavy.options[0]).toMatchObject({ xp: 300, changes: ['Remove 2 × Goblin'], enemies: [{ ...goblin, count: 6 }] });
  const boss = battleAdviceOptions({ ...draft, enemies: [{ name: 'Ogre', cr: 2, count: 1 }] }, party, catalog);
  expect(boss.options[0].changes).toEqual(['Remove 1 × Ogre', expect.stringContaining('Add')]);
  expect(boss.options[0].rating).toBe('Moderate');
  expect(battleAdviceOptions({ ...draft, enemies: [{ ...goblin, count: 5 }] }, party, catalog).options).toEqual([]);
});

it('accepts only known option numbers and cannot let model output change encounter math', async () => {
  vi.mocked(aiAvailable).mockReturnValue(true);
  const { options } = battleAdviceOptions({ ...draft, enemies: [goblin] }, party, catalog);
  vi.mocked(generateJson).mockImplementation(async (prompt, settings) => {
    expect(prompt).not.toContain('Private draft notes');
    expect(settings?.validateJson?.({ recommendations: [{ option: 99, explanation: 'Invented option' }] })).toBe(false);
    expect(settings?.validateJson?.({ recommendations: [{ option: 1, explanation: 'One' }, { option: 1, explanation: 'Again' }] })).toBe(false);
    const output = { recommendations: [{ option: 2, explanation: 'Keep enemy turns manageable.', xp: 9999, enemies: [] }] };
    expect(settings?.validateJson?.(output)).toBe(true);
    return JSON.stringify(output);
  });
  expect(await rankBattleAdvice(options, draft, party, null, new AbortController().signal)).toEqual([
    { ...options[1], explanation: 'Keep enemy turns manageable.' },
  ]);
});

it('can scale just one creature in a group and preserves the preview through save and placement', () => {
  const session = createSession('CR adjustment');
  try {
    const map = createMap(session.id, { name: 'Pass' });
    const template = createMonsterTemplate(session.id, { ...getSrd('Goblin')!, source: 'srd' });
    const goblins = Array.from({ length: 9 }, (_, index) => {
      const monster = instantiateMonster(template.id)!;
      createToken({ mapId: map.id, kind: 'monster', refId: monster.id, x: index * 50, y: 50 });
      return monster;
    });
    const encounter = { ...draft, enemies: [{ ...groupFromCreature(template), count: goblins.length }] };
    const { options } = battleAdviceOptions(encounter, party, [template], 'cr');
    expect(options[0]).toMatchObject({ xp: 225, rating: 'Moderate', crChange: { count: 9, before: { cr: .25 }, after: { cr: .125 } } });
    expect(options.every(option => !!option.crChange && option.enemies.reduce((total, enemy) => total + enemy.count, 0) === 9)).toBe(true);

    const pair = { ...encounter, enemies: [{ ...encounter.enemies[0], count: 2 }] };
    const tougher = battleAdviceOptions(pair, party, [template], 'cr').options[0];
    expect(tougher).toMatchObject({ xp: 250, rating: 'Moderate', crChange: { count: 1, before: { cr: .25 }, after: { cr: 1 } },
      enemies: [{ cr: .25, count: 1 }, { cr: 1, count: 1 }] });
    const saved = readBattleDraft({ ...pair, enemies: tougher.enemies })!;
    expect(saved.enemies[1].scaledFrom).toMatchObject({ cr: .25, hp: template.maxHp, ac: template.armorClass });

    const prepared = prepareBattlePlacement(session.id, saved.enemies[1], 'enemies', map.id, 'exclude');
    if ('error' in prepared) throw Error(prepared.error);
    expect(prepared).toMatchObject({ created: true, remaining: 1, name: 'Goblin (CR 1)' });
    const actual = instantiateMonster(prepared.refId)!;
    expect(actual.modelType).toBe('goblin');
    expect(groupFromCreature(actual)).toMatchObject({ cr: 1, hp: tougher.crChange!.after.hp, ac: tougher.crChange!.after.ac,
      attack: tougher.crChange!.after.attack });
    const scaledThroughEditor = updateMonster(instantiateMonster(template.id)!.id, { level: 1 })!;
    expect(actual).toMatchObject({ maxHp: scaledThroughEditor.maxHp, armorClass: scaledThroughEditor.armorClass, weapons: scaledThroughEditor.weapons });
    createToken({ mapId: map.id, kind: 'monster', refId: actual.id, x: 150, y: 100 });
    expect(prepareBattlePlacement(session.id, saved.enemies[1], 'enemies', map.id, 'exclude'))
      .toMatchObject({ refId: prepared.refId, created: false, remaining: 0 });
    expect(listTokens(map.id)).toHaveLength(10);
    expect(goblins.every(goblin => getMonster(goblin.id)?.level === .25)).toBe(true);
  } finally { deleteSession(session.id); }
});

it('reads the real selected-map roster for a DM and leaves placed tokens untouched', async () => {
  vi.mocked(aiAvailable).mockReturnValue(false);
  const session = createSession('Battle advisor');
  const other = createSession('Another campaign');
  const map = createMap(session.id, { name: 'Bridge' });
  const later = createMap(session.id, { name: 'Later map' });
  const outside = createMap(other.id, { name: 'Private other map' });
  const [pc, absent] = listCharacters(session.id);
  createToken({ mapId: map.id, kind: 'pc', refId: pc.id, x: 50, y: 50 });
  const goblinTemplate = createMonsterTemplate(session.id, { ...getSrd('Goblin')!, source: 'srd' });
  const monster = instantiateMonster(goblinTemplate.id)!;
  createToken({ mapId: map.id, kind: 'monster', refId: monster.id, x: 150, y: 50, isHidden: true });
  const offMap = instantiateMonster(goblinTemplate.id)!;
  createToken({ mapId: later.id, kind: 'monster', refId: offMap.id, x: 150, y: 50 });
  const neutralTemplate = createMonsterTemplate(session.id, { ...getSrd('Goblin')!, name: 'Fence guard', disposition: 'neutral', source: 'srd' });
  const neutral = instantiateMonster(neutralTemplate.id)!;
  createToken({ mapId: map.id, kind: 'monster', refId: neutral.id, x: 190, y: 50 });
  const app = express();
  app.use(express.json());
  app.use('/sessions/:code/battle-plans', createBattlePlanRouter((req, res) => {
    if (req.get('x-dm-passphrase') === 'test') return true;
    res.sendStatus(403);
    return false;
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/sessions/${session.code}/battle-plans/suggest`;
  const post = (mapId: string, dm = true, neutralRole?: string) => fetch(url, { method: 'POST', headers: {
    'Content-Type': 'application/json', ...(dm ? { 'x-dm-passphrase': 'test' } : {}),
  }, body: JSON.stringify({ source: 'map', mapId, neutralRole, draft: { ...draft, partyIds: [pc.id, absent.id], enemies: [{ ...goblin, count: 9 }] } }) });
  try {
    expect((await post(map.id, false)).status).toBe(403);
    expect((await post(outside.id)).status).toBe(404);
    const response = await post(map.id);
    expect(response.status).toBe(200);
    const advice = await response.json() as BattleAdvice;
    expect(advice).toMatchObject({ source: 'map', mapName: 'Bridge', aiUsed: false, currentXp: 50, targetXp: 75,
      mapRoster: { partyIds: [pc.id], enemies: [goblin], allies: [] },
    });
    expect(advice.options[0]).toMatchObject({ xp: 75, rating: 'Moderate' });
    const hostile = await (await post(map.id, true, 'enemies')).json() as BattleAdvice;
    expect(hostile).toMatchObject({ currentXp: 100, targetXp: 75, mapRoster: { enemies: [goblin,
      expect.objectContaining({ name: 'Fence guard', cr: .25, count: 1 })] } });
    const allied = await (await post(map.id, true, 'allies')).json() as BattleAdvice;
    expect(allied).toMatchObject({ currentXp: 50, mapRoster: { enemies: [goblin], allies: [
      expect.objectContaining({ name: 'Fence guard', cr: .25, count: 1, allyLevel: 0 })] } });
    expect((await post(map.id, true, 'invalid')).status).toBe(400);
    expect(listTokens(map.id)).toHaveLength(3);
    expect(listTokens(later.id)).toHaveLength(1);
    expect(generateJson).not.toHaveBeenCalled();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    deleteSession(session.id);
    deleteSession(other.id);
  }
});

it('scales the confirmed map instances, preserves proportional HP, and rejects stale or cross-map requests', async () => {
  const session = createSession('Live scaling');
  const other = createSession('Another scaling campaign');
  const map = createMap(session.id, { name: 'Bridge' });
  const later = createMap(session.id, { name: 'Later map' });
  const foreign = createMap(other.id, { name: 'Foreign map' });
  const pc = listCharacters(session.id)[0];
  createToken({ mapId: map.id, kind: 'pc', refId: pc.id, x: 50, y: 50 });
  const template = createMonsterTemplate(session.id, { ...getSrd('Ogre')!, source: 'srd' });
  const live = instantiateMonster(template.id)!;
  const offMap = instantiateMonster(template.id)!;
  const token = createToken({ mapId: map.id, kind: 'monster', refId: live.id, x: 150, y: 50, isHidden: true });
  createToken({ mapId: later.id, kind: 'monster', refId: offMap.id, x: 150, y: 50 });
  const changed = vi.fn();
  const app = express();
  app.use(express.json());
  app.use('/sessions/:code/battle-plans', createBattlePlanRouter((req, res) => {
    if (req.get('x-dm-passphrase') === 'test') return true;
    res.sendStatus(403);
    return false;
  }, changed));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/sessions/${session.code}/battle-plans`;
  const body = { source: 'map', mapId: map.id, adjustment: 'cr', draft };
  const post = (path: string, data: object, dm = true) => fetch(url + path, { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(dm ? { 'x-dm-passphrase': 'test' } : {}) }, body: JSON.stringify(data) });
  const suggest = async () => await (await post('/suggest', body)).json() as BattleAdvice;
  const applyBody = (advice: BattleAdvice) => {
    const { groupIndex, count, after } = advice.options[0].crChange!;
    return { ...body, groupIndex, count, cr: after.cr, mapRevision: advice.mapRevision };
  };
  try {
    const advice = await suggest();
    const { after } = advice.options[0].crChange!;
    expect(advice.options[0].mapApplication).toEqual({ creatureNames: [live.name] });
    const application = applyBody(advice);
    expect((await post('/apply-map-cr', application, false)).status).toBe(403);
    expect((await post('/apply-map-cr', { ...application, mapId: foreign.id })).status).toBe(404);
    expect((await post('/apply-map-cr', { ...application, count: 2 })).status).toBe(409);
    expect(changed).not.toHaveBeenCalled();

    // Edits to the scaling profile and links to another map invalidate an old preview.
    updateMonster(live.id, { maxHp: live.maxHp + 1 });
    expect((await post('/apply-map-cr', application)).status).toBe(409);
    updateMonster(live.id, { maxHp: live.maxHp });
    createToken({ mapId: later.id, kind: 'monster', refId: live.id, x: 200, y: 50 });
    expect((await post('/apply-map-cr', application)).status).toBe(409);
    expect((await suggest()).options[0].mapApplication).toBeUndefined();
    expect(getMonster(live.id)?.level).toBe(live.level);
    const extra = listTokens(later.id).find(token => token.refId === live.id)!;
    deleteToken(extra.id);

    updateMonster(live.id, { curHp: 15, tempHp: 4 });
    const result = await post('/apply-map-cr', application);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ changed: 1 });
    expect(getMonster(live.id)).toMatchObject({ level: after.cr, maxHp: after.hp, armorClass: after.ac,
      curHp: Math.max(1, Math.round(15 / live.maxHp * after.hp)), tempHp: 4 });
    expect(listTokens(map.id).find(placed => placed.id === token.id)).toMatchObject({ x: token.x, y: token.y, isHidden: true });
    expect(getMonster(template.id)?.level).toBe(template.level);
    expect(getMonster(offMap.id)?.level).toBe(offMap.level);
    expect((await post('/apply-map-cr', application)).status).toBe(409);
    expect(changed).toHaveBeenCalledExactlyOnceWith(session.id);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    deleteSession(session.id);
    deleteSession(other.id);
  }
});
