import type { CreatureTemplate, Monster, MonsterPublic, StateSnapshot } from './types.js';
import { validCR } from './creatureScaling.js';
import { averageDice } from './dice.js';
import { weaponAbilityMod } from './combatMath.js';
import { parseActionRoll, weaponsFromActions } from './monsterAttacks.js';
import { MAX_BATTLE_GROUPS, MAX_GROUP_SIZE, suggestedAllyLevel, type BattleGroup } from './battlePlanner.js';

export function groupFromCreature(creature: Monster | CreatureTemplate): BattleGroup {
  const cr = creature.level !== undefined && validCR(creature.level) ? creature.level : null;
  const group: BattleGroup = { name: creature.name.slice(0, 100), cr, count: 1, hp: creature.maxHp, ac: creature.armorClass };
  const weapons = creature.weapons?.length ? creature.weapons : weaponsFromActions(creature.actions).weapons;
  const attacks: NonNullable<BattleGroup['attack']>[] = [];
  for (const weapon of weapons) {
    const values = [weapon.damage, weapon.versatileDamage].flatMap(dice => dice ? averageDice(dice) ?? [] : []);
    if (!values.length) continue;
    const abilityMod = weapon.diceOnly ? weaponAbilityMod({ isMonster: true, stats: creature.stats, level: cr ?? 0 }, weapon) : 0;
    const average = Math.max(...values) + abilityMod + (weapon.magicBonus ?? 0) + (averageDice(weapon.extraDamage ?? '') ?? 0);
    attacks.push({ name: weapon.name, average });
  }
  for (const action of [...creature.actions, ...(creature.sheetAbilities ?? [])]) {
    const roll = action.roll ?? parseActionRoll(action.description);
    if (!roll?.dice || !['save', 'attack', 'damage'].includes(roll.kind)) continue;
    const average = averageDice(roll.dice);
    if (average !== null) attacks.push({ name: action.name, average });
  }
  group.attack = attacks.filter(attack => attack.average > 0).sort((a, b) => b.average - a.average)[0];
  if (cr === 0) group.zeroXp = !group.attack && !weapons.length;
  group.traits = [
    ...creature.resistances.map(trait => `Resists ${trait}`),
    ...(creature.immunities ?? []).map(trait => `Immune to ${trait}`),
    ...[...creature.actions, ...creature.abilities, ...(creature.sheetAbilities ?? [])]
      .filter(trait => /multiattack|legendary|lair action|frighten|paralyz|stun|petrif|recharge|breath weapon|damage aura/i.test(`${trait.name} ${trait.description}`))
      .map(trait => trait.name),
  ];
  group.traits = [...new Set(group.traits)].slice(0, 8);
  return group;
}

const isFullCreature = (creature: Monster | MonsterPublic): creature is Monster => 'weapons' in creature;

export type NeutralBattleRole = 'exclude' | 'enemies' | 'allies';

type MapCombatants = Pick<StateSnapshot, 'tokens' | 'monsters' | 'monsterTemplates' | 'characters'>;

export function groupsFromMap(snapshot: MapCombatants, neutralRole: NeutralBattleRole = 'exclude') {
  return collectMapBattleGroups(snapshot, neutralRole).roster;
}

export function collectMapBattleGroups(snapshot: MapCombatants,
  neutralRole: NeutralBattleRole = 'exclude') {
  const result = { enemies: [] as BattleGroup[], allies: [] as BattleGroup[], neutralCount: 0, omitted: false };
  const enemyMembers: Monster[][] = [];
  const pcIds = new Set(snapshot.tokens.filter(token => token.kind === 'pc').map(token => token.refId));
  const partyIds = snapshot.characters.filter(pc => pcIds.has(pc.id)).map(pc => pc.id);
  const monsters = new Map(snapshot.monsters.filter(isFullCreature).map(creature => [creature.id, creature]));
  const templateNames = new Set(snapshot.monsterTemplates.map(creature => creature.name));
  const visited = new Set<string>();
  const byProfile = new Map<string, { group: BattleGroup; members?: Monster[] }>();
  for (const token of snapshot.tokens) {
    if (token.kind !== 'monster' || visited.has(token.refId)) continue;
    visited.add(token.refId);
    const monster = monsters.get(token.refId);
    if (!monster || monster.objectKind || monster.curHp <= 0 ||
      monster.conditions.some(condition => condition.label.trim().toLowerCase() === 'dead')) continue;
    if (monster.disposition === 'neutral') {
      result.neutralCount++;
      if (neutralRole === 'exclude') continue;
    }
    const allied = monster.disposition === 'friendly' || (monster.disposition === 'neutral' && neutralRole === 'allies');
    const group = groupFromCreature(monster);
    if (monster.disposition === 'neutral') group.neutralOnMap = true;
    // Only strip numbering from instances spawned from a template. The combat
    // profile still has to match before they are combined into a group.
    const baseName = group.name.replace(/\s+#?\d+$/, '');
    const knownTemplate = templateNames.has(baseName);
    if (knownTemplate) group.name = baseName;
    if (allied) group.allyLevel = suggestedAllyLevel(group);
    const key = JSON.stringify([allied, knownTemplate ? baseName : monster.id, group]);
    const existing = byProfile.get(key);
    if (existing && existing.group.count < MAX_GROUP_SIZE) {
      existing.group.count++;
      existing.members?.push(monster);
      continue;
    }
    const column = allied ? result.allies : result.enemies;
    if (column.length === MAX_BATTLE_GROUPS) { result.omitted = true; continue; }
    column.push(group);
    const members = allied ? undefined : [monster];
    if (members) enemyMembers.push(members);
    byProfile.set(key, { group, members });
  }
  return { roster: { ...result, partyIds }, enemyMembers };
}
