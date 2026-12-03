import { useEffect, useState } from 'react';
import {
  CREATURE_SIZES,
  CREATURE_SUBTYPES,
  CREATURE_TYPES,
  OBJECT_KIND_GUIDE,
  crGuidanceFor,
  formatCreatureTypeParts,
  matchCreatureDraftToCr,
  parseCreatureTypeParts,
  suggestAttackForCr,
  type CreatureLookupConstraints,
  type CreatorField,
} from '../../../shared/creatureGuide';
import { CHALLENGE_RATINGS, crLabel, type CreatureBaseline } from '../../../shared/creatureScaling';
import { DAMAGE_TYPES } from '../../../shared/damage';
import { MONSTER_COLORS, monsterTint, normalizeVisualTags, resolveMonsterModelType } from '../../../shared/monsterAppearance';
import type {
  CreatureAbility,
  CreatureTemplate,
  Disposition,
  Monster,
  MonsterCreatePayload,
  ObjectKind,
  SheetAbility,
  Weapon,
} from '../../../shared/types';
import { apiFetch } from '../lib/api';
import { miniatureFamilies, resolveMiniature, useMiniatureCatalog } from '../lib/miniatures';
import { useStore } from '../state/socket';
import { IconTools } from './IconTools';
import { NumberInput } from './NumberInput';

const ABILITIES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const;
const OBJECT_KINDS: ObjectKind[] = ['trap', 'door', 'chest', 'item', 'other'];

export type CreatureDraft = {
  kind: 'creature' | 'object';
  objectKind: ObjectKind;
  objectDc: number;
  name: string;
  size: string;
  baseType: string;
  subtype: string;
  disposition: Disposition;
  level: number | undefined;
  maxHp: number;
  armorClass: number;
  speed: string;
  darkvisionFt?: number;
  stats: Record<string, number>;
  resistances: string[];
  immunities: string[];
  weaknesses: string[];
  icon: string;
  modelType: string;
  modelColor: string;
  visualTags: string[];
  actions: CreatureAbility[];
  abilities: CreatureAbility[];
  weapons: Weapon[];
  sheetAbilities: SheetAbility[];
  crBaseline?: CreatureBaseline;
  source: 'srd' | 'gemini' | 'manual';
  saveToLibrary: boolean;
};

type NaturalAttackHit = {
  name: string;
  kind: 'melee' | 'ranged';
  damage: string;
  damageType: string;
  range?: string;
};

export function createDefaultDraft(): CreatureDraft {
  return {
    kind: 'creature',
    objectKind: 'chest',
    objectDc: 12,
    name: '',
    size: '',
    baseType: '',
    subtype: '',
    disposition: 'enemy',
    level: undefined,
    maxHp: 32,
    armorClass: 13,
    speed: '30 ft.',
    darkvisionFt: undefined,
    stats: { STR: 12, DEX: 12, CON: 12, INT: 10, WIS: 10, CHA: 10 },
    resistances: [],
    immunities: [],
    weaknesses: [],
    icon: '',
    modelType: '',
    modelColor: '',
    visualTags: [],
    actions: [],
    abilities: [],
    weapons: [],
    sheetAbilities: [],
    crBaseline: undefined,
    source: 'manual',
    saveToLibrary: false,
  };
}

export function draftFromTemplate(t: CreatureTemplate | Monster): CreatureDraft {
  const parts = parseCreatureTypeParts(t.creatureType || '');
  const isObject = !!t.objectKind;
  return {
    kind: isObject ? 'object' : 'creature',
    objectKind: t.objectKind ?? 'chest',
    objectDc: t.objectDc ?? 12,
    name: t.name,
    size: parts.size,
    baseType: parts.type,
    subtype: parts.subtype,
    disposition: 'disposition' in t ? t.disposition : isObject ? 'neutral' : 'enemy',
    level: t.level ?? 1,
    maxHp: Math.max(1, t.maxHp || 1),
    armorClass: t.armorClass ?? 10,
    speed: t.speed || '30 ft.',
    darkvisionFt: t.darkvisionFt,
    stats: {
      STR: t.stats?.STR ?? 10,
      DEX: t.stats?.DEX ?? 10,
      CON: t.stats?.CON ?? 10,
      INT: t.stats?.INT ?? 10,
      WIS: t.stats?.WIS ?? 10,
      CHA: t.stats?.CHA ?? 10,
    },
    resistances: [...(t.resistances ?? [])],
    immunities: [...(t.immunities ?? [])],
    weaknesses: [...(t.weaknesses ?? [])],
    icon: t.icon ?? '',
    modelType: t.modelType ?? '',
    modelColor: t.modelColor ?? '',
    visualTags: [...(t.visualTags ?? [])],
    actions: (t.actions ?? []).map((a) => ({ ...a })),
    abilities: (t.abilities ?? []).map((a) => ({ ...a })),
    weapons: (t.weapons ?? []).map((w) => ({ ...w })),
    sheetAbilities: (t.sheetAbilities ?? []).map((s) => ({ ...s })),
    crBaseline: t.crBaseline ? structuredClone(t.crBaseline) : undefined,
    source: t.source === 'library' ? 'manual' : t.source,
    saveToLibrary: false,
  };
}

export function payloadFromDraft(draft: CreatureDraft): MonsterCreatePayload {
  const isObject = draft.kind === 'object';
  const fallbackName = isObject
    ? OBJECT_KIND_GUIDE[draft.objectKind].label
    : 'Custom Creature';
  const name = draft.name.trim() || fallbackName;
  const creatureType = isObject
    ? draft.objectKind
    : formatCreatureTypeParts({
        size: draft.size || 'Medium',
        type: draft.baseType || 'humanoid',
        subtype: draft.subtype,
      });

  return {
    name,
    maxHp: Math.max(1, draft.maxHp || 1),
    creatureType,
    disposition: draft.disposition,
    ...(isObject
      ? {
          objectKind: draft.objectKind,
          objectDc: Math.max(1, draft.objectDc || 12),
        }
      : {
          level: draft.level ?? 1,
          armorClass: Math.max(0, draft.armorClass || 0),
          speed: draft.speed.trim() || '30 ft.',
          ...(draft.darkvisionFt && draft.darkvisionFt > 0
            ? { darkvisionFt: draft.darkvisionFt }
            : {}),
          stats: { ...draft.stats },
          resistances: [...draft.resistances],
          immunities: [...draft.immunities],
          weaknesses: [...draft.weaknesses],
          modelType: draft.modelType || undefined,
          modelColor: draft.modelColor || undefined,
          visualTags: draft.visualTags.length ? [...draft.visualTags] : undefined,
        }),
    actions: draft.actions.filter((a) => a.name.trim()),
    abilities: draft.abilities.filter((a) => a.name.trim()),
    weapons: draft.weapons,
    sheetAbilities: draft.sheetAbilities,
    crBaseline: draft.crBaseline,
    icon: draft.icon || undefined,
    source: draft.source,
  };
}

const fmtMod = (score: number) => {
  const m = Math.floor((score - 10) / 2);
  return `${m >= 0 ? '+' : ''}${m}`;
};

const parseDamageCsv = (raw: string): string[] =>
  raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

type Props = {
  draft: CreatureDraft;
  onChange: (updater: (prev: CreatureDraft) => CreatureDraft) => void;
  onFocusField: (field: CreatorField) => void;
  aiAvailable: boolean;
  onSubmit: (placeOnMap: boolean) => void;
  onReset: () => void;
  canPlace: boolean;
  busy?: boolean;
};

export function CreatureCreator({
  draft,
  onChange,
  onFocusField,
  aiAvailable,
  onSubmit,
  onReset,
  canPlace,
  busy = false,
}: Props) {
  const notify = useStore((s) => s.notify);
  const setGlobalAiBusy = useStore((s) => s.setAiBusy);
  useMiniatureCatalog();
  const families = miniatureFamilies();

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFields, setAiFields] = useState<ReadonlySet<string>>(() => new Set());
  const [editedFields, setEditedFields] = useState<ReadonlySet<string>>(() => new Set());
  const [tagsInput, setTagsInput] = useState(draft.visualTags.join(', '));
  const [resInput, setResInput] = useState(draft.resistances.join(', '));
  const [immInput, setImmInput] = useState(draft.immunities.join(', '));
  const [vulnInput, setVulnInput] = useState(draft.weaknesses.join(', '));
  const [attackPickerOpen, setAttackPickerOpen] = useState(false);
  const [attackQuery, setAttackQuery] = useState('');
  const [naturalAttacks, setNaturalAttacks] = useState<NaturalAttackHit[]>([]);

  const markEdited = (...keys: string[]) => {
    setEditedFields((prev) => {
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
    setAiFields((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set(prev);
      for (const k of keys) {
        if (next.delete(k)) changed = true;
      }
      return changed ? next : prev;
    });
  };

  const fieldClass = (key: string, unfilled: boolean): string => {
    if (aiFields.has(key)) return 'creator-field-ai';
    if (unfilled && !editedFields.has(key) && draft.source === 'manual') return 'creator-field-unfilled';
    return '';
  };

  const handleReset = () => {
    setAiPrompt('');
    setAiFields(new Set());
    setEditedFields(new Set());
    onReset();
  };

  useEffect(() => {
    setTagsInput(draft.visualTags.join(', '));
  }, [draft.visualTags]);
  useEffect(() => {
    setResInput(draft.resistances.join(', '));
  }, [draft.resistances]);
  useEffect(() => {
    setImmInput(draft.immunities.join(', '));
  }, [draft.immunities]);
  useEffect(() => {
    setVulnInput(draft.weaknesses.join(', '));
  }, [draft.weaknesses]);

  useEffect(() => {
    if (!attackPickerOpen) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/attacks?q=${encodeURIComponent(attackQuery)}`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        setNaturalAttacks(Array.isArray(data.results) ? data.results : []);
      } catch {
        if (!cancelled) setNaturalAttacks([]);
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [attackPickerOpen, attackQuery]);

  const fillFromAiOrSrd = async () => {
    const q = (aiPrompt || draft.name).trim();
    if (!q || aiLoading) return;
    setAiLoading(true);
    setGlobalAiBusy(true);
    notify(`✨ Looking up "${q}"…`);
    const constraints: CreatureLookupConstraints = {};
    if (draft.kind === 'creature') {
      if (draft.level !== undefined) constraints.level = draft.level;
      if (draft.size.trim()) constraints.size = draft.size.trim();
      if (draft.baseType.trim()) constraints.creatureType = draft.baseType.trim();
      if (draft.subtype.trim()) constraints.subtype = draft.subtype.trim();
    }
    try {
      const res = await apiFetch('/api/creatures/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: q,
          ...(Object.keys(constraints).length ? { constraints } : {}),
        }),
      });
      if (res.ok) {
        const tmpl = (await res.json()) as CreatureTemplate;
        const filled = draftFromTemplate(tmpl);
        const changed = new Set<string>();
        const prev = draft;
        if (filled.name !== prev.name) changed.add('name');
        if (filled.size !== prev.size) changed.add('size');
        if (filled.baseType !== prev.baseType) changed.add('baseType');
        if (filled.subtype !== prev.subtype) changed.add('subtype');
        if (filled.level !== prev.level) changed.add('level');
        if (filled.maxHp !== prev.maxHp || !editedFields.has('maxHp')) changed.add('maxHp');
        if (filled.armorClass !== prev.armorClass || !editedFields.has('armorClass')) changed.add('armorClass');
        if (filled.speed !== prev.speed) changed.add('speed');
        if (filled.darkvisionFt !== prev.darkvisionFt) changed.add('darkvisionFt');
        for (const ab of ABILITIES) {
          if ((filled.stats[ab] ?? 10) !== (prev.stats[ab] ?? 10) || !editedFields.has(ab)) {
            changed.add(ab);
          }
        }
        if (filled.resistances.join(',') !== prev.resistances.join(',')) changed.add('resistances');
        if (filled.immunities.join(',') !== prev.immunities.join(',')) changed.add('immunities');
        if (filled.weaknesses.join(',') !== prev.weaknesses.join(',')) changed.add('weaknesses');
        if (filled.modelType !== prev.modelType) changed.add('modelType');
        if (filled.modelColor !== prev.modelColor) changed.add('modelColor');
        if (filled.visualTags.join(',') !== prev.visualTags.join(',')) changed.add('visualTags');
        if (
          filled.weapons.length !== prev.weapons.length ||
          filled.actions.length !== prev.actions.length ||
          filled.abilities.length !== prev.abilities.length ||
          filled.sheetAbilities.length !== prev.sheetAbilities.length
        ) {
          changed.add('actions');
        }
        setAiFields(changed);
        onChange((p) => ({
          ...filled,
          disposition: p.disposition,
          saveToLibrary: p.saveToLibrary,
        }));
        notify(`✨ Filled "${tmpl.name}" (${tmpl.source.toUpperCase()}) — review & customize below.`);
      } else {
        const msg = await res.json().catch(() => null);
        notify(msg?.error ?? `No match found for "${q}".`);
      }
    } catch {
      notify('Lookup failed — check your connection.');
    } finally {
      setAiLoading(false);
      setGlobalAiBusy(false);
    }
  };

  const crBench = crGuidanceFor(draft.level ?? 1);

  const toggleDamageTag = (field: 'resistances' | 'immunities' | 'weaknesses', dmg: string) => {
    onFocusField('damage');
    onChange((prev) => {
      const exists = prev[field].some((d) => d.toLowerCase() === dmg);
      const next = exists
        ? prev[field].filter((d) => d.toLowerCase() !== dmg)
        : [...prev[field], dmg];
      return { ...prev, [field]: next };
    });
  };

  const addQuickNaturalAttack = (atk: NaturalAttackHit) => {
    onFocusField('actions');
    const abil = atk.kind === 'ranged' ? 'DEX' : 'STR';
    const modNum = Math.floor(((draft.stats[abil] ?? 10) - 10) / 2);
    const hitBonus = Math.max(modNum + crBench.profBonus, crBench.attackBonus);
    const modText = modNum === 0 ? '' : modNum > 0 ? `+${modNum}` : `${modNum}`;
    const rangeClause = atk.range ? `${atk.range}, ` : atk.kind === 'ranged' ? 'range 60/180 ft., ' : 'reach 5 ft., ';
    const desc = `${hitBonus >= 0 ? '+' : ''}${hitBonus} to hit, ${rangeClause}${atk.damage}${modText} ${atk.damageType}.`;
    onChange((prev) => ({
      ...prev,
      actions: [...prev.actions, { name: atk.name, description: desc }],
    }));
    setAttackPickerOpen(false);
  };

  const previewMonsterShape = {
    name: draft.name || 'Custom Creature',
    modelType: draft.modelType || undefined,
    modelColor: draft.modelColor || undefined,
    visualTags: normalizeVisualTags(tagsInput),
  };
  const resolvedModelName = resolveMonsterModelType(previewMonsterShape);
  const matchedMini = resolveMiniature(previewMonsterShape.name, 'monster', previewMonsterShape);
  const tintColor = monsterTint(previewMonsterShape);
  const iconIsImage = /^(?:\/|https?:\/\/|data:image\/|blob:)/i.test(draft.icon);

  return (
    <div className="creator-scroll">
      <div className="creator-form">
        <div className="creator-head">
          <div>
            <h2>Token &amp; Creature Creator</h2>
            <p className="muted">
              Build a custom creature, NPC, or interactive object with live D&amp;D rulebook guidance and similar creatures in the right panel.
            </p>
          </div>
          <button type="button" className="btn tiny" onClick={handleReset} disabled={busy}>
            ↺ Clear draft
          </button>
        </div>

        {/* AI / SRD Quick-Fill */}
        <section className="creator-section">
          <div className="creator-ai-bar">
            <input
              placeholder="Describe or name a creature to auto-fill from SRD / Library / AI (e.g. 'frost goblin shaman')"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void fillFromAiOrSrd();
              }}
            />
            <button
              type="button"
              className="btn"
              disabled={aiLoading || !(aiPrompt || draft.name).trim()}
              onClick={() => void fillFromAiOrSrd()}
              title={aiAvailable ? 'Fill from Library, SRD, or Gemini AI' : 'Fill from Library or SRD'}
            >
              {aiLoading ? '✨ Filling…' : aiAvailable ? '✨ Auto-fill (SRD / AI)' : '🔍 Auto-fill (SRD)'}
            </button>
          </div>
          {aiFields.size > 0 && (
            <div className="creator-ai-legend" role="status">
              <span>✨ Highlighted fields were filled or changed by auto-fill. Editing any field clears its highlight.</span>
              <button type="button" className="btn tiny" onClick={() => setAiFields(new Set())}>
                Clear highlights
              </button>
            </div>
          )}
        </section>

        {/* Token Mode & Disposition */}
        <section className="creator-section" onFocus={() => onFocusField('object')}>
          <h3>Token Mode &amp; Disposition</h3>
          <div className="creator-row">
            <div className="creator-seg">
              <button
                type="button"
                className={`btn tiny ${draft.kind === 'creature' ? 'on' : ''}`}
                onClick={() => {
                  onFocusField('identity');
                  onChange((prev) => ({
                    ...prev,
                    kind: 'creature',
                    disposition: prev.kind === 'object' ? 'enemy' : prev.disposition,
                  }));
                }}
              >
                🐉 Creature / NPC
              </button>
              <button
                type="button"
                className={`btn tiny ${draft.kind === 'object' ? 'on' : ''}`}
                onClick={() => {
                  onFocusField('object');
                  onChange((prev) => ({
                    ...prev,
                    kind: 'object',
                    disposition: prev.kind === 'creature' ? 'neutral' : prev.disposition,
                    maxHp: prev.maxHp || 10,
                  }));
                }}
              >
                📦 Trap / Door / Chest / Object
              </button>
            </div>

            <label>
              Disposition
              <select
                value={draft.disposition}
                onFocus={() => onFocusField('object')}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, disposition: e.target.value as Disposition }))
                }
              >
                <option value="enemy">Enemy (red)</option>
                <option value="neutral">Neutral (slate)</option>
                <option value="friendly">Friendly (green)</option>
              </select>
            </label>

            {draft.kind === 'object' && (
              <>
                <label>
                  Object kind
                  <select
                    value={draft.objectKind}
                    onFocus={() => onFocusField('object')}
                    onChange={(e) =>
                      onChange((prev) => ({ ...prev, objectKind: e.target.value as ObjectKind }))
                    }
                  >
                    {OBJECT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {OBJECT_KIND_GUIDE[k].label}
                      </option>
                    ))}
                  </select>
                </label>
                {(draft.objectKind === 'trap' || draft.objectKind === 'door' || draft.objectKind === 'chest') && (
                  <label className="creator-num">
                    {draft.objectKind === 'trap' ? 'Disarm DC' : 'Lock DC'}
                    <NumberInput
                      min={1}
                      max={30}
                      value={draft.objectDc}
                      emptyFallback={12}
                      onFocus={() => onFocusField('object')}
                      onValueChange={(n) => {
                        if (n !== undefined) onChange((prev) => ({ ...prev, objectDc: n }));
                      }}
                    />
                  </label>
                )}
              </>
            )}
          </div>
        </section>

        {/* Identity */}
        <section className="creator-section" onFocus={() => onFocusField('identity')}>
          <h3>{draft.kind === 'object' ? 'Object Identity' : 'Identity, Size & Creature Type'}</h3>
          <div className="creator-row">
            <label className={`creator-grow ${fieldClass('name', !draft.name.trim())}`}>
              Name
              <input
                placeholder={draft.kind === 'object' ? 'e.g. Iron Chest, Poison Dart Trap' : 'e.g. Hobgoblin Warlord, Shadow Hound'}
                value={draft.name}
                onFocus={() => onFocusField('identity')}
                onChange={(e) => {
                  markEdited('name');
                  onChange((prev) => ({ ...prev, name: e.target.value }));
                }}
              />
            </label>

            {draft.kind === 'creature' && (
              <>
                <label className={fieldClass('size', !draft.size)}>
                  Size
                  <select
                    value={draft.size}
                    onFocus={() => onFocusField('identity')}
                    onChange={(e) => {
                      markEdited('size');
                      onChange((prev) => ({ ...prev, size: e.target.value }));
                    }}
                  >
                    <option value="">— Blank (AI chooses) —</option>
                    {CREATURE_SIZES.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} ({s.spaceFt})
                      </option>
                    ))}
                  </select>
                </label>
                <label className={fieldClass('baseType', !draft.baseType)}>
                  Creature type
                  <select
                    value={CREATURE_TYPES.some((t) => t.id === draft.baseType) ? draft.baseType : ''}
                    onFocus={() => onFocusField('identity')}
                    onChange={(e) => {
                      markEdited('baseType');
                      onChange((prev) => ({ ...prev, baseType: e.target.value }));
                    }}
                  >
                    <option value="">— Blank (AI chooses) —</option>
                    {CREATURE_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={fieldClass('subtype', !draft.subtype.trim())}>
                  Race / subtype <span className="muted">(optional)</span>
                  <input
                    list="creator-subtype-options"
                    placeholder="e.g. goblinoid, elf, devil"
                    value={draft.subtype}
                    onFocus={() => onFocusField('identity')}
                    onChange={(e) => {
                      markEdited('subtype');
                      onChange((prev) => ({ ...prev, subtype: e.target.value }));
                    }}
                  />
                  <datalist id="creator-subtype-options">
                    {CREATURE_SUBTYPES.map((s) => (
                      <option key={s.id} value={s.id} />
                    ))}
                  </datalist>
                </label>
              </>
            )}
          </div>
          {draft.kind === 'creature' && (
            <p className="hint">
              Formatted type:{' '}
              <strong>
                {formatCreatureTypeParts({ size: draft.size, type: draft.baseType, subtype: draft.subtype }) ||
                  'Blank (AI chooses on fill, or Medium humanoid on save)'}
              </strong>
            </p>
          )}
        </section>

        {/* Challenge Rating, HP, AC & Senses */}
        {draft.kind === 'creature' ? (
          <>
            <section className="creator-section">
              <h3>Challenge Rating, Defenses &amp; Senses</h3>
              <div className="creator-row">
                <label className={fieldClass('level', draft.level === undefined)} onFocus={() => onFocusField('cr')}>
                  Challenge Rating
                  <select
                    value={draft.level === undefined ? '' : String(draft.level)}
                    onFocus={() => onFocusField('cr')}
                    onChange={(e) => {
                      markEdited('level');
                      onChange((prev) => ({
                        ...prev,
                        level: e.target.value === '' ? undefined : Number(e.target.value),
                      }));
                    }}
                  >
                    <option value="">— Blank (AI chooses) —</option>
                    {CHALLENGE_RATINGS.map((cr) => (
                      <option key={cr} value={String(cr)}>
                        CR {crLabel(cr)} ({crGuidanceFor(cr).xp.toLocaleString()} XP)
                      </option>
                    ))}
                  </select>
                </label>
                <label className={`creator-num ${fieldClass('maxHp', true)}`} onFocus={() => onFocusField('defenses')}>
                  Max HP
                  <NumberInput
                    min={1}
                    value={draft.maxHp}
                    emptyFallback={1}
                    onFocus={() => onFocusField('defenses')}
                    onValueChange={(n) => {
                      if (n !== undefined) {
                        markEdited('maxHp');
                        onChange((prev) => ({ ...prev, maxHp: n }));
                      }
                    }}
                  />
                </label>
                <label className={`creator-num ${fieldClass('armorClass', true)}`} onFocus={() => onFocusField('defenses')}>
                  Armor Class
                  <NumberInput
                    min={0}
                    max={40}
                    value={draft.armorClass}
                    emptyFallback={10}
                    onFocus={() => onFocusField('defenses')}
                    onValueChange={(n) => {
                      if (n !== undefined) {
                        markEdited('armorClass');
                        onChange((prev) => ({ ...prev, armorClass: n }));
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn tiny"
                  disabled={draft.level === undefined}
                  onClick={() => {
                    if (draft.level === undefined) return;
                    onFocusField('cr');
                    markEdited('maxHp', 'armorClass', ...ABILITIES, 'actions');
                    const targetCr = draft.level;
                    onChange((prev) => ({
                      ...prev,
                      ...matchCreatureDraftToCr(targetCr, prev),
                    }));
                  }}
                  title={
                    draft.level === undefined
                      ? 'Select a Challenge Rating first'
                      : `Match HP (${crBench.hpMid}), AC (${crBench.ac}), ability scores, and attacks (+${crBench.attackBonus} to hit, ~${crBench.dprMin}–${crBench.dprMax} DPR) to CR ${crBench.label}`
                  }
                >
                  {draft.level === undefined
                    ? '⚖ Match CR benchmark'
                    : `⚖ Match CR ${crBench.label} (HP, AC, stats & attacks)`}
                </button>
              </div>
              <div className="creator-row">
                <label className={`creator-grow ${fieldClass('speed', true)}`} onFocus={() => onFocusField('senses')}>
                  Speed
                  <input
                    placeholder="30 ft., fly 60 ft."
                    value={draft.speed}
                    onFocus={() => onFocusField('senses')}
                    onChange={(e) => {
                      markEdited('speed');
                      onChange((prev) => ({ ...prev, speed: e.target.value }));
                    }}
                  />
                </label>
                <label className={`creator-num ${fieldClass('darkvisionFt', draft.darkvisionFt === undefined)}`} onFocus={() => onFocusField('senses')}>
                  Darkvision (ft)
                  <NumberInput
                    min={0}
                    max={300}
                    allowEmpty
                    placeholder="0"
                    value={draft.darkvisionFt ?? ''}
                    onFocus={() => onFocusField('senses')}
                    onValueChange={(n) => {
                      markEdited('darkvisionFt');
                      onChange((prev) => ({ ...prev, darkvisionFt: n }));
                    }}
                  />
                </label>
              </div>
            </section>

            {/* Ability Scores */}
            <section className="creator-section" onFocus={() => onFocusField('abilities')}>
              <h3>Ability Scores</h3>
              <div className="creator-abilities">
                {ABILITIES.map((ab) => (
                  <label key={ab} className={`sb-ability sb-ability-edit ${fieldClass(ab, true)}`}>
                    <div className="sb-ab-name">{ab}</div>
                    <NumberInput
                      min={1}
                      max={30}
                      value={draft.stats[ab] ?? 10}
                      emptyFallback={10}
                      onFocus={() => onFocusField('abilities')}
                      onValueChange={(n) => {
                        if (n !== undefined) {
                          markEdited(ab);
                          onChange((prev) => ({
                            ...prev,
                            stats: { ...prev.stats, [ab]: n },
                          }));
                        }
                      }}
                    />
                    <span className="muted">{fmtMod(draft.stats[ab] ?? 10)}</span>
                  </label>
                ))}
              </div>
            </section>

            {/* Damage Types */}
            <section className="creator-section" onFocus={() => onFocusField('damage')}>
              <h3>Damage Resistances, Immunities &amp; Vulnerabilities</h3>
              <div className="creator-grid">
                <label className={fieldClass('resistances', !resInput.trim())}>
                  Resistances
                  <input
                    placeholder="fire, cold, nonmagical bludgeoning"
                    value={resInput}
                    onFocus={() => onFocusField('damage')}
                    onChange={(e) => {
                      markEdited('resistances');
                      setResInput(e.target.value);
                    }}
                    onBlur={() =>
                      onChange((prev) => ({ ...prev, resistances: parseDamageCsv(resInput) }))
                    }
                  />
                </label>
                <label className={fieldClass('immunities', !immInput.trim())}>
                  Immunities
                  <input
                    placeholder="poison, necrotic"
                    value={immInput}
                    onFocus={() => onFocusField('damage')}
                    onChange={(e) => {
                      markEdited('immunities');
                      setImmInput(e.target.value);
                    }}
                    onBlur={() =>
                      onChange((prev) => ({ ...prev, immunities: parseDamageCsv(immInput) }))
                    }
                  />
                </label>
                <label className={fieldClass('weaknesses', !vulnInput.trim())}>
                  Vulnerabilities
                  <input
                    placeholder="radiant, fire"
                    value={vulnInput}
                    onFocus={() => onFocusField('damage')}
                    onChange={(e) => {
                      markEdited('weaknesses');
                      setVulnInput(e.target.value);
                    }}
                    onBlur={() =>
                      onChange((prev) => ({ ...prev, weaknesses: parseDamageCsv(vulnInput) }))
                    }
                  />
                </label>
              </div>
              <div className="creator-chip-row" aria-label="Quick damage resistance toggles">
                <span className="muted">Quick resist:</span>
                {DAMAGE_TYPES.map((dmg) => {
                  const active = draft.resistances.some((r) => r.toLowerCase() === dmg);
                  return (
                    <button
                      key={dmg}
                      type="button"
                      className={`chip ${active ? 'chip-on' : ''}`}
                      onClick={() => toggleDamageTag('resistances', dmg)}
                    >
                      {dmg}
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        ) : (
          <section className="creator-section" onFocus={() => onFocusField('object')}>
            <h3>Object Durability</h3>
            <div className="creator-row">
              <label className="creator-num">
                Object HP
                <NumberInput
                  min={1}
                  value={draft.maxHp}
                  emptyFallback={10}
                  onValueChange={(n) => {
                    if (n !== undefined) onChange((prev) => ({ ...prev, maxHp: n }));
                  }}
                />
              </label>
              <label className="creator-num">
                Armor Class
                <NumberInput
                  min={0}
                  max={30}
                  value={draft.armorClass}
                  emptyFallback={12}
                  onValueChange={(n) => {
                    if (n !== undefined) onChange((prev) => ({ ...prev, armorClass: n }));
                  }}
                />
              </label>
            </div>
          </section>
        )}

        {/* Token Image & 3D Appearance */}
        <section className="creator-section" onFocus={() => onFocusField('appearance')}>
          <h3>Token Art &amp; 3D Appearance</h3>
          <div className="creator-row">
            <span className="library-card-icon creator-icon-preview" aria-hidden="true">
              {draft.icon ? (
                iconIsImage ? <img src={draft.icon} alt="" /> : draft.icon
              ) : draft.kind === 'object' ? '📦' : '👹'}
            </span>
            <div className="creator-grow">
              <IconTools
                onApply={(icon) => {
                  onFocusField('appearance');
                  onChange((prev) => ({ ...prev, icon }));
                }}
              />
            </div>
          </div>
          {draft.kind === 'creature' && (
            <div className="creator-row">
              <label className={fieldClass('modelType', !draft.modelType)}>
                3D model family
                <select
                  value={draft.modelType}
                  onFocus={() => onFocusField('appearance')}
                  onChange={(e) => {
                    markEdited('modelType');
                    onChange((prev) => ({ ...prev, modelType: e.target.value }));
                  }}
                >
                  <option value="">Automatic</option>
                  <option value="none">2D only</option>
                  {families.map((f) => (
                    <option key={f} value={f}>
                      {f[0].toUpperCase() + f.slice(1).replaceAll('-', ' ')}
                    </option>
                  ))}
                  {draft.modelType && !['none', ...families].includes(draft.modelType) && (
                    <option value={draft.modelType}>{draft.modelType} (custom)</option>
                  )}
                </select>
              </label>
              <label className={fieldClass('modelColor', !draft.modelColor)}>
                Color tint
                <select
                  value={draft.modelColor}
                  onFocus={() => onFocusField('appearance')}
                  onChange={(e) => {
                    markEdited('modelColor');
                    onChange((prev) => ({ ...prev, modelColor: e.target.value }));
                  }}
                >
                  <option value="">Automatic from tags</option>
                  {Object.keys(MONSTER_COLORS)
                    .filter((c) => c !== 'grey')
                    .map((c) => (
                      <option key={c} value={c}>
                        {c[0].toUpperCase() + c.slice(1)}
                      </option>
                    ))}
                </select>
              </label>
              <label className={`creator-grow ${fieldClass('visualTags', !tagsInput.trim())}`}>
                Appearance tags
                <input
                  placeholder="fire, blue, undead, horned"
                  value={tagsInput}
                  onFocus={() => onFocusField('appearance')}
                  onChange={(e) => {
                    markEdited('visualTags');
                    setTagsInput(e.target.value);
                  }}
                  onBlur={() =>
                    onChange((prev) => ({
                      ...prev,
                      visualTags: normalizeVisualTags(tagsInput),
                    }))
                  }
                />
              </label>
            </div>
          )}
          {draft.kind === 'creature' && (
            <p className="hint">
              {tintColor && (
                <span
                  aria-label="Model tint preview"
                  className="monster-tint-swatch"
                  style={{ background: tintColor }}
                />
              )}
              {matchedMini ? `3D model: ${resolvedModelName || draft.name}` : 'Uses 2D token portrait'}
              {' · '}Create first to upload custom 3D GLBs or queue AI 3D model crafting.
            </p>
          )}
        </section>

        {/* Actions, Attacks & Traits */}
        <section
          className={`creator-section ${aiFields.has('actions') ? 'creator-field-ai' : ''}`}
          onFocus={() => onFocusField('actions')}
        >
          <div className="creator-section-head">
            <h3>{draft.kind === 'object' ? 'Effects, Trap Triggers & Notes' : 'Actions, Attacks & Traits'}</h3>
            <div className="dice-row">
              {draft.kind === 'creature' && (
                <button
                  type="button"
                  className={`btn tiny ${attackPickerOpen ? 'on' : ''}`}
                  onClick={() => {
                    onFocusField('actions');
                    setAttackPickerOpen((v) => !v);
                  }}
                >
                  ⚔ Quick natural attack
                </button>
              )}
              <button
                type="button"
                className="btn tiny"
                onClick={() => {
                  onFocusField('actions');
                  markEdited('actions');
                  const suggested = suggestAttackForCr(draft.level ?? 1, {
                    baseType: draft.baseType,
                    stats: draft.stats,
                  });
                  onChange((prev) => ({
                    ...prev,
                    actions: [
                      ...prev.actions,
                      {
                        name: '',
                        description:
                          draft.kind === 'object'
                            ? 'DC 13 DEX save, 2d6 piercing damage, half on success.'
                            : `+${suggested.attackBonus} to hit, reach 5 ft., ${suggested.damageExpr} ${suggested.damageType} damage.`,
                      },
                    ],
                  }));
                }}
              >
                + Add action
              </button>
              <button
                type="button"
                className="btn tiny"
                onClick={() => {
                  onFocusField('actions');
                  onChange((prev) => ({
                    ...prev,
                    abilities: [...prev.abilities, { name: '', description: '' }],
                  }));
                }}
              >
                + Add trait
              </button>
            </div>
          </div>

          {attackPickerOpen && (
            <div className="weapon-picker">
              <input
                placeholder="Filter natural attacks (Bite, Claw, Breath, Slam…)"
                value={attackQuery}
                onChange={(e) => setAttackQuery(e.target.value)}
              />
              <div className="item-picker">
                {naturalAttacks.map((atk) => (
                  <button
                    key={atk.name}
                    type="button"
                    className="suggest-row"
                    onClick={() => addQuickNaturalAttack(atk)}
                  >
                    <strong>{atk.name}</strong>
                    <span className="muted">
                      {atk.kind} · {atk.damage} {atk.damageType}
                      {atk.range ? ` · ${atk.range}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {draft.weapons.length > 0 && (
            <div className="creator-subsection">
              <small className="muted">Inherited rollable weapons ({draft.weapons.length}):</small>
              <div className="creator-chip-row">
                {draft.weapons.map((w, idx) => (
                  <span key={`${w.name}-${idx}`} className="chip chip-on">
                    {w.name} ({w.attackBonus !== undefined ? `${w.attackBonus >= 0 ? '+' : ''}${w.attackBonus}, ` : ''}{w.damage} {w.damageType ?? ''})
                    <button
                      type="button"
                      className="creator-chip-x"
                      aria-label={`Remove ${w.name}`}
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          weapons: prev.weapons.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {draft.actions.length > 0 && (
            <div className="creator-actions-list">
              <small className="muted">Actions / Attacks</small>
              {draft.actions.map((a, idx) => (
                <div key={idx} className="creator-ability-card">
                  <div className="creator-row">
                    <input
                      placeholder="Action name (e.g. Scimitar, Fire Breath (Recharge 5–6))"
                      value={a.name}
                      onFocus={() => onFocusField('actions')}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          actions: prev.actions.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item,
                          ),
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="btn tiny danger"
                      aria-label="Remove action"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          actions: prev.actions.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      ✕
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="e.g. +5 to hit, reach 5 ft., 1d8+3 slashing. — or — DC 14 DEX save, 6d6 fire damage, half on success."
                    value={a.description}
                    onFocus={() => onFocusField('actions')}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        actions: prev.actions.map((item, i) =>
                          i === idx ? { ...item, description: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {draft.abilities.length > 0 && (
            <div className="creator-actions-list">
              <small className="muted">Traits &amp; Features</small>
              {draft.abilities.map((ab, idx) => (
                <div key={idx} className="creator-ability-card">
                  <div className="creator-row">
                    <input
                      placeholder="Trait name (e.g. Pack Tactics, Magic Resistance)"
                      value={ab.name}
                      onFocus={() => onFocusField('actions')}
                      onChange={(e) =>
                        onChange((prev) => ({
                          ...prev,
                          abilities: prev.abilities.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item,
                          ),
                        }))
                      }
                    />
                    <button
                      type="button"
                      className="btn tiny danger"
                      aria-label="Remove trait"
                      onClick={() =>
                        onChange((prev) => ({
                          ...prev,
                          abilities: prev.abilities.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      ✕
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Rule or flavor description…"
                    value={ab.description}
                    onFocus={() => onFocusField('actions')}
                    onChange={(e) =>
                      onChange((prev) => ({
                        ...prev,
                        abilities: prev.abilities.map((item, i) =>
                          i === idx ? { ...item, description: e.target.value } : item,
                        ),
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {draft.sheetAbilities.length > 0 && (
            <p className="hint">
              Carries {draft.sheetAbilities.length} spell/rollable sheet {draft.sheetAbilities.length === 1 ? 'ability' : 'abilities'} from the source creature.
            </p>
          )}
        </section>

        {/* Submit Footer */}
        <footer className="creator-footer">
          <label className="creator-lib-check">
            <input
              type="checkbox"
              checked={draft.saveToLibrary}
              onChange={(e) => onChange((prev) => ({ ...prev, saveToLibrary: e.target.checked }))}
            />
            Also save to Saved Library (reuse across campaigns)
          </label>
          <div className="dice-row">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => onSubmit(false)}
            >
              ➕ Create in session
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || !canPlace}
              onClick={() => onSubmit(true)}
              title={
                canPlace
                  ? 'Create in this session and arm your main DM map window to place it'
                  : 'Open the main DM map window in this browser to click-place'
              }
            >
              📍 Create &amp; Place on map
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
