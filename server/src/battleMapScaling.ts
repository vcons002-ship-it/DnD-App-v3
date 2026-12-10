import { createHash } from 'node:crypto';
import type { BattleAdviceOption } from '../../shared/battleAdvice.js';
import { groupFromCreature } from '../../shared/battleGroups.js';
import { creatureBaseline } from '../../shared/creatureScaling.js';
import type { Monster } from '../../shared/types.js';
import { scaleBattleCreature } from './battleCreatureScaling.js';
import { db } from './db.js';
import { updateMonster } from './sessions.js';

type CrChange = NonNullable<BattleAdviceOption['crChange']>;
const otherMapReferences = db.prepare(`
  SELECT DISTINCT other.ref_id AS id FROM tokens AS local
  JOIN tokens AS other ON other.kind = 'monster' AND other.ref_id = local.ref_id AND other.map_id <> local.map_id
  WHERE local.kind = 'monster' AND local.map_id = ?
  ORDER BY other.ref_id
`);

export function mapScaleContext(mapId: string, enemies: Monster[][], encounter: readonly unknown[]) {
  const linked = new Set((otherMapReferences.all(mapId) as { id: string }[]).map(({ id }) => id));
  const members = enemies.map(group => group.map(monster => [monster.id, creatureBaseline(monster), monster.crBaseline]));
  // Movement and nonlethal damage do not invalidate advice. Scaling applies to the latest HP.
  const revision = createHash('sha256').update(JSON.stringify([mapId, encounter, members, [...linked]])).digest('base64url');
  return { enemies, linked, revision };
}

export function mapScaleTargets(change: CrChange, { enemies, linked }: ReturnType<typeof mapScaleContext>) {
  const targets = enemies[change.groupIndex]?.slice(0, change.count) ?? [];
  if (targets.length !== change.count) return [];
  const { cr, hp, ac, attack } = change.after;
  const samePreview = targets.every(monster => {
    if (linked.has(monster.id)) return false;
    const scaled = scaleBattleCreature(monster, cr);
    if (!scaled || scaled.maxHp !== hp || scaled.armorClass !== ac) return false;
    const actual = groupFromCreature(scaled).attack;
    return actual?.name === attack?.name && actual?.average === attack?.average;
  });
  return samePreview ? targets : [];
}

export const applyMapCr = db.transaction((targets: Monster[], cr: number) => {
  for (const monster of targets) {
    if (!updateMonster(monster.id, { level: cr })) throw new Error('Could not scale a map creature.');
  }
});
