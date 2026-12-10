import { expect, it } from 'vitest';
import { groupFromCreature, groupsFromMap } from '../../../shared/battleGroups';
import type { CreatureTemplate, Monster, StateSnapshot, Token } from '../../../shared/types';

const creature: CreatureTemplate = {
  name: 'Grick', level: 2, creatureType: 'monstrosity', speed: '30 ft.', stats: { STR: 14 },
  maxHp: 27, armorClass: 14, resistances: ['nonmagical weapon damage'], weaknesses: [],
  actions: [{ name: 'Tentacles', description: '+4 to hit, reach 5 ft., 2d6+2 slashing.' },
    { name: 'Multiattack', description: 'May follow up with its beak.' }],
  abilities: [], source: 'srd', icon: '',
};

it('extracts a single-hit damage estimate and imports live groups from just the displayed map', () => {
  const grick = groupFromCreature(creature);
  expect(grick).toMatchObject({ cr: 2, hp: 27, ac: 14, attack: { name: 'Tentacles', average: 9 },
    traits: ['Resists nonmagical weapon damage', 'Multiattack'] });
  const monster = (id: string, name: string, overrides: Partial<Monster> = {}) => ({
    ...creature, id, name, curHp: 27, weapons: [], conditions: [], disposition: 'enemy', ...overrides,
  } as Monster);
  const monsters = [monster('one', 'Grick 1'), monster('two', 'Grick 2'), monster('ally', 'Guard', { level: 1, disposition: 'friendly' }),
    monster('dead', 'Defeated', { curHp: 0 }), monster('neutral', 'Neutral', { disposition: 'neutral' }),
    monster('prop', 'Chest', { objectKind: 'chest' }), monster('other-map', 'Off map')];
  const tokens = monsters.slice(0, -1).map(creature => ({ refId: creature.id, kind: 'monster' }) as Token);
  tokens.push(tokens[0]);
  const snapshot = { monsters, monsterTemplates: [monster('template', 'Grick')], tokens, characters: [] } as unknown as StateSnapshot;
  expect(groupsFromMap(snapshot)).toEqual({ enemies: [{ ...grick, count: 2 }],
    allies: [expect.objectContaining({ name: 'Guard', cr: 1, allyLevel: 2, count: 1 })], partyIds: [], neutralCount: 1, omitted: false });
  expect(groupsFromMap(snapshot, 'enemies').enemies.map(group => group.name)).toEqual(['Grick', 'Neutral']);
  expect(groupsFromMap(snapshot, 'allies').allies).toEqual([
    expect.objectContaining({ name: 'Guard' }), expect.objectContaining({ name: 'Neutral', allyLevel: 4 }),
  ]);
});
