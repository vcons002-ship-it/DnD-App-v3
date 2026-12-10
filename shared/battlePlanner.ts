import { CHALLENGE_RATINGS, validCR } from './creatureScaling.js';

// D&D SRD 5.2.1, Gameplay Toolbox (Combat Encounters) and Monsters.
const XP_BY_CR = new Map(CHALLENGE_RATINGS.map((cr, index) => [cr, [
  10, 25, 50, 100, 200, 450, 700, 1100, 1800, 2300, 2900, 3900, 5000, 5900, 7200, 8400, 10000,
  11500, 13000, 15000, 18000, 20000, 22000, 25000, 33000, 41000, 50000, 62000, 75000, 90000,
  105000, 120000, 135000, 155000,
][index]]));

export const DIFFICULTIES = ['Low', 'Moderate', 'High'] as const;
export type BattleDifficulty = typeof DIFFICULTIES[number];
const XP_BY_LEVEL = [
  [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
  [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
  [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
  [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000],
] as const;

export type BattleGroup = {
  name: string;
  /** The original map disposition, retained when neutrals are modeled on a side. */
  neutralOnMap?: boolean;
  cr: number | null;
  zeroXp?: boolean;
  count: number;
  allyLevel?: number;
  hp?: number;
  ac?: number;
  attack?: { name: string; average: number };
  traits?: string[];
  /** Stat block to use when preparing the adjusted variant. */
  scaledFrom?: { cr: number; hp: number; ac: number; attack?: BattleGroup['attack'] };
};
export type BattleDraft = {
  name: string;
  partyIds: string[];
  target: BattleDifficulty;
  enemies: BattleGroup[];
  allies: BattleGroup[];
  notes: string;
};
export type SavedBattle = BattleDraft & { id: string; revision: number };
export const MAX_BATTLE_GROUPS = 60;
export const MAX_GROUP_SIZE = 99;

export function creatureXp(group: Pick<BattleGroup, 'cr' | 'zeroXp'>): number | undefined {
  if (group.cr === null) return undefined;
  return group.cr === 0 && group.zeroXp ? 0 : XP_BY_CR.get(group.cr);
}

/** Start with the highest level whose moderate budget the ally's monster XP covers. */
export function suggestedAllyLevel(group: BattleGroup): number {
  const xp = creatureXp(group) ?? 0;
  return XP_BY_LEVEL.filter(row => row[1] <= xp).length;
}

type Fighter = { name: string; level: number; curHp: number; maxHp: number; tempHp: number };
type Budget = [number, number, number];
function budget(levels: number[]): Budget {
  const sum: Budget = [0, 0, 0];
  for (const level of levels) {
    const row = XP_BY_LEVEL[level - 1];
    if (row) row.forEach((xp, i) => { sum[i] += xp; });
  }
  return sum;
}

function rating(xp: number, limits: Budget, hasEnemies: boolean, missingCr: number) {
  if (!limits[2]) return 'Choose combatants';
  if (!hasEnemies) return 'Add enemies';
  if (missingCr) return 'CR needed';
  return DIFFICULTIES.find((_, index) => xp <= limits[index]) ?? 'Above High';
}

export function assessBattle(draft: BattleDraft, party: Fighter[]) {
  const partyBudget = budget(party.map(pc => pc.level));
  const allyBudget: Budget = [0, 0, 0];
  for (const ally of draft.allies) {
    const row = XP_BY_LEVEL[(ally.allyLevel ?? 0) - 1];
    if (row) row.forEach((xp, i) => { allyBudget[i] += xp * ally.count; });
  }
  const combinedBudget: Budget = [partyBudget[0] + allyBudget[0], partyBudget[1] + allyBudget[1], partyBudget[2] + allyBudget[2]];
  let enemyXp = 0;
  let missingCr = 0;
  let enemies = 0;
  for (const enemy of draft.enemies) {
    const xp = creatureXp(enemy);
    if (xp === undefined) missingCr += enemy.count;
    enemyXp += (xp ?? 0) * enemy.count;
    enemies += enemy.count;
  }
  const allies = draft.allies.reduce((sum, ally) => sum + ally.count, 0);
  const highestPartyLevel = Math.max(0, ...party.map(pc => pc.level));
  const vulnerable = party.filter(pc => pc.curHp > 0).sort((a, b) => (a.curHp + a.tempHp) - (b.curHp + b.tempHp))[0];
  const alerts: string[] = [];
  if (party.length && enemies > 2 * (party.length + allies)) {
    alerts.push(`${enemies} enemies outnumber ${party.length + allies} party combatants by more than two to one. Even low-CR foes can overwhelm them.`);
  }
  const overLevel = draft.enemies.filter(enemy => (enemy.cr ?? 0) > highestPartyLevel);
  if (highestPartyLevel && overLevel.length) {
    alerts.push(`${overLevel.map(enemy => enemy.name).join(', ')} ${overLevel.length === 1 ? 'has a CR' : 'have CRs'} above the highest PC level (${highestPartyLevel}).`);
  }
  if (vulnerable) {
    for (const enemy of draft.enemies) {
      const attack = enemy.attack;
      if (attack && attack.average >= vulnerable.curHp + vulnerable.tempHp) {
        alerts.push(`${enemy.name}’s ${attack.name} averages ${attack.average} damage on a hit or failed save. That could drop ${vulnerable.name} (${vulnerable.curHp + vulnerable.tempHp} HP including temporary HP).`);
      }
    }
  }
  const injured = party.filter(pc => pc.curHp * 2 <= pc.maxHp);
  if (injured.length) alerts.push(`${injured.map(pc => pc.name).join(', ')} ${injured.length === 1 ? 'is' : 'are'} at half HP or lower. The XP budget assumes full strength.`);
  const targetIndex = DIFFICULTIES.indexOf(draft.target);
  return {
    partyBudget, combinedBudget, enemyXp, missingCr, enemies, allies, alerts: [...new Set(alerts)],
    partyRating: rating(enemyXp, partyBudget, enemies > 0, missingCr),
    supportedRating: rating(enemyXp, combinedBudget, enemies > 0, missingCr),
    remainingXp: combinedBudget[targetIndex] - enemyXp,
  };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const boundedText = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const finiteBetween = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
function readAttack(value: unknown): BattleGroup['attack'] {
  const { name, average } = record(value);
  const label = boundedText(name, 100);
  return label && finiteBetween(average, 0, 100000) ? { name: label, average } : undefined;
}

export function readStoredBattleDraft(json: unknown): BattleDraft | null {
  if (typeof json !== 'string') return null;
  try { return readBattleDraft(JSON.parse(json)); } catch { return null; }
}

/** Shared validation for writes and restored backups. No live entities or asset links are stored. */
export function readBattleDraft(value: unknown): BattleDraft | null {
  const draft = record(value);
  const name = boundedText(draft.name, 100);
  if (!name || !DIFFICULTIES.includes(draft.target as BattleDifficulty)) return null;
  const ids = draft.partyIds;
  if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== 'string' || !id || id.length > 100)) return null;

  function readGroups(value: unknown, ally: boolean): BattleGroup[] | null {
    if (!Array.isArray(value) || value.length > MAX_BATTLE_GROUPS) return null;
    const groups: BattleGroup[] = [];
    for (const raw of value) {
      const group = record(raw);
      const name = boundedText(group.name, 100);
      const { cr, count, hp, ac, allyLevel } = group;
      if (!name || !(cr === null || typeof cr === 'number' && validCR(cr)) ||
        !finiteBetween(count, 1, MAX_GROUP_SIZE) || !Number.isInteger(count)) return null;
      if (ally && (!finiteBetween(allyLevel, 0, 20) || !Number.isInteger(allyLevel))) return null;
      const attack = readAttack(group.attack);
      const from = record(group.scaledFrom);
      const scaledFrom = cr !== null && typeof from.cr === 'number' && validCR(from.cr) &&
        finiteBetween(from.hp, 1, 100000) && finiteBetween(from.ac, 1, 1000)
        ? { cr: from.cr, hp: from.hp, ac: from.ac, attack: readAttack(from.attack) } : undefined;
      const traits = Array.isArray(group.traits) ? group.traits.slice(0, 8).map(t => boundedText(t, 160)).filter(Boolean) : [];
      groups.push({ name, cr, count,
        ...(group.neutralOnMap === true ? { neutralOnMap: true } : {}),
        ...(cr === 0 && group.zeroXp === true ? { zeroXp: true } : {}),
        ...(ally ? { allyLevel: allyLevel as number } : {}),
        ...(finiteBetween(hp, 0, 100000) ? { hp } : {}),
        ...(finiteBetween(ac, 0, 1000) ? { ac } : {}),
        ...(attack ? { attack } : {}),
        ...(traits.length ? { traits } : {}),
        ...(scaledFrom ? { scaledFrom } : {}),
      });
    }
    return groups;
  }
  const enemies = readGroups(draft.enemies, false);
  const allies = readGroups(draft.allies, true);
  if (!enemies || !allies) return null;
  return { name, partyIds: [...new Set<string>(ids)], target: draft.target as BattleDifficulty, enemies, allies, notes: boundedText(draft.notes, 3000) };
}
