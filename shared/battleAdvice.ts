import type { BattleDraft } from './battlePlanner.js';

export type BattleAdjustment = 'any' | 'cr';
type CombatProfile = { cr: number; hp: number; ac: number; attack?: BattleDraft['enemies'][number]['attack'] };

export type BattleAdviceOption = {
  changes: string[];
  enemies: BattleDraft['enemies'];
  xp: number;
  rating: string;
  alerts: string[];
  crChange?: { groupIndex: number; name: string; count: number; before: CombatProfile; after: CombatProfile };
  mapApplication?: { creatureNames: string[] };
  explanation?: string;
};

export type BattleAdvice = {
  source: 'map' | 'draft';
  mapName?: string;
  aiUsed: boolean;
  currentXp: number;
  targetXp: number;
  options: BattleAdviceOption[];
  mapRevision?: string;
  mapRoster?: Pick<BattleDraft, 'partyIds' | 'enemies' | 'allies'>;
};
