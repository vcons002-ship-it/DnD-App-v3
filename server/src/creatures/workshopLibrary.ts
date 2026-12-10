import type { CreatureTemplate, ObjectKind } from '../../../shared/types.js';
import { WORKSHOP_MODELS_BY_ID } from '../../../shared/workshopModels.js';
import { getSrd } from './srd.js';

const base = {
  source: 'library' as const, modelColor: 'natural', resistances: [], weaknesses: [],
};

function appearance(modelType: string) {
  const model = WORKSHOP_MODELS_BY_ID.get(modelType);
  if (!model) throw Error(`Missing workshop model ${modelType}`);
  return { modelType, icon: model.portrait.url };
}

function prop(name: string, id: string, objectKind: ObjectKind): CreatureTemplate {
  return {
    ...base, ...appearance(id), name, objectKind, creatureType: 'Map object',
    level: 0, maxHp: 10, armorClass: 0, speed: '', stats: {},
    weapons: [], actions: [], abilities: [],
  };
}

/** Library templates for the six completed workshop assets. */
export function workshopCreatures(): CreatureTemplate[] {
  const guard = getSrd('Guard')!;
  return [
    {
      ...guard, ...base, ...appearance('plate-spear-soldier'),
      name: 'Plate Spear Soldier', creatureType: 'Medium humanoid (human)', armorClass: 18,
      weapons: [{name:'Spear',kind:'melee',damage:'1d8+1',damageType:'piercing',attackBonus:3,range:'5 ft.'}],
      actions: [{name:'Spear',description:'+3 to hit, reach 5 ft., 1d8+1 piercing with two hands.'}],
      abilities: [{name:'Plate armor',description:'Wears full steel plate armor and carries a spear.'}],
    },
    {
      ...base, ...appearance('black-werewolf'), name: 'Black Werewolf',
      creatureType: 'Medium humanoid (shapechanger)', level: 3, maxHp: 58, armorClass: 12,
      speed: '30 ft.', stats: {STR:15,DEX:13,CON:14,INT:10,WIS:11,CHA:10},
      immunities: ['nonmagical non-silvered bludgeoning/piercing/slashing'],
      weapons: [
        {name:'Bite',kind:'melee',damage:'1d8+2',damageType:'piercing',attackBonus:4},
        {name:'Claws',kind:'melee',damage:'2d4+2',damageType:'slashing',attackBonus:4},
      ],
      actions: [
        {name:'Multiattack',description:'Makes one Bite attack and one Claws attack.'},
        {name:'Bite',description:'+4 to hit, reach 5 ft., 1d8+2 piercing. A humanoid hit by the bite must pass a DC 12 CON save or contract werewolf lycanthropy.'},
        {name:'Claws',description:'+4 to hit, reach 5 ft., 2d4+2 slashing.'},
      ],
      abilities: [
        {name:'Shapechanger',description:'Can change into a wolf, hybrid, or human. In wolf form its speed is 40 ft. In human form its AC is 11.'},
        {name:'Keen Hearing and Smell',description:'Advantage on Perception checks that use hearing or smell.'},
      ],
    },
    prop('Ironbound Chest', 'ironbound-chest', 'chest'),
    prop('Oak Gate Door', 'oak-gate-door', 'door'),
    prop('Autumn Oak Tree', 'autumn-oak-tree', 'other'),
    prop('Mossy Granite Rock', 'mossy-granite-rock', 'other'),
  ];
}

/** Added after the original workshop batch shipped. */
export function workshopGrick(): CreatureTemplate {
  return {
    ...base, ...appearance('grick'), name: 'Grick', creatureType: 'Medium monstrosity',
    level: 2, maxHp: 27, armorClass: 14, speed: '30 ft., climb 30 ft.', darkvisionFt: 60,
    stats: { STR: 14, DEX: 14, CON: 11, INT: 3, WIS: 14, CHA: 5 },
    resistances: ['nonmagical bludgeoning/piercing/slashing'],
    weapons: [
      { name: 'Tentacles', kind: 'melee', attackBonus: 4, range: '5 ft.', damage: '2d6+2', damageType: 'slashing' },
      { name: 'Beak', kind: 'melee', attackBonus: 4, range: '5 ft.', damage: '1d6+2', damageType: 'piercing' },
    ],
    actions: [
      { name: 'Multiattack', description: 'Attack with Tentacles first. On a hit, the Grick can follow with Beak against that target.' },
      { name: 'Tentacles', description: '+4 to hit, reach 5 ft., 2d6+2 slashing.' },
      { name: 'Beak', description: '+4 to hit, reach 5 ft., 1d6+2 piercing.' },
    ],
    abilities: [
      { name: 'Stone Camouflage', description: 'Advantage on Dexterity (Stealth) checks to hide in rocky terrain.' },
    ],
  };
}
