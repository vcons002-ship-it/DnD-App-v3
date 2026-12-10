import express from 'express';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { assessBattle, creatureXp, suggestedAllyLevel, type BattleDraft, type SavedBattle } from '../../shared/battlePlanner.js';
import { averageDice } from '../../shared/dice.js';
import { createBattlePlanRouter } from './battlePlans.js';
import { exportSession, importSession } from './backup.js';
import { createMap, createSession, createToken, deleteSession, getSessionByCode, instantiateMonster, listCharacters, listMonsterTemplates, listTokens } from './sessions.js';
import type { BattlePlacement } from '../../shared/battlePlacement.js';

const draft: BattleDraft = {
  name: 'Gate ambush', partyIds: [], target: 'Moderate', notes: 'Private reinforcements',
  enemies: [{ name: 'Grick', cr: 2, count: 2, attack: { name: 'Tentacles', average: 9 } }],
  allies: [],
};

it('uses individual 2024 budgets and keeps ally support separate from enemy XP and party difficulty', () => {
  const party = [
    { name: 'Scout', level: 2, curHp: 5, maxHp: 16, tempHp: 2 },
    { name: 'Mage', level: 4, curHp: 23, maxHp: 23, tempHp: 0 },
  ];
  const ally = { name: 'Veteran', cr: 3, count: 1, allyLevel: 4 };
  const plan = assessBattle({ ...draft, allies: [ally] }, party);
  expect(plan).toMatchObject({ partyBudget: [350, 525, 700], combinedBudget: [600, 900, 1200], enemyXp: 900,
    partyRating: 'Above High', supportedRating: 'Moderate', remainingXp: 0 });
  expect(plan.alerts).toEqual([expect.stringContaining('could drop Scout (7 HP'), expect.stringContaining('half HP')]);
  expect(suggestedAllyLevel(ally)).toBe(4);
  expect(suggestedAllyLevel({ name: 'Hireling', cr: .125, count: 1 })).toBe(0);
  expect(creatureXp({ cr: 30 })).toBe(155000);
  expect(creatureXp({ cr: .125 })).toBe(25);
  expect(creatureXp({ cr: 0, zeroXp: true })).toBe(0);
  expect(assessBattle({ ...draft, enemies: [{ name: 'Unknown', count: 8, cr: null }] }, party)).toMatchObject({
    missingCr: 8, partyRating: 'CR needed', alerts: [expect.stringContaining('more than two to one'), expect.stringContaining('half HP')],
  });
  expect(averageDice('2d6+1d4-2')).toBe(7.5);
  expect(averageDice('1d6+x')).toBeNull();
});

it('keeps saved plans private and campaign scoped, protects edits, and remaps backed-up PCs', async () => {
  const first = createSession('Planner test');
  const second = createSession('Other campaign');
  const map = createMap(first.id, { name: 'Bridge' });
  const wrongMap = createMap(second.id, { name: 'Other bridge' });
  let importedId: string | undefined;
  const pc = listCharacters(first.id)[0];
  const app = express();
  app.use(express.json());
  app.use('/sessions/:code/battle-plans', createBattlePlanRouter((req, res) => {
    if (req.get('x-dm-passphrase') === 'test') return true;
    res.sendStatus(403);
    return false;
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const plans = (code: string) => `${origin}/sessions/${code}/battle-plans`;
  const headers = { 'x-dm-passphrase': 'test', 'Content-Type': 'application/json' };
  try {
    expect((await fetch(plans(first.code))).status).toBe(403);
    const selectCreature = (mapId?: string, side = 'enemies', name = 'Goblin', authenticated = true, neutralOnMap = false) => fetch(`${plans(first.code)}/prepare-creature`, {
      method: 'POST', headers: authenticated ? headers : { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapId, side, group: { name, cr: .25, count: 2, neutralOnMap } }),
    });
    expect((await selectCreature(undefined, 'enemies', 'Goblin', false)).status).toBe(403);
    expect((await selectCreature(wrongMap.id)).status).toBe(404);
    expect((await selectCreature(undefined, 'enemies', 'Missing stat block')).status).toBe(422);
    const prep = await selectCreature();
    expect(prep.status).toBe(200);
    const prepared = await prep.json() as BattlePlacement;
    expect(prepared).toMatchObject({ created: true, remaining: 2 });
    expect(listTokens(map.id)).toEqual([]);
    const live = instantiateMonster(prepared.refId)!;
    expect(live.weapons.length).toBeGreaterThan(0);
    createToken({ mapId: map.id, kind: 'monster', refId: live.id, x: 50, y: 50 });
    expect(await (await selectCreature(map.id)).json()).toMatchObject({ refId: prepared.refId, created: false, remaining: 1 });
    expect(await (await selectCreature(map.id, 'allies')).json()).toMatchObject({ created: true, remaining: 2 });
    expect(await (await selectCreature(map.id, 'allies')).json()).toMatchObject({ created: false, remaining: 2 });
    const neutral = await (await selectCreature(map.id, 'allies', 'Goblin', true, true)).json() as BattlePlacement;
    expect(neutral).toMatchObject({ created: true, remaining: 2 });
    const neutralInstance = instantiateMonster(neutral.refId)!;
    expect(neutralInstance.disposition).toBe('neutral');
    createToken({ mapId: map.id, kind: 'monster', refId: neutralInstance.id, x: 150, y: 50 });
    expect(await (await selectCreature(map.id, 'allies', 'Goblin', true, true)).json()).toMatchObject({ refId: neutral.refId, created: false, remaining: 1 });
    expect(listMonsterTemplates(first.id).map(monster => monster.disposition).sort()).toEqual(['enemy', 'friendly', 'neutral']);
    const invalid = await fetch(plans(first.code), { method: 'POST', headers, body: JSON.stringify({ ...draft, enemies: [{ name: 'Bad', cr: 30.5, count: 1 }] }) });
    expect(invalid.status).toBe(400);
    const response = await fetch(plans(first.code), { method: 'POST', headers, body: JSON.stringify({ ...draft, partyIds: [pc.id], surpriseField: 'discard' }) });
    expect(response.status).toBe(201);
    const saved = await response.json() as SavedBattle & { surpriseField?: string };
    expect(saved).toMatchObject({ ...draft, partyIds: [pc.id], revision: 1 });
    expect(saved.surpriseField).toBeUndefined();
    expect(await (await fetch(plans(second.code), { headers })).json()).toEqual([]);
    const update = (code: string) => fetch(`${plans(code)}/${saved.id}`, { method: 'PUT', headers, body: JSON.stringify({ ...saved, name: 'Updated gate ambush' }) });
    expect((await update(second.code)).status).toBe(409);
    expect(await (await update(first.code)).json()).toMatchObject({ revision: 2 });
    expect((await update(first.code)).status).toBe(409);
    const imported = importSession(exportSession(first.code)!);
    importedId = getSessionByCode(imported.code)!.id;
    const copiedPc = listCharacters(importedId).find(character => character.name === pc.name)!;
    const [copied] = await (await fetch(plans(imported.code), { headers })).json() as SavedBattle[];
    expect(copied).toMatchObject({ name: 'Updated gate ambush', partyIds: [copiedPc.id], revision: 1 });
    expect(copied.id).not.toBe(saved.id);
    expect((await fetch(`${plans(first.code)}/${saved.id}?revision=2`, { method: 'DELETE', headers })).status).toBe(204);
    expect(await (await fetch(plans(first.code), { headers })).json()).toEqual([]);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    deleteSession(first.id);
    deleteSession(second.id);
    if (importedId) deleteSession(importedId);
  }
});
