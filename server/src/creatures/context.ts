import { retrieve, type Chunk } from '../assistant/corpus.js';
import { rulebookInfo } from '../assistant/rulebook.js';
import { searchLibraryCreatures } from '../library.js';
import { allSrd } from './srd.js';
import { parseCreatureTypeParts } from '../../../shared/creatureGuide.js';
import { crLabel } from '../../../shared/creatureScaling.js';
import type { CreatureTemplate } from '../../../shared/types.js';

export type CreatureContextQuery = {
  name?: string;
  creatureType?: string;
  cr?: number;
  tags?: string[];
  field?: string;
  q?: string;
};

export type SimilarCreature = {
  creature: CreatureTemplate;
  score: number;
  reasons: string[];
};

export type CreatureContextResponse = {
  rulebookLoaded: boolean;
  rulebookName: string | null;
  lore: Chunk[];
  similar: SimilarCreature[];
};

const FIELD_KEYWORDS: Record<string, string> = {
  identity: 'creature type size humanoid monster race',
  cr: 'challenge rating proficiency bonus armor class',
  defenses: 'armor class hit points temporary hit points',
  abilities: 'six abilities modifiers saving throws',
  senses: 'darkvision hidden unseen obscurement speed movement',
  damage: 'damage resistance immunity vulnerability',
  appearance: 'creature size weapon reach properties',
  actions: 'making an attack critical hits weapon properties spell save',
  object: 'ability checks skills difficulty class trap lock',
};

function queryWords(raw?: string): string[] {
  return (raw ?? '')
    .toLowerCase()
    .split(/[^a-z0-9']+/)
    .filter((w) => w.length >= 3);
}

function scoreCandidate(
  candidate: CreatureTemplate,
  query: CreatureContextQuery,
  wantedParts: { size: string; type: string; subtype: string },
  wantedWords: string[],
  wantedTags: Set<string>,
): { score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];

  const candName = candidate.name.trim().toLowerCase();
  const wantedName = (query.name ?? '').trim().toLowerCase();
  const candParts = parseCreatureTypeParts(candidate.creatureType ?? '');

  if (wantedName && candName === wantedName) {
    score += 14;
    reasons.push('Exact name match');
  } else if (wantedWords.length > 0) {
    let wordHits = 0;
    for (const w of wantedWords) {
      if (candName.includes(w)) wordHits++;
    }
    if (wordHits > 0) {
      score += Math.min(12, wordHits * 6);
      reasons.push('Similar name');
    }
  }

  if (wantedParts.type && candParts.type === wantedParts.type) {
    score += 7;
    reasons.push(`Same type: ${candParts.type}`);
  }
  if (wantedParts.subtype && candParts.subtype.toLowerCase().includes(wantedParts.subtype.toLowerCase())) {
    score += 8;
    reasons.push(`Same subtype: ${candParts.subtype}`);
  }
  if (query.creatureType?.trim() && wantedParts.size && candParts.size === wantedParts.size) {
    score += 2;
  }

  const traitHaystack = [
    ...(candidate.visualTags ?? []),
    ...(candidate.resistances ?? []),
    ...(candidate.immunities ?? []),
    ...(candidate.weaknesses ?? []),
    ...candidate.abilities.map((a) => `${a.name} ${a.description}`),
    ...candidate.actions.map((a) => `${a.name} ${a.description}`),
    candidate.creatureType ?? '',
  ]
    .join(' ')
    .toLowerCase();

  let tagHits = 0;
  for (const t of wantedTags) {
    if (t.length >= 2 && traitHaystack.includes(t)) tagHits++;
  }
  if (tagHits > 0) {
    score += Math.min(9, tagHits * 3);
    reasons.push('Matching traits/tags');
  }

  if (query.cr !== undefined && Number.isFinite(query.cr) && candidate.level !== undefined) {
    const diff = Math.abs(candidate.level - query.cr);
    if (diff === 0) {
      score += 5;
      reasons.push(`CR ${crLabel(candidate.level)}`);
    } else if (diff <= 1) {
      score += 3;
      reasons.push(`Near CR ${crLabel(candidate.level)}`);
    } else if (diff <= 2) {
      score += 1;
    }
  }

  return { score, reasons };
}

/**
 * Retrieve D&D rulebook/SRD excerpts and rank similar creatures from the
 * DM's saved library + bundled SRD bestiary for the live Token Creator sidebar.
 */
export function getCreatureBuilderContext(query: CreatureContextQuery): CreatureContextResponse {
  const book = rulebookInfo();
  const fieldKeywords = (query.field && FIELD_KEYWORDS[query.field]) || '';
  const searchParts = query.q?.trim()
    ? [query.q.trim()]
    : [query.name?.trim(), query.creatureType?.trim(), ...(query.tags ?? []), fieldKeywords].filter(Boolean);
  const searchText = searchParts.join(' ').trim() || 'abilities armor class challenge rating';
  const lore = retrieve(searchText, 6);

  // Deduplicate Saved Library + SRD, keeping library entries as authoritative.
  const byName = new Map<string, CreatureTemplate>();
  for (const c of searchLibraryCreatures('', 1000)) {
    byName.set(c.name.trim().toLowerCase(), c);
  }
  for (const c of allSrd()) {
    const key = c.name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, c);
  }
  const pool = [...byName.values()];

  const hasSpecificType = !!(query.creatureType && query.creatureType.trim());
  const wantedParts = hasSpecificType
    ? parseCreatureTypeParts(query.creatureType!)
    : { size: '', type: '', subtype: '' };
  const wantedWords = [...new Set([...queryWords(query.name), ...queryWords(query.q)])];
  const wantedTags = new Set([
    ...(query.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
    ...queryWords(query.q),
  ]);

  const hasFilters =
    wantedWords.length > 0 ||
    hasSpecificType ||
    wantedTags.size > 0 ||
    (query.cr !== undefined && Number.isFinite(query.cr));

  const similar: SimilarCreature[] = hasFilters
    ? pool
        .map((creature) => {
          const { score, reasons } = scoreCandidate(creature, query, wantedParts, wantedWords, wantedTags);
          return { creature, score, reasons };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.creature.name.localeCompare(b.creature.name))
        .slice(0, 6)
    : pool
        .slice()
        .sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name))
        .slice(0, 6)
        .map((creature) => ({
          creature,
          score: 1,
          reasons: [creature.level !== undefined ? `CR ${crLabel(creature.level)}` : 'Example template'],
        }));

  return {
    rulebookLoaded: !!book,
    rulebookName: book?.name ?? null,
    lore,
    similar,
  };
}
