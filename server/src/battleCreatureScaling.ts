import { productionFamily } from '../../shared/assetProduction.js';
import { groupFromCreature } from '../../shared/battleGroups.js';
import type { BattleGroup } from '../../shared/battlePlanner.js';
import { creatureBaseline, crLabel, scaleCreature, validCR } from '../../shared/creatureScaling.js';
import { sanitizeWeapons } from '../../shared/modifiers.js';
import type { CreatureTemplate, Monster } from '../../shared/types.js';
import { normalizeMonsterCombat } from './sessions.js';

type Creature = CreatureTemplate | Monster;
export const battleCreatureName = (name: string) => name.trim().toLowerCase();
export const withoutBattleCopyNumber = (name: string) => battleCreatureName(name).replace(/ \(\d+\)$/, '');

export function scaledBattleName(name: string, cr: number) {
  const suffix = ` (CR ${crLabel(cr)})`;
  return name.slice(0, 100 - suffix.length).trimEnd() + suffix;
}

export function battleProfileMatches(group: Pick<BattleGroup, 'cr' | 'hp' | 'ac' | 'attack'>, source: Creature) {
  if (source.objectKind || (group.cr !== null && source.level !== group.cr) ||
    (group.hp !== undefined && source.maxHp !== group.hp) || (group.ac !== undefined && source.armorClass !== group.ac)) return false;
  if (!group.attack) return true;
  const attack = groupFromCreature(source).attack;
  return attack?.name.trim().slice(0, 100) === group.attack.name && attack.average === group.attack.average;
}

export function findBattleScaleSource(group: BattleGroup, catalog: readonly Creature[], instances: readonly Monster[]) {
  const profile = group.scaledFrom ?? group;
  if (profile.cr === null || profile.hp === undefined || profile.ac === undefined) return;
  const name = battleCreatureName(group.name);
  return catalog.find(source => battleCreatureName(source.name) === name && battleProfileMatches(profile, source)) ??
    catalog.find(source => withoutBattleCopyNumber(source.name) === name && battleProfileMatches(profile, source)) ??
    instances.find(source => {
      const instanceName = battleCreatureName(source.name);
      return (instanceName === name || instanceName.replace(/\s+#?\d+$/, '') === name) && battleProfileMatches(profile, source);
    });
}

/** Convert template actions to the same rollable shape as a saved creature
 * before applying the existing CR scaler. */
export function scaleBattleCreature(source: Creature, cr: number) {
  if (source.level === undefined || !validCR(source.level)) return;
  const baseline = source.crBaseline ?? ('id' in source ? creatureBaseline(source) : {
    level: source.level, maxHp: source.maxHp, armorClass: source.armorClass, stats: source.stats,
    actions: [], abilities: source.abilities,
    ...normalizeMonsterCombat({ ...source, source: source.source === 'library' ? 'manual' : source.source }),
  });
  const scaled = scaleCreature(baseline, cr);
  return { ...source, ...scaled, weapons: sanitizeWeapons(scaled.weapons), crBaseline: baseline,
    modelType: source.modelType || productionFamily(source) };
}
