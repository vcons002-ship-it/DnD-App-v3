import type { BattleGroup } from '../../shared/battlePlanner.js';
import type { BattlePlacement } from '../../shared/battlePlacement.js';
import { groupsFromMap, type NeutralBattleRole } from '../../shared/battleGroups.js';
import type { CreatureTemplate, Monster } from '../../shared/types.js';
import { getSrd } from './creatures/srd.js';
import { getLibraryCreature } from './library.js';
import { createMonsterTemplate, getMap, listMonsterTemplates, listMonsters, listTokens } from './sessions.js';
import { battleCreatureName as normalized, withoutBattleCopyNumber as withoutCopyNumber,
  battleProfileMatches, findBattleScaleSource, scaleBattleCreature, scaledBattleName } from './battleCreatureScaling.js';

function matches(group: BattleGroup, source: Pick<Monster | CreatureTemplate, 'level' | 'maxHp' | 'armorClass' | 'objectKind'>) {
  return !source.objectKind && (group.cr === null || group.cr === source.level) &&
    (group.hp === undefined || group.hp === source.maxHp) && (group.ac === undefined || group.ac === source.armorClass);
}

export function prepareBattlePlacement(sessionId: string, group: BattleGroup, side: 'enemies' | 'allies',
  mapId: string | undefined, neutralRole: NeutralBattleRole): BattlePlacement | { error: string; status: number } {
  const map = mapId ? getMap(mapId) : null;
  if (mapId && (!map || map.sessionId !== sessionId)) return { error: 'Campaign map not found.', status: 404 };
  const templates = listMonsterTemplates(sessionId);
  const name = normalized(group.name);
  const variantName = group.scaledFrom && group.cr !== null ? scaledBattleName(group.name, group.cr) : group.name;
  const variantKey = normalized(variantName);
  const isVariantName = (value: string) => normalized(value) === variantKey || withoutCopyNumber(value) === variantKey;
  const disposition = group.neutralOnMap ? 'neutral' : side === 'enemies' ? 'enemy' : 'friendly';
  const variants = templates.filter(template => isVariantName(template.name) &&
    (group.scaledFrom ? battleProfileMatches(group, template) : matches(group, template)))
    .sort((left, right) => Number(normalized(right.name) === variantKey) - Number(normalized(left.name) === variantKey));
  const template = variants.find(candidate => candidate.disposition === disposition);

  let remaining = group.count;
  if (map) {
    const roster = groupsFromMap({ tokens: listTokens(map.id), monsters: listMonsters(sessionId), monsterTemplates: templates, characters: [] },
      group.neutralOnMap ? side : neutralRole);
    if (roster.omitted) return { error: 'This map has too many groups to count matching placements. Add the creature to the panel and place it there.', status: 422 };
    remaining = Math.max(0, remaining - roster[side].filter(row =>
      (isVariantName(row.name) || normalized(row.name) === name || withoutCopyNumber(row.name) === name) &&
      !!group.neutralOnMap === !!row.neutralOnMap &&
      (group.cr === null || group.cr === row.cr) && (group.hp === undefined || group.hp === row.hp) &&
      (group.ac === undefined || group.ac === row.ac) &&
      (!group.scaledFrom || !group.attack || (row.attack?.name === group.attack.name && row.attack.average === group.attack.average)))
      .reduce((count, row) => count + row.count, 0));
    if (!remaining) return { refId: template?.id ?? '', name: group.name, remaining, mapId, created: false };
  }

  if (template) return { refId: template.id, name: template.name, remaining, mapId, created: false };
  const library = getLibraryCreature(group.name);
  const srd = getSrd(group.name);
  let source: Monster | CreatureTemplate | undefined = variants[0];
  if (!source && group.scaledFrom && group.cr !== null) {
    const original = findBattleScaleSource(group, [...templates, ...[library, srd].filter(candidate => candidate !== null)], listMonsters(sessionId));
    const scaled = original && scaleBattleCreature(original, group.cr);
    if (!scaled || !battleProfileMatches(group, scaled)) {
      return { error: `The stat block for ${group.name} changed or is unavailable. Run CR suggestions again to prepare this variant.`, status: 422 };
    }
    source = scaled;
  }
  source ??= [library, srd].find(candidate => candidate && matches(group, candidate)) ?? undefined;
  if (!source) return { error: `No matching stat block for ${group.name}. Choose a creature from the campaign or library, or create its stat block first.`, status: 422 };
  const created = createMonsterTemplate(sessionId, { ...source, name: variantName, disposition, source: source.source === 'library' ? 'manual' : source.source });
  return { refId: created.id, name: created.name, remaining, mapId, created: true };
}
