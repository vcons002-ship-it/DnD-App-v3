import { afterEach, describe, expect, it, vi } from 'vitest';
import { conditionRule } from '../../shared/conditionRules.js';
import { withDiceSource } from '../../shared/dice.js';
import {
  effectiveSpeed,
  exhaustionD20Penalty,
  exhaustionLevel,
  rollBlessBaneBonus,
  speedIsZero,
  walkingSpeedFeet,
} from '../../shared/spellBuffs.js';
import { registerSocketHandlers } from './socketHandlers.js';
import { dropConn, setConn, type IOServer } from './connections.js';
import { resolveAttack, resolveCheck, resolveSave, resolveSkillRoll } from './combat.js';
import { restCharacter } from './rests.js';
import {
  claimCharacter,
  clearCondition,
  createCharacter,
  createMap,
  createMonsterTemplate,
  createSession,
  createToken,
  getCharacter,
  getMonster,
  getToken,
  instantiateMonster,
  isDeadEntity,
  listRollLog,
  resizeToken,
  setActiveMap,
  setCondition,
} from './sessions.js';

const sockets: string[] = [];
afterEach(() => {
  for (const id of sockets.splice(0)) dropConn(id);
  vi.restoreAllMocks();
});

function client(sid: string, map: string, role: 'player' | 'dm' = 'player', playerId: string | null = null) {
  let connect!: (s: unknown) => void;
  const io = { on: (_: string, handler: typeof connect) => { connect = handler; }, to: () => ({ emit: () => {} }) };
  registerSocketHandlers(io as unknown as IOServer, { livePhysics: false });
  const handlers = new Map<string, (p: unknown) => void>();
  const id = `med-${Math.random()}`;
  const emit = vi.fn();
  sockets.push(id);
  connect({ id, on: (event: string, fn: (p: unknown) => void) => handlers.set(event, fn), emit, connected: true });
  setConn(id, { sessionId: sid, role, viewMapId: map, playerId });
  return { id, emit, send: (event: string, p: unknown = {}) => handlers.get(event)!(p) };
}

describe('medium severity fixes', () => {
  it('enforces 2024 Exhaustion speed/d20/death rules and -1 recovery on Long Rest', () => {
    const cond2 = [{ id: 'e1', label: 'Exhaustion 2', aura: 'red' as const, isConcentration: false }];
    const cond6 = [{ id: 'e2', label: 'Exhaustion 6', aura: 'red' as const, isConcentration: false }];
    expect(exhaustionLevel({ conditions: cond2 })).toBe(2);
    expect(exhaustionD20Penalty({ conditions: cond2 })).toBe(-4);
    expect(conditionRule('Exhaustion 3')).toContain('−2 to all d20 tests');
    expect(effectiveSpeed({ speed: '30 ft., fly 60 ft.', conditions: cond2 })).toBe('20 ft., fly 50 ft.');
    expect(walkingSpeedFeet({ speed: '30 ft.', conditions: cond2 })).toBe(20);
    expect(speedIsZero({ speed: '30 ft.', conditions: cond6 })).toBe(true);
    expect(effectiveSpeed({ speed: '30 ft.', conditions: cond6 })).toBe('0 ft.');
    expect(rollBlessBaneBonus({ conditions: cond2 }, 'attack').bonus).toBe(-4);

    const session = createSession('Exhaustion');
    const map = createMap(session.id, { name: 'Arena' });
    setActiveMap(session.id, map.id);
    const pc = createCharacter(session.id, {
      name: 'Tired Hero',
      level: 5,
      maxHp: 30,
      curHp: 20,
      stats: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
      weapons: [{ name: 'Longbow', kind: 'ranged', damage: '1d8', attackBonus: 0 }],
    });
    const enemyTmpl = createMonsterTemplate(session.id, { name: 'Target', maxHp: 50, armorClass: 10 });
    const enemy = instantiateMonster(enemyTmpl.id)!;
    const pcTok = createToken({ mapId: map.id, kind: 'pc', refId: pc.id, x: 50, y: 50 });
    const foeTok = createToken({ mapId: map.id, kind: 'monster', refId: enemy.id, x: 100, y: 50 });

    setCondition('pc', pc.id, cond2[0]);
    expect(isDeadEntity('pc', getCharacter(pc.id)!)).toBe(false);

    withDiceSource((s) => s.map(() => 10), () => {
      resolveCheck(session.id, 'Tired Hero', 'pc', pc.id, 'STR');
      resolveSave(session.id, 'Tired Hero', 'pc', pc.id, 'CON');
      resolveSkillRoll(session.id, 'Tired Hero', getCharacter(pc.id)!, 'Perception');
      resolveAttack(session.id, 'Tired Hero', pcTok.id, foeTok.id, 0);
    });
    const logs = listRollLog(session.id);
    expect(logs.find((l) => l.label === 'STR check')?.total).toBe(6);
    expect(logs.find((l) => l.label === 'CON save')?.total).toBe(6);
    expect(logs.find((l) => l.label === 'Perception check')?.total).toBe(6);
    expect(logs.find((l) => l.label === 'Attack')?.detail).toContain('Exhaustion 2 -4');

    const long1 = restCharacter(session.id, pc.id, 'long')!;
    expect(long1.restored).toContain('Exhaustion 2→1');
    expect(exhaustionLevel(getCharacter(pc.id))).toBe(1);

    const long2 = restCharacter(session.id, pc.id, 'long')!;
    expect(long2.restored).toContain('Exhaustion cleared');
    expect(exhaustionLevel(getCharacter(pc.id))).toBe(0);

    setCondition('pc', pc.id, cond6[0]);
    expect(isDeadEntity('pc', getCharacter(pc.id)!)).toBe(true);
  });

  it('allows players to move party PCs, strips non-DM trap advantage, enforces weapon/object edge range, and notifies on reach errors', () => {
    const session = createSession('Authority & Range');
    const map = createMap(session.id, { name: 'Arena' });
    setActiveMap(session.id, map.id);
    const p1 = createCharacter(session.id, {
      name: 'Robin',
      level: 5,
      stats: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
      weapons: [{ name: 'Dagger', kind: 'melee', range: '20/60', damage: '1d4', attackBonus: 0 }],
    });
    const p2 = createCharacter(session.id, { name: 'Unclaimed', level: 1 });
    const foeTmpl = createMonsterTemplate(session.id, { name: 'Orc', maxHp: 30, armorClass: 10 });
    const foe = instantiateMonster(foeTmpl.id)!;
    const trapTmpl = createMonsterTemplate(session.id, { name: 'Spike Trap', maxHp: 1, objectKind: 'trap', objectDc: 15 });
    const trap = instantiateMonster(trapTmpl.id)!;
    const chestTmpl = createMonsterTemplate(session.id, { name: 'Chest', maxHp: 1, objectKind: 'chest', objectDc: 12 });
    const chest = instantiateMonster(chestTmpl.id)!;

    const tok1 = createToken({ mapId: map.id, kind: 'pc', refId: p1.id, x: 50, y: 50 });
    const tok2 = createToken({ mapId: map.id, kind: 'pc', refId: p2.id, x: 50, y: 100 });
    const foeTok = createToken({ mapId: map.id, kind: 'monster', refId: foe.id, x: 450, y: 50 }); // 35 ft edge gap -> Dagger long range (20/60)
    const trapTok = createToken({ mapId: map.id, kind: 'monster', refId: trap.id, x: 75, y: 50 }); // 0 ft edge gap -> within 5 ft
    const chestTok = createToken({ mapId: map.id, kind: 'monster', refId: chest.id, x: 250, y: 50 });
    resizeToken(chestTok.id, 3); // 11 ft edge gap from tok1 (x=100, w=5ft) -> out of reach initially
    setCondition('monster', chest.id, { id: 'lock-c', label: 'Locked', aura: 'red', isConcentration: false });

    const c1 = client(session.id, map.id, 'player', 'p1-id');
    const c2 = client(session.id, map.id, 'player', 'p2-id');
    claimCharacter(p1.id, c1.id);

    // Players can still move another player's claimed PC on the active map (helpful when a teammate is away).
    c2.send('token:move', { tokenId: tok1.id, x: 75, y: 50 });
    expect(getToken(tok1.id)!.x).toBe(75);
    c2.send('token:move', { tokenId: tok2.id, x: 100, y: 100 });
    expect(getToken(tok2.id)!.x).toBe(100);
    c1.send('token:move', { tokenId: tok1.id, x: 100, y: 50 }); // 350 px center -> 35 - 5 = 30 ft edge gap -> still Dagger long range (20/60)
    expect(getToken(tok1.id)!.x).toBe(100);

    // Out-of-reach object interaction sends a clear notice instead of failing silently.
    c1.send('object:interact', { monsterId: chest.id, characterId: p1.id, action: 'unlock' });
    expect(c1.emit).toHaveBeenCalledWith('notice', expect.objectContaining({ message: expect.stringContaining('within 5 ft') }));

    // Moving the chest to a 5 ft edge-to-edge gap (PC at x=100 w=5ft, chest at x=190 w=3ft -> 9 - 2.5 - 1.5 = 5 ft) puts it in reach.
    c1.send('token:move', { tokenId: chestTok.id, x: 190, y: 50 });
    expect(getToken(chestTok.id)!.x).toBe(250); // players cannot move objects directly
    // Move PC closer: PC at x=160 (w=5ft), chest at x=250 (w=3ft) -> edge gap = 5 ft
    c1.send('token:move', { tokenId: tok1.id, x: 160, y: 50 });
    const logLenBeforeChest = listRollLog(session.id).length;
    c1.send('object:interact', { monsterId: chest.id, characterId: p1.id, action: 'unlock' });
    expect(listRollLog(session.id).length).toBeGreaterThan(logLenBeforeChest);
    c1.send('token:move', { tokenId: tok1.id, x: 100, y: 50 });

    // Even if the DM marks a stealthed PC hidden, they can still disarm a trap within 5 ft.
    const dm = client(session.id, map.id, 'dm', 'dm-id');
    dm.send('token:setHidden', { tokenId: tok1.id, hidden: true });
    expect(getToken(tok1.id)!.isHidden).toBe(true);
    setCondition('pc', p1.id, { id: 'pois', label: 'Poisoned', aura: 'red', isConcentration: false });
    const d20Rolls: number[] = [];
    withDiceSource((s) => { d20Rolls.push(s.length); return s.map(() => 10); }, () => {
      c1.send('trap:disarm', { monsterId: trap.id, characterId: p1.id, advantage: 'adv' });
    });
    expect(d20Rolls).toContain(2); // disadvantage rolled 2d20 despite spoofed 'adv'
    dm.send('token:setHidden', { tokenId: tok1.id, hidden: false });

    // Clear Poisoned; long-range Dagger at 30 ft edge gap (20/60) forces disadvantage.
    clearCondition('pc', p1.id, 'pois');
    withDiceSource((s) => s.map((_, i) => (i === 0 ? 18 : 4)), () => {
      c1.send('combat:attack', { attackerTokenId: tok1.id, targetTokenId: foeTok.id, weaponIndex: 0 });
    });
    expect(listRollLog(session.id).at(-1)!.detail).toContain('long range (Dagger)');

    // Move target out of range (100 ft center -> 95 ft edge vs 20/60); player attack is refused before rolling.
    const countBefore = listRollLog(session.id).length;
    const farFoe = instantiateMonster(foeTmpl.id)!;
    const farTok = createToken({ mapId: map.id, kind: 'monster', refId: farFoe.id, x: 1100, y: 50 }); // 100 ft
    c1.send('combat:attack', { attackerTokenId: tok1.id, targetTokenId: farTok.id, weaponIndex: 0 });
    expect(listRollLog(session.id)).toHaveLength(countBefore);
    expect(c1.emit).toHaveBeenCalledWith('notice', expect.objectContaining({ message: expect.stringContaining('out of range') }));
    expect(getMonster(farFoe.id)!.curHp).toBe(30);
  });
});
