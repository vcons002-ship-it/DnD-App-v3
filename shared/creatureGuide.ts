import { profBonusForCR } from './combatMath.js';
import { CHALLENGE_RATINGS, crLabel, scaleCreature, validCR } from './creatureScaling.js';
import type { CreatureAbility, Disposition, ObjectKind, SheetAbility, Weapon } from './types.js';

export type CreatorField =
  | 'identity'
  | 'cr'
  | 'defenses'
  | 'abilities'
  | 'senses'
  | 'damage'
  | 'appearance'
  | 'actions'
  | 'object';

export type SizeGuide = {
  name: 'Tiny' | 'Small' | 'Medium' | 'Large' | 'Huge' | 'Gargantuan';
  spaceFt: string;
  hitDie: string;
  summary: string;
};

export const CREATURE_SIZES: readonly SizeGuide[] = [
  { name: 'Tiny', spaceFt: '2.5×2.5 ft', hitDie: 'd4', summary: 'Imps, sprites, rats, animated objects.' },
  { name: 'Small', spaceFt: '5×5 ft', hitDie: 'd6', summary: 'Goblins, kobolds, halflings, gnomes.' },
  { name: 'Medium', spaceFt: '5×5 ft', hitDie: 'd8', summary: 'Most humanoids, skeletons, zombies, wolves.' },
  { name: 'Large', spaceFt: '10×10 ft', hitDie: 'd10', summary: 'Ogres, trolls, owlbears, brown bears, young dragons.' },
  { name: 'Huge', spaceFt: '15×15 ft', hitDie: 'd12', summary: 'Treants, giants, adult dragons.' },
  { name: 'Gargantuan', spaceFt: '20×20+ ft', hitDie: 'd20', summary: 'Ancient dragons, krakens, purple worms.' },
];

export type CreatureTypeGuide = {
  id: string;
  label: string;
  summary: string;
  typicalTraits: string[];
  spellNotes: string;
};

export const CREATURE_TYPES: readonly CreatureTypeGuide[] = [
  {
    id: 'humanoid',
    label: 'Humanoid',
    summary: 'Bipedal peoples with culture and language, wielding crafted armor and weapons.',
    typicalTraits: ['Martial or spellcasting training', 'Tribal/faction tactics (Pack Tactics, Nimble Escape)'],
    spellNotes: 'Targeted by Charm Person, Hold Person, and Dominate Person.',
  },
  {
    id: 'undead',
    label: 'Undead',
    summary: 'Once-living creatures animated by necromantic energy, curses, or dark devotion.',
    typicalTraits: ['Poison & exhaustion immunity', 'Darkvision 60+ ft', 'Undead Fortitude or Life Drain'],
    spellNotes: 'Unaffected by most healing spells; vulnerable to Turn Undead & radiant damage.',
  },
  {
    id: 'beast',
    label: 'Beast',
    summary: 'Natural animals and giant prehistoric fauna driven by instinct rather than malice.',
    typicalTraits: ['Low INT (1–4)', 'Keen Smell/Hearing, Pack Tactics, Charge, or Pounce'],
    spellNotes: 'Affected by Animal Friendship, Speak with Animals, and Beast Sense.',
  },
  {
    id: 'fiend',
    label: 'Fiend',
    summary: 'Evil outsiders from the Lower Planes—devils of order and demons of chaos.',
    typicalTraits: ['Magic Resistance', 'Darkvision 120 ft (Devil’s Sight)', 'Fire/cold/poison defenses'],
    spellNotes: 'Targeted by Protection from Evil and Good, Banishment, and Magic Circle.',
  },
  {
    id: 'dragon',
    label: 'Dragon',
    summary: 'Ancient winged reptiles tied to elemental magic, territorial pride, and hoards.',
    typicalTraits: ['Breath Weapon (Recharge 5–6)', 'Elemental immunity', 'Fly speed & Frightful Presence'],
    spellNotes: 'High saving throws; older dragons often carry Legendary Resistance.',
  },
  {
    id: 'monstrosity',
    label: 'Monstrosity',
    summary: 'Unnatural predators born of curses, magical experiments, or primal chaos (owlbears, mimics).',
    typicalTraits: ['Multiattack with bite/claws', 'Ambush traits like False Appearance or Adhesive'],
    spellNotes: 'Not beasts or humanoids—Hold Person and Animal Friendship do not apply.',
  },
  {
    id: 'giant',
    label: 'Giant',
    summary: 'Towering, ancient humanoids (ogres, trolls, true giants) of immense physical might.',
    typicalTraits: ['High STR & CON, low DEX/INT', 'Greatclub/Rock ranged attacks', 'Regeneration (trolls)'],
    spellNotes: 'Often Large or Huge; strong melee reach and shove power.',
  },
  {
    id: 'construct',
    label: 'Construct',
    summary: 'Animated statues, golems, and automatons forged by magic or artifice.',
    typicalTraits: ['Poison & psychic immunity', 'Unwavering obedience', 'Antimagic or Magic Resistance'],
    spellNotes: 'Immune to charm, exhaustion, frightened, paralyzed, petrified, poisoned.',
  },
  {
    id: 'elemental',
    label: 'Elemental',
    summary: 'Living embodiments of air, earth, fire, or water from the Elemental Planes.',
    typicalTraits: ['Elemental form (pass through gaps / ignite)', 'Nonmagical B/P/S resistance'],
    spellNotes: 'Targeted by Conjure/Banish Elemental effects and Protection from Evil and Good.',
  },
  {
    id: 'fey',
    label: 'Fey',
    summary: 'Magical creatures of the Feywild bound by whim, emotion, bargains, and illusion.',
    typicalTraits: ['Fey Ancestry / charm spells', 'Misty Step or invisibility', 'High CHA or DEX'],
    spellNotes: 'Targeted by Protection from Evil and Good and Banishment.',
  },
  {
    id: 'aberration',
    label: 'Aberration',
    summary: 'Alien entities from the Far Realm or deep beneath the world with bizarre anatomy and psionics.',
    typicalTraits: ['Telepathy, psychic attacks, or mind control', 'Unusual movement or senses'],
    spellNotes: 'Targeted by Protection from Evil and Good.',
  },
  {
    id: 'celestial',
    label: 'Celestial',
    summary: 'Radiant messengers and guardians of the Upper Planes, sworn to justice or mercy.',
    typicalTraits: ['Truesight/darkvision', 'Radiant weapon strikes', 'Healing & Magic Resistance'],
    spellNotes: 'Targeted by Protection from Evil and Good; resistant/immune to radiant.',
  },
  {
    id: 'ooze',
    label: 'Ooze',
    summary: 'Mindless gelatinous horrors and acid-dissolving slimes creeping through dungeons.',
    typicalTraits: ['Amorphous squeeze', 'Blindsight only (no eyes)', 'Very low AC, high HP, Engulf/Corrode'],
    spellNotes: 'Usually immune to blinded, charmed, deafened, exhaustion, frightened, prone.',
  },
  {
    id: 'plant',
    label: 'Plant',
    summary: 'Awakened trees, blights, and fungal colonies rooted in corrupted or ancient groves.',
    typicalTraits: ['False Appearance', 'Fire vulnerability or poison spores', 'Blindsight or tremorsense'],
    spellNotes: 'Affected by Blight (disadvantage/max damage for plants) and Speak with Plants.',
  },
];

export type SubtypeGuide = {
  id: string;
  label: string;
  baseType: string;
  summary: string;
  defaultDarkvisionFt?: number;
  suggestedTags: string[];
};

export const CREATURE_SUBTYPES: readonly SubtypeGuide[] = [
  { id: 'goblinoid', label: 'Goblinoid', baseType: 'humanoid', summary: 'Goblins, hobgoblins, and bugbears: cunning ambushers favoring stealth, nimble disengages, or disciplined formation.', defaultDarkvisionFt: 60, suggestedTags: ['goblinoid'] },
  { id: 'orc', label: 'Orc', baseType: 'humanoid', summary: 'Fierce warriors who rush forward using Aggressive bonus movement and heavy greataxes.', defaultDarkvisionFt: 60, suggestedTags: ['orc'] },
  { id: 'elf', label: 'Elf', baseType: 'humanoid', summary: 'Graceful Fey-touched folk with keen perception and resistance to charm and magical sleep.', defaultDarkvisionFt: 60, suggestedTags: ['elf'] },
  { id: 'drow', label: 'Drow', baseType: 'humanoid', summary: 'Underdark elves wielding hand crossbows, poison, and innate Darkness/Faerie Fire magic.', defaultDarkvisionFt: 120, suggestedTags: ['elf', 'drow'] },
  { id: 'dwarf', label: 'Dwarf', baseType: 'humanoid', summary: 'Stout subterranean artisans resistant to poison, clad in heavy mail and swinging warhammers.', defaultDarkvisionFt: 60, suggestedTags: ['dwarf'] },
  { id: 'human', label: 'Human', baseType: 'humanoid', summary: 'Adaptable mercenaries, cultists, nobles, and mages across every culture and profession.', suggestedTags: ['human'] },
  { id: 'kobold', label: 'Kobold', baseType: 'humanoid', summary: 'Tiny-hearted dragon-worshippers relying on traps, Pack Tactics, and swarming numbers.', defaultDarkvisionFt: 60, suggestedTags: ['reptilian', 'kobold'] },
  { id: 'gnoll', label: 'Gnoll', baseType: 'humanoid', summary: 'Hyena-like raiders driven by abyssal hunger; trigger Rampage bonus bites when dropping foes.', defaultDarkvisionFt: 60, suggestedTags: ['gnoll'] },
  { id: 'tiefling', label: 'Tiefling', baseType: 'humanoid', summary: 'Fiendish-blooded mortals carrying innate fire resistance and infernal spellcasting.', defaultDarkvisionFt: 60, suggestedTags: ['tiefling', 'fire'] },
  { id: 'dragonborn', label: 'Dragonborn', baseType: 'humanoid', summary: 'Draconic warriors bearing elemental breath weapons and matching damage resistance.', suggestedTags: ['dragonborn'] },
  { id: 'gnome', label: 'Gnome', baseType: 'humanoid', summary: 'Clever illusionists and tinkerers with advantage on INT/WIS/CHA saves vs magic.', defaultDarkvisionFt: 60, suggestedTags: ['gnome'] },
  { id: 'halfling', label: 'Halfling', baseType: 'humanoid', summary: 'Nimble, lucky scouts skilled at moving through larger creatures’ spaces.', suggestedTags: ['halfling'] },
  { id: 'lizardfolk', label: 'Lizardfolk', baseType: 'humanoid', summary: 'Coldly pragmatic marsh hunters with natural armor, swim speed, and jaws/shields.', suggestedTags: ['reptilian'] },
  { id: 'devil', label: 'Devil', baseType: 'fiend', summary: 'Lawful tyrants of the Nine Hells bound by contracts, immune to fire/poison, with Devil’s Sight.', defaultDarkvisionFt: 120, suggestedTags: ['fiend', 'devil'] },
  { id: 'demon', label: 'Demon', baseType: 'fiend', summary: 'Chaotic destroyers of the Abyss resistant to cold, fire, lightning, and poison.', defaultDarkvisionFt: 120, suggestedTags: ['fiend', 'demon'] },
  { id: 'shapechanger', label: 'Shapechanger', baseType: 'monstrosity', summary: 'Mimics, doppelgangers, and shifting spies immune to forced form-altering spells like Polymorph.', defaultDarkvisionFt: 60, suggestedTags: ['shapechanger'] },
  { id: 'lycanthrope', label: 'Lycanthrope', baseType: 'humanoid', summary: 'Werewolves and werebears cursed with beast forms and resistance/immunity to non-silvered weapons.', defaultDarkvisionFt: 60, suggestedTags: ['shapechanger', 'lycanthrope'] },
  { id: 'gith', label: 'Gith', baseType: 'humanoid', summary: 'Astral psionic warriors (githyanki/githzerai) with innate Misty Step and psychic blades.', suggestedTags: ['gith', 'psionic'] },
];

// DMG p.274-275 Monster Statistics by Challenge Rating (matches scaling rows in creatureScaling.ts).
const CR_BENCHMARKS: readonly {
  cr: number;
  xp: number;
  ac: number;
  hpMin: number;
  hpMax: number;
  attackBonus: number;
  dprMin: number;
  dprMax: number;
  saveDc: number;
}[] = [
  { cr: 0, xp: 10, ac: 13, hpMin: 1, hpMax: 6, attackBonus: 3, dprMin: 0, dprMax: 1, saveDc: 13 },
  { cr: 0.125, xp: 25, ac: 13, hpMin: 7, hpMax: 35, attackBonus: 3, dprMin: 2, dprMax: 3, saveDc: 13 },
  { cr: 0.25, xp: 50, ac: 13, hpMin: 36, hpMax: 49, attackBonus: 3, dprMin: 4, dprMax: 5, saveDc: 13 },
  { cr: 0.5, xp: 100, ac: 13, hpMin: 50, hpMax: 70, attackBonus: 3, dprMin: 6, dprMax: 8, saveDc: 13 },
  { cr: 1, xp: 200, ac: 13, hpMin: 71, hpMax: 85, attackBonus: 3, dprMin: 9, dprMax: 14, saveDc: 13 },
  { cr: 2, xp: 450, ac: 13, hpMin: 86, hpMax: 100, attackBonus: 3, dprMin: 15, dprMax: 20, saveDc: 13 },
  { cr: 3, xp: 700, ac: 13, hpMin: 101, hpMax: 115, attackBonus: 4, dprMin: 21, dprMax: 26, saveDc: 13 },
  { cr: 4, xp: 1100, ac: 14, hpMin: 116, hpMax: 130, attackBonus: 5, dprMin: 27, dprMax: 32, saveDc: 14 },
  { cr: 5, xp: 1800, ac: 15, hpMin: 131, hpMax: 145, attackBonus: 6, dprMin: 33, dprMax: 38, saveDc: 15 },
  { cr: 6, xp: 2300, ac: 15, hpMin: 146, hpMax: 160, attackBonus: 6, dprMin: 39, dprMax: 44, saveDc: 15 },
  { cr: 7, xp: 2900, ac: 15, hpMin: 161, hpMax: 175, attackBonus: 6, dprMin: 45, dprMax: 50, saveDc: 15 },
  { cr: 8, xp: 3900, ac: 16, hpMin: 176, hpMax: 190, attackBonus: 7, dprMin: 51, dprMax: 56, saveDc: 16 },
  { cr: 9, xp: 5000, ac: 16, hpMin: 191, hpMax: 205, attackBonus: 7, dprMin: 57, dprMax: 62, saveDc: 16 },
  { cr: 10, xp: 5900, ac: 17, hpMin: 206, hpMax: 220, attackBonus: 7, dprMin: 63, dprMax: 68, saveDc: 16 },
  { cr: 11, xp: 7200, ac: 17, hpMin: 221, hpMax: 235, attackBonus: 8, dprMin: 69, dprMax: 74, saveDc: 17 },
  { cr: 12, xp: 8400, ac: 17, hpMin: 236, hpMax: 250, attackBonus: 8, dprMin: 75, dprMax: 80, saveDc: 17 },
  { cr: 13, xp: 10000, ac: 18, hpMin: 251, hpMax: 265, attackBonus: 8, dprMin: 81, dprMax: 86, saveDc: 18 },
  { cr: 14, xp: 11500, ac: 18, hpMin: 266, hpMax: 280, attackBonus: 8, dprMin: 87, dprMax: 92, saveDc: 18 },
  { cr: 15, xp: 13000, ac: 18, hpMin: 281, hpMax: 295, attackBonus: 8, dprMin: 93, dprMax: 98, saveDc: 18 },
  { cr: 16, xp: 15000, ac: 18, hpMin: 296, hpMax: 310, attackBonus: 9, dprMin: 99, dprMax: 104, saveDc: 18 },
  { cr: 17, xp: 18000, ac: 19, hpMin: 311, hpMax: 325, attackBonus: 10, dprMin: 105, dprMax: 110, saveDc: 19 },
  { cr: 18, xp: 20000, ac: 19, hpMin: 326, hpMax: 340, attackBonus: 10, dprMin: 111, dprMax: 116, saveDc: 19 },
  { cr: 19, xp: 22000, ac: 19, hpMin: 341, hpMax: 355, attackBonus: 10, dprMin: 117, dprMax: 122, saveDc: 19 },
  { cr: 20, xp: 25000, ac: 19, hpMin: 356, hpMax: 400, attackBonus: 10, dprMin: 123, dprMax: 140, saveDc: 19 },
  { cr: 21, xp: 33000, ac: 19, hpMin: 401, hpMax: 445, attackBonus: 11, dprMin: 141, dprMax: 158, saveDc: 20 },
  { cr: 22, xp: 41000, ac: 19, hpMin: 446, hpMax: 490, attackBonus: 11, dprMin: 159, dprMax: 176, saveDc: 20 },
  { cr: 23, xp: 50000, ac: 19, hpMin: 491, hpMax: 535, attackBonus: 11, dprMin: 177, dprMax: 194, saveDc: 20 },
  { cr: 24, xp: 62000, ac: 19, hpMin: 536, hpMax: 580, attackBonus: 12, dprMin: 195, dprMax: 212, saveDc: 21 },
  { cr: 25, xp: 75000, ac: 19, hpMin: 581, hpMax: 625, attackBonus: 12, dprMin: 213, dprMax: 230, saveDc: 21 },
  { cr: 26, xp: 90000, ac: 19, hpMin: 626, hpMax: 670, attackBonus: 12, dprMin: 231, dprMax: 248, saveDc: 21 },
  { cr: 27, xp: 105000, ac: 19, hpMin: 671, hpMax: 715, attackBonus: 13, dprMin: 249, dprMax: 266, saveDc: 22 },
  { cr: 28, xp: 120000, ac: 19, hpMin: 716, hpMax: 760, attackBonus: 13, dprMin: 267, dprMax: 284, saveDc: 22 },
  { cr: 29, xp: 135000, ac: 19, hpMin: 761, hpMax: 805, attackBonus: 13, dprMin: 285, dprMax: 302, saveDc: 22 },
  { cr: 30, xp: 155000, ac: 19, hpMin: 806, hpMax: 850, attackBonus: 14, dprMin: 303, dprMax: 320, saveDc: 23 },
];

export type CrGuidance = (typeof CR_BENCHMARKS)[number] & {
  label: string;
  profBonus: number;
  hpMid: number;
  tier: string;
  guidance: string;
};

function tierForCr(cr: number): { tier: string; guidance: string } {
  if (cr <= 0.5) {
    return {
      tier: 'Tier 1 · Minions & Scouts (Party Lvls 1–2)',
      guidance: 'Low HP skirmishers or minions—pair 2–4 together for a balanced level 1–2 encounter.',
    };
  }
  if (cr <= 4) {
    return {
      tier: 'Tier 1 · Local Threats (Party Lvls 1–4)',
      guidance: 'Tough pack leaders or solo hazards for Tier 1 parties; watch action economy with Multiattack.',
    };
  }
  if (cr <= 10) {
    return {
      tier: 'Tier 2 · Heroes of the Realm (Party Lvls 5–10)',
      guidance: 'Mid-tier threats with special traits, flight, spellcasting, or multi-target breath/area attacks.',
    };
  }
  if (cr <= 16) {
    return {
      tier: 'Tier 3 · Masters of the Realm (Party Lvls 11–16)',
      guidance: 'Major bosses often carrying Magic Resistance, immunities, and Legendary actions/saves.',
    };
  }
  return {
    tier: 'Tier 4 · Masters of the World (Party Lvls 17–20)',
    guidance: 'Mythic apex threats expecting high saves, Legendary Resistance, and massive multi-turn damage.',
  };
}

/** Return the closest DMG Challenge Rating benchmark row for `cr`. */
export function crGuidanceFor(cr: number): CrGuidance {
  const numeric = Number.isFinite(cr) ? cr : 1;
  let best = CR_BENCHMARKS[0];
  let bestDiff = Infinity;
  for (const row of CR_BENCHMARKS) {
    const diff = Math.abs(row.cr - numeric);
    if (diff < bestDiff) {
      best = row;
      bestDiff = diff;
    }
  }
  const { tier, guidance } = tierForCr(best.cr);
  return {
    ...best,
    label: CHALLENGE_RATINGS.includes(best.cr) ? crLabel(best.cr) : crLabel(numeric),
    profBonus: profBonusForCR(best.cr),
    hpMid: Math.round((best.hpMin + best.hpMax) / 2),
    tier,
    guidance,
  };
}

export function compareToCrBenchmark(cr: number, hp: number, ac: number): { hpNote: string; acNote: string } {
  const b = crGuidanceFor(cr);
  const hpNote =
    hp < b.hpMin * 0.75
      ? `Glass cannon (${hp} HP vs ${b.hpMin}–${b.hpMax} typical for CR ${b.label}) — hits hard or needs allies.`
      : hp > b.hpMax * 1.25
        ? `Tanky (${hp} HP vs ${b.hpMin}–${b.hpMax} typical for CR ${b.label}) — expect a longer fight.`
        : `On target for CR ${b.label} (${b.hpMin}–${b.hpMax} HP typical).`;
  const acDiff = ac - b.ac;
  const acNote =
    acDiff <= -3
      ? `Low AC (${ac} vs ${b.ac} benchmark) — hits land easily unless paired with high HP.`
      : acDiff >= 3
        ? `Armored (+${acDiff} over ${b.ac} benchmark) — harder to hit; slightly lower HP keeps CR fair.`
        : `Standard AC for CR ${b.label} (~${b.ac} benchmark).`;
  return { hpNote, acNote };
}

export type StatArchetype = {
  id: string;
  label: string;
  summary: string;
  stats: Record<'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA', number>;
};

export const STAT_ARCHETYPES: readonly StatArchetype[] = [
  { id: 'brute', label: 'Brute', summary: 'Heavy melee hitter with high STR/CON and weak mental saves.', stats: { STR: 18, DEX: 10, CON: 16, INT: 6, WIS: 9, CHA: 7 } },
  { id: 'skirmisher', label: 'Skirmisher', summary: 'Agile archer/ambusher with high DEX and good Perception.', stats: { STR: 10, DEX: 16, CON: 12, INT: 10, WIS: 13, CHA: 10 } },
  { id: 'spellcaster', label: 'Spellcaster', summary: 'Arcane or divine caster built around INT/WIS/CHA DCs.', stats: { STR: 8, DEX: 14, CON: 12, INT: 17, WIS: 14, CHA: 12 } },
  { id: 'tank', label: 'Armored Tank', summary: 'Front-line defender built to soak damage and hold chokepoints.', stats: { STR: 16, DEX: 11, CON: 18, INT: 10, WIS: 12, CHA: 10 } },
  { id: 'stealthy', label: 'Lurker / Rogue', summary: 'Sneaky stalker prioritizing DEX stealth, cunning, and sharp senses.', stats: { STR: 9, DEX: 17, CON: 12, INT: 12, WIS: 14, CHA: 13 } },
  { id: 'commoner', label: 'Commoner', summary: 'Baseline NPC villager or beast average (flat 10s).', stats: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 } },
];

export const SPEED_PRESETS: readonly string[] = [
  '30 ft.',
  '40 ft.',
  '20 ft.',
  '30 ft., climb 30 ft.',
  '30 ft., swim 30 ft.',
  '30 ft., fly 60 ft.',
  'fly 40 ft. (hover)',
];

export const COMMON_TRAITS: readonly { name: string; description: string }[] = [
  { name: 'Pack Tactics', description: 'The creature has advantage on an attack roll against a creature if at least one of its allies is within 5 ft. of the target and isn’t incapacitated.' },
  { name: 'Magic Resistance', description: 'The creature has advantage on saving throws against spells and other magical effects.' },
  { name: 'Keen Senses', description: 'Advantage on Wisdom (Perception) checks relying on sight, hearing, or smell.' },
  { name: 'Nimble Escape', description: 'The creature can take the Disengage or Hide action as a bonus action on each of its turns.' },
  { name: 'Spider Climb', description: 'Can climb difficult surfaces, including upside down on ceilings, without needing an ability check.' },
  { name: 'Incorporeal Movement', description: 'Can move through other creatures and objects as if they were difficult terrain (takes 1d10 force damage if it ends its turn inside an object).' },
  { name: 'Regeneration', description: 'Regains 10 HP at the start of its turn unless it took fire or acid damage since its last turn (dies only if it starts its turn at 0 HP).' },
  { name: 'Undead Fortitude', description: 'If damage reduces it to 0 HP, CON save DC 5 + damage taken (unless radiant or critical hit) to drop to 1 HP instead.' },
  { name: 'Sunlight Sensitivity', description: 'Disadvantage on attack rolls and sight Perception checks when it or its target is in direct sunlight.' },
  { name: 'Dark Devotion', description: 'Advantage on saving throws against being charmed or frightened.' },
];

export const OBJECT_KIND_GUIDE: Record<ObjectKind, { label: string; summary: string; tip: string }> = {
  trap: { label: 'Trap', summary: 'Hidden or armed hazard players can detect and disarm via Sleight of Hand vs Lock/Disarm DC.', tip: 'Add an attack/save action so you can Trigger it right from the token!' },
  door: { label: 'Door', summary: 'Interactive door token (Open / Locked) that players within 5 ft can pick or open.', tip: 'Wall doors auto-block vision; standalone door tokens track Locked/Open state.' },
  chest: { label: 'Chest', summary: 'Container that can be Locked (DEX pick vs DC) and hold gold + items in Loot.', tip: 'After placing or in Session view, fill its Loot contents so players can take treasure.' },
  item: { label: 'Item Pile', summary: 'Pickupable world object or treasure drop with Loot contents.', tip: 'Set disposition to Neutral so players see and loot it once visible.' },
  other: { label: 'Interactive Object', summary: 'Generic lever, shrine, brazier, or mechanism with Active/Resolved states and optional loot.', tip: 'Add traits or notes to remind yourself how the mechanism works.' },
};

export const DISPOSITION_GUIDE: Record<Disposition, { label: string; summary: string }> = {
  enemy: { label: 'Enemy (Red)', summary: 'Hostile combatant; HP/AC/saves stay hidden from players.' },
  neutral: { label: 'Neutral (Slate)', summary: 'Bystander, NPC, or interactive object; name & state visible when in sight.' },
  friendly: { label: 'Friendly (Green)', summary: 'Ally, mount, or companion; players can move friendly creature tokens.' },
};

export const FIELD_GUIDES: Record<CreatorField, { title: string; summary: string; tips: string[] }> = {
  identity: {
    title: 'Identity, Race & Creature Type',
    summary: 'Name, Size, Creature Type, and optional Subtype/Race define lore, spell targeting (Hold Person vs monsters), and miniature scale.',
    tips: [
      'Subtype/race goes in parentheses automatically, e.g. "Medium humanoid (goblinoid)".',
      'Pick a subtype on the right to auto-fill lore tags and canonical Darkvision.',
      'Use "Clone & customize" on any SRD/Library creature to build an elite variant fast.',
    ],
  },
  cr: {
    title: 'Challenge Rating & Difficulty',
    summary: 'CR estimates what level party can safely handle one creature and drives monster Proficiency Bonus (+2 to +9) and spell DCs.',
    tips: [
      'A single CR N monster is a medium encounter for a party of four level-N adventurers.',
      'Defensive CR comes from HP + AC + resistances; Offensive CR comes from Attack + Damage/Round.',
      'Real 5e creatures often trade lower HP for higher AC (Hobgoblin) or higher HP for low AC (Ogre).',
    ],
  },
  defenses: {
    title: 'Hit Points & Armor Class',
    summary: 'AC controls how often attacks connect; Max HP sets how many rounds the creature survives focus fire.',
    tips: [
      'Unarmored AC = 10 + DEX mod; Natural Armor is common on beasts, dragons, and fiends.',
      'Resistances effectively double HP against common damage (fire, nonmagical B/P/S) — aim toward the lower half of the CR HP range.',
    ],
  },
  abilities: {
    title: 'Ability Scores & Modifiers',
    summary: 'Scores drive attack/save modifiers, initiative (DEX), perception (WIS), and spellcasting DCs. Modifier = floor((Score − 10) / 2).',
    tips: [
      'Beasts usually have INT 1–4; elite bosses rarely exceed 26–30 in any score.',
      'Use an archetype preset on the right as a starting point, then tune 1–2 standout stats.',
    ],
  },
  senses: {
    title: 'Speed & Senses (Darkvision)',
    summary: 'Controls tactical movement rate (walk, fly, climb, swim) and personal token Darkvision on fog/lighting maps.',
    tips: [
      'Write multiple modes separated by commas: "30 ft., fly 60 ft." or "fly 40 ft. (hover)".',
      'Leave Darkvision blank/0 for normal sight, or set 60 ft / 120 ft for nocturnal, subterranean, or fiendish foes.',
    ],
  },
  damage: {
    title: 'Resistances, Immunities & Vulnerabilities',
    summary: 'App combat automatically halves resisted damage, zeroes immune damage, and doubles vulnerable damage.',
    tips: [
      'Use lowercase canonical names ("fire", "poison", "bludgeoning", "cold", "necrotic").',
      'If a creature both resists and is vulnerable to a type, they cancel cleanly.',
    ],
  },
  appearance: {
    title: 'Token Art, 3D Family & Tinting',
    summary: 'Choose a 2D portrait/emoji AND an optional 3D miniature family, color tint, and appearance tags (cosmetic only—never alters rules).',
    tips: [
      'Leave 3D family on "Automatic" to match a model from name/tags, or pick a specific 3D miniature.',
      'Once created in the session, open it on "This session" to upload custom GLBs or generate new 3D models.',
    ],
  },
  actions: {
    title: 'Attacks, Multiattack & Traits',
    summary: 'Lines formatted like "+5 to hit, reach 5 ft., 1d8+3 slashing." automatically become clickable rollable weapons!',
    tips: [
      'Include "+N to hit" and damage dice ("1d8+3 slashing") so attacks roll directly on click.',
      'Put "(Recharge 5–6)" or "(1/Day)" in the name to track limited-use recharge chips.',
      'Use Traits for passive rules like Pack Tactics, Magic Resistance, or Regeneration.',
    ],
  },
  object: {
    title: 'Interactive Objects & Dispositions',
    summary: 'Switch to Object mode for traps, doors, chests, or loot piles, and choose starting disposition (Enemy / Neutral / Friendly).',
    tips: [
      'Objects default to Neutral disposition so players can interact with them once within 5 ft.',
      'Set Disarm/Lock DC (default 12) for traps, chests, and doors.',
    ],
  },
};

export function parseCreatureTypeParts(raw: string): { size: string; type: string; subtype: string } {
  const cleaned = raw.trim();
  if (!cleaned) return { size: 'Medium', type: 'humanoid', subtype: '' };
  let rest = cleaned;
  let size = '';
  const sizeRe = new RegExp(`^(${CREATURE_SIZES.map((s) => s.name).join('|')})\\b\\s*`, 'i');
  const sm = rest.match(sizeRe);
  if (sm) {
    size = CREATURE_SIZES.find((s) => s.name.toLowerCase() === sm[1].toLowerCase())?.name ?? sm[1];
    rest = rest.slice(sm[0].length).trim();
  }
  let subtype = '';
  const subM = rest.match(/\(([^)]+)\)\s*$/);
  if (subM) {
    subtype = subM[1].trim();
    rest = rest.slice(0, subM.index).trim();
  }
  return { size: size || 'Medium', type: rest.toLowerCase() || 'humanoid', subtype };
}

export function formatCreatureTypeParts(parts: { size: string; type: string; subtype: string }): string {
  const size = parts.size.trim();
  const type = parts.type.trim().toLowerCase();
  const sub = parts.subtype.trim();
  const base = [size, type].filter(Boolean).join(' ');
  return sub ? `${base} (${sub})` : base;
}

export type CreatureLookupConstraints = {
  level?: number;
  size?: string;
  creatureType?: string;
  subtype?: string;
};

const SUBTYPE_TITLE_ALIASES: ReadonlyArray<readonly [string, RegExp]> = [
  ['goblinoid', /\b(goblinoid|goblin|goblins|hobgoblin|hobgoblins|bugbear|bugbears)\b/i],
  ['orc', /\b(orc|orcs|half-orc|half-orcs)\b/i],
  ['elf', /\b(elf|elves|elven|high elf|wood elf|half-elf)\b/i],
  ['drow', /\b(drow)\b/i],
  ['dwarf', /\b(dwarf|dwarves|dwarven)\b/i],
  ['human', /\b(human|humans)\b/i],
  ['kobold', /\b(kobold|kobolds)\b/i],
  ['gnoll', /\b(gnoll|gnolls)\b/i],
  ['tiefling', /\b(tiefling|tieflings)\b/i],
  ['dragonborn', /\b(dragonborn)\b/i],
  ['gnome', /\b(gnome|gnomes)\b/i],
  ['halfling', /\b(halfling|halflings)\b/i],
  ['lizardfolk', /\b(lizardfolk)\b/i],
  ['devil', /\b(devil|devils)\b/i],
  ['demon', /\b(demon|demons)\b/i],
  ['shapechanger', /\b(shapechanger|doppelganger|mimic)\b/i],
  ['lycanthrope', /\b(lycanthrope|werewolf|werewolves|werebear|wererat|weretiger|wereboar)\b/i],
  ['gith', /\b(gith|githyanki|githzerai)\b/i],
];

function parseExplicitCrFromTitle(title: string): number | undefined {
  const m = title.match(/\b(?:cr|challenge(?:\s+rating)?)\s*(\d+\s*\/\s*\d+|\d+(?:\.\d+)?)\b/i);
  if (!m) return undefined;
  const raw = m[1].replace(/\s+/g, '');
  let num: number;
  if (raw.includes('/')) {
    const [a, b] = raw.split('/').map(Number);
    num = b ? a / b : NaN;
  } else {
    num = Number(raw);
  }
  return Number.isFinite(num) && validCR(num) ? num : undefined;
}

function parseExplicitSizeFromTitle(title: string): string | undefined {
  const re = new RegExp(`\\b(${CREATURE_SIZES.map((s) => s.name).join('|')})\\b`, 'i');
  const m = title.match(re);
  if (!m) return undefined;
  return CREATURE_SIZES.find((s) => s.name.toLowerCase() === m[1].toLowerCase())?.name;
}

function parseExplicitTypeFromTitle(title: string): string | undefined {
  const re = new RegExp(`\\b(${CREATURE_TYPES.map((t) => t.id).join('|')})\\b`, 'i');
  const m = title.match(re);
  return m ? m[1].toLowerCase() : undefined;
}

function parseExplicitSubtypesFromTitle(title: string): string[] {
  const found: string[] = [];
  for (const [id, re] of SUBTYPE_TITLE_ALIASES) {
    if (re.test(title)) found.push(id);
  }
  return found;
}

/** Validate and normalize raw constraint payloads from API requests. */
export function sanitizeCreatureLookupConstraints(raw: unknown): CreatureLookupConstraints | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: CreatureLookupConstraints = {};
  if (obj.level !== undefined && obj.level !== null && obj.level !== '') {
    const n = Number(obj.level);
    if (Number.isFinite(n) && validCR(n)) out.level = n;
  }
  if (typeof obj.size === 'string' && obj.size.trim()) {
    const matched = CREATURE_SIZES.find((s) => s.name.toLowerCase() === obj.size!.toString().trim().toLowerCase());
    if (matched) out.size = matched.name;
  }
  if (typeof obj.creatureType === 'string' && obj.creatureType.trim()) {
    out.creatureType = obj.creatureType.trim().toLowerCase();
  }
  if (typeof obj.subtype === 'string' && obj.subtype.trim()) {
    out.subtype = obj.subtype.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Keep DM-specified constraints unless the creature title/description explicitly
 * specifies a different value for that field (e.g. "Huge undead goblin, CR 5").
 */
export function resolveCreatureLookupConstraints(
  title: string,
  constraints?: CreatureLookupConstraints,
): CreatureLookupConstraints {
  if (!constraints) return {};
  const out: CreatureLookupConstraints = {};
  const q = title.trim();

  if (constraints.level !== undefined && validCR(constraints.level)) {
    const explicitCr = parseExplicitCrFromTitle(q);
    if (explicitCr === undefined || explicitCr === constraints.level) {
      out.level = constraints.level;
    }
  }
  if (constraints.size?.trim()) {
    const explicitSize = parseExplicitSizeFromTitle(q);
    if (!explicitSize || explicitSize.toLowerCase() === constraints.size.trim().toLowerCase()) {
      const canonical = CREATURE_SIZES.find((s) => s.name.toLowerCase() === constraints.size!.trim().toLowerCase());
      out.size = canonical ? canonical.name : constraints.size.trim();
    }
  }
  if (constraints.creatureType?.trim()) {
    const explicitType = parseExplicitTypeFromTitle(q);
    const wanted = constraints.creatureType.trim().toLowerCase();
    if (!explicitType || explicitType === wanted) {
      out.creatureType = wanted;
    }
  }
  if (constraints.subtype?.trim()) {
    const wanted = constraints.subtype.trim();
    const wantedLower = wanted.toLowerCase();
    const explicitSubtypes = parseExplicitSubtypesFromTitle(q);
    const titleMentionsWanted =
      explicitSubtypes.includes(wantedLower) ||
      new RegExp(`\\b${wantedLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(q);
    if (explicitSubtypes.length === 0 || titleMentionsWanted) {
      out.subtype = wanted;
    }
  }
  return out;
}

/** Check whether an existing Library/SRD template already satisfies every effective DM constraint. */
export function templateMatchesConstraints(
  template: { level?: number; creatureType?: string },
  effective: CreatureLookupConstraints,
): boolean {
  if (effective.level !== undefined && template.level !== effective.level) return false;
  if (effective.size || effective.creatureType || effective.subtype) {
    const parts = parseCreatureTypeParts(template.creatureType || '');
    if (effective.size && parts.size.toLowerCase() !== effective.size.toLowerCase()) return false;
    if (effective.creatureType && parts.type.toLowerCase() !== effective.creatureType.toLowerCase()) return false;
    if (effective.subtype && parts.subtype.toLowerCase() !== effective.subtype.toLowerCase()) return false;
  }
  return true;
}

/** Enforce effective size, creatureType, and subtype on a creatureType string without losing unspecified parts. */
export function applyConstraintsToCreatureType(
  rawCreatureType: string,
  effective: CreatureLookupConstraints,
): string {
  if (!effective.size && !effective.creatureType && !effective.subtype) return rawCreatureType;
  const parts = parseCreatureTypeParts(rawCreatureType || '');
  return formatCreatureTypeParts({
    size: effective.size ?? parts.size,
    type: effective.creatureType ?? parts.type,
    subtype: effective.subtype ?? parts.subtype,
  });
}

const STAT_KEYS = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const;

/** Suggest CR-appropriate ability scores while preserving the creature's type/archetype emphasis. */
export function suggestStatsForCr(
  cr: number,
  opts?: { baseType?: string; currentStats?: Record<string, number> },
): Record<string, number> {
  const b = crGuidanceFor(cr);
  const baseType = (opts?.baseType ?? '').trim().toLowerCase();
  const primaryMod =
    cr <= 0
      ? 0
      : Math.min(10, Math.max(1, Math.round(b.attackBonus - b.profBonus + (cr >= 5 ? 0.5 : 0))));
  const primaryScore = Math.min(30, Math.max(10, 10 + primaryMod * 2));
  const conScore = Math.min(30, Math.max(10, primaryScore - (cr >= 4 ? 2 : 0)));
  const secondaryScore = Math.min(26, Math.max(10, 10 + Math.max(0, primaryMod - 1) * 2));
  const mentalBase = Math.min(22, Math.max(10, 10 + Math.floor(Math.max(0, cr) / 6) * 2));

  // Detect whether current stats lean DEX or mental (e.g. from an archetype preset).
  const cur = opts?.currentStats;
  const curPrimary = cur
    ? STAT_KEYS.reduce((best, k) => ((cur[k] ?? 10) > (cur[best] ?? 10) ? k : best), 'STR' as (typeof STAT_KEYS)[number])
    : 'STR';
  const hasCustomEmphasis = cur && (cur[curPrimary] ?? 10) >= 14;

  const isCasterType = baseType === 'fey' || baseType === 'celestial' || baseType === 'aberration';
  const isLowIntType = baseType === 'beast' || baseType === 'ooze' || baseType === 'plant';

  let str = primaryScore;
  let dex = secondaryScore;
  let con = conScore;
  let int = isLowIntType ? Math.min(4, cur?.INT ?? 3) : mentalBase;
  let wis = Math.min(24, Math.max(10, mentalBase + (baseType === 'beast' ? 2 : 0)));
  let cha = isLowIntType ? Math.min(6, cur?.CHA ?? 5) : mentalBase;

  if (hasCustomEmphasis && curPrimary === 'DEX') {
    dex = primaryScore;
    str = Math.min(secondaryScore, 14);
  } else if (hasCustomEmphasis && (curPrimary === 'INT' || curPrimary === 'WIS' || curPrimary === 'CHA')) {
    str = Math.min(12, secondaryScore);
    dex = secondaryScore;
    if (curPrimary === 'INT') int = primaryScore;
    else if (curPrimary === 'WIS') wis = primaryScore;
    else cha = primaryScore;
  } else if (isCasterType) {
    str = Math.min(14, secondaryScore);
    dex = secondaryScore;
    cha = primaryScore;
    wis = Math.max(wis, secondaryScore);
  }

  return { STR: str, DEX: dex, CON: con, INT: int, WIS: wis, CHA: cha };
}

function formatDamageDiceForTarget(targetAvg: number, mod: number, cr: number): string {
  const safeAvg = Math.max(1, targetAvg);
  if (safeAvg <= 2) return String(Math.max(1, Math.round(safeAvg)));
  const sides = cr >= 11 ? 10 : cr >= 1 ? 8 : 6;
  const dieAvg = (sides + 1) / 2;
  const diceBudget = Math.max(dieAvg, safeAvg - mod);
  const count = Math.max(1, Math.min(12, Math.round(diceBudget / dieAvg)));
  const bonus = Math.round(safeAvg - count * dieAvg);
  if (bonus > 0) return `${count}d${sides}+${bonus}`;
  if (bonus < 0) return `${count}d${sides}${bonus}`;
  return `${count}d${sides}`;
}

export type SuggestedCrAttack = {
  attackCount: number;
  attackName: string;
  damageType: string;
  attackBonus: number;
  damageExpr: string;
  actions: CreatureAbility[];
};

/** Build a ready-to-roll CR-matched signature attack (plus Multiattack for CR 3+). */
export function suggestAttackForCr(
  cr: number,
  opts?: { baseType?: string; stats?: Record<string, number> },
): SuggestedCrAttack {
  const b = crGuidanceFor(cr);
  const baseType = (opts?.baseType ?? '').trim().toLowerCase();
  const dprMid = Math.max(1, Math.round((b.dprMin + b.dprMax) / 2));
  const attackCount = cr >= 11 ? 3 : cr >= 3 ? 2 : 1;
  const perHit = Math.max(1, Math.round(dprMid / attackCount));
  const stats = opts?.stats;
  const physMod = stats
    ? Math.max(Math.floor(((stats.STR ?? 10) - 10) / 2), Math.floor(((stats.DEX ?? 10) - 10) / 2))
    : Math.max(0, b.attackBonus - b.profBonus);
  const damageExpr = formatDamageDiceForTarget(perHit, physMod, cr);

  const [attackName, damageType] =
    baseType === 'beast' || baseType === 'dragon' || baseType === 'monstrosity'
      ? ['Bite', 'piercing']
      : baseType === 'ooze'
        ? ['Pseudopod', 'acid']
        : baseType === 'giant' || baseType === 'construct' || baseType === 'elemental' || baseType === 'plant'
          ? ['Slam', 'bludgeoning']
          : baseType === 'undead' || baseType === 'fiend'
            ? ['Claw', 'slashing']
            : baseType === 'celestial'
              ? ['Radiant Blade', 'radiant']
              : baseType === 'aberration' || baseType === 'fey'
                ? ['Arcane Strike', 'psychic']
                : ['Longsword', 'slashing'];

  const hitAction: CreatureAbility = {
    name: attackName,
    description: `+${b.attackBonus} to hit, reach 5 ft., ${damageExpr} ${damageType} damage.`,
  };
  const actions: CreatureAbility[] =
    attackCount >= 2
      ? [
          {
            name: 'Multiattack',
            description: `The creature makes ${attackCount} ${attackName} attacks.`,
          },
          hitAction,
        ]
      : [hitAction];

  return {
    attackCount,
    attackName,
    damageType,
    attackBonus: b.attackBonus,
    damageExpr,
    actions,
  };
}

/**
 * Non-AI CR auto-matcher: aligns HP, AC, ability scores, and attacks/actions
 * to the DMG benchmark for `targetCr`.
 */
export function matchCreatureDraftToCr(
  targetCr: number,
  current: {
    level?: number;
    maxHp: number;
    armorClass: number;
    baseType?: string;
    stats: Record<string, number>;
    weapons: Weapon[];
    actions: CreatureAbility[];
    abilities: CreatureAbility[];
    sheetAbilities: SheetAbility[];
  },
): {
  maxHp: number;
  armorClass: number;
  stats: Record<string, number>;
  weapons: Weapon[];
  actions: CreatureAbility[];
  abilities: CreatureAbility[];
  sheetAbilities: SheetAbility[];
} {
  const b = crGuidanceFor(targetCr);
  const nextStats = suggestStatsForCr(targetCr, {
    baseType: current.baseType,
    currentStats: current.stats,
  });

  const hasExistingAttacks =
    current.weapons.length > 0 || current.actions.some((a) => a.name.trim() || a.description.trim());

  if (!hasExistingAttacks) {
    const suggested = suggestAttackForCr(targetCr, {
      baseType: current.baseType,
      stats: nextStats,
    });
    return {
      maxHp: b.hpMid,
      armorClass: b.ac,
      stats: nextStats,
      weapons: [],
      actions: suggested.actions,
      abilities: current.abilities,
      sheetAbilities: current.sheetAbilities,
    };
  }

  // Scale existing weapons/actions/sheetAbilities when transitioning from a known CR,
  // or refresh attack bonuses & save DCs directly to the target CR benchmark.
  if (current.level !== undefined && validCR(current.level) && current.level !== targetCr && validCR(targetCr)) {
    const scaled = scaleCreature(
      {
        level: current.level,
        maxHp: current.maxHp,
        armorClass: current.armorClass,
        stats: current.stats,
        weapons: current.weapons,
        actions: current.actions,
        abilities: current.abilities,
        sheetAbilities: current.sheetAbilities,
      },
      targetCr,
    );
    return {
      maxHp: b.hpMid,
      armorClass: b.ac,
      stats: nextStats,
      weapons: scaled.weapons,
      actions: scaled.actions,
      abilities: scaled.abilities,
      sheetAbilities: scaled.sheetAbilities,
    };
  }

  // Same CR (or previously blank CR) with existing actions/weapons: retarget hit bonus & save DC.
  const retargetText = (desc: string) =>
    desc
      .replace(/([+-]\d+)\s+to hit/gi, `+${b.attackBonus} to hit`)
      .replace(/\bDC\s+(\d+)/gi, `DC ${b.saveDc}`);
  return {
    maxHp: b.hpMid,
    armorClass: b.ac,
    stats: nextStats,
    weapons: current.weapons.map((w) => ({ ...w, attackBonus: b.attackBonus })),
    actions: current.actions.map((a) => ({
      ...a,
      description: retargetText(a.description),
      roll: a.roll
        ? {
            ...a.roll,
            ...(a.roll.kind === 'attack' ? { attackBonus: b.attackBonus } : {}),
            ...(a.roll.kind === 'save' ? { dc: b.saveDc } : {}),
          }
        : undefined,
    })),
    abilities: current.abilities,
    sheetAbilities: current.sheetAbilities.map((s) => ({
      ...s,
      description: retargetText(s.description),
      roll: s.roll
        ? {
            ...s.roll,
            ...(s.roll.kind === 'attack' ? { attackBonus: b.attackBonus } : {}),
            ...(s.roll.kind === 'save' ? { dc: b.saveDc } : {}),
          }
        : undefined,
    })),
  };
}
