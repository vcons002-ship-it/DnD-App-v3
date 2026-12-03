import { useEffect, useState } from 'react';
import {
  COMMON_TRAITS,
  CREATURE_SIZES,
  CREATURE_SUBTYPES,
  CREATURE_TYPES,
  DISPOSITION_GUIDE,
  FIELD_GUIDES,
  OBJECT_KIND_GUIDE,
  SPEED_PRESETS,
  STAT_ARCHETYPES,
  compareToCrBenchmark,
  crGuidanceFor,
  formatCreatureTypeParts,
  matchCreatureDraftToCr,
  type CreatorField,
} from '../../../shared/creatureGuide';
import { crLabel } from '../../../shared/creatureScaling';
import { DAMAGE_TYPES } from '../../../shared/damage';
import type { CreatureTemplate, Disposition, ObjectKind } from '../../../shared/types';
import { apiFetch } from '../lib/api';
import { useStore } from '../state/socket';
import type { CreatureDraft } from './CreatureCreator';

type ContextChunk = {
  source: 'rulebook' | 'srd' | 'reference';
  title: string;
  text: string;
  page?: number;
  pageEnd?: number;
};

type SimilarHit = {
  creature: CreatureTemplate;
  score: number;
  reasons: string[];
};

type CreatureContextPayload = {
  rulebookLoaded: boolean;
  rulebookName: string | null;
  lore: ContextChunk[];
  similar: SimilarHit[];
};

const FIELD_TABS: { id: CreatorField; label: string }[] = [
  { id: 'identity', label: 'Race & Type' },
  { id: 'cr', label: 'CR' },
  { id: 'defenses', label: 'HP / AC' },
  { id: 'abilities', label: 'Stats' },
  { id: 'senses', label: 'Speed' },
  { id: 'damage', label: 'Damage' },
  { id: 'actions', label: 'Actions' },
  { id: 'appearance', label: '3D / Art' },
  { id: 'object', label: 'Object' },
];

type Props = {
  draft: CreatureDraft;
  activeField: CreatorField;
  onSelectField: (field: CreatorField) => void;
  onApplyPatch: (updater: (prev: CreatureDraft) => CreatureDraft) => void;
  onUseBase: (t: CreatureTemplate) => void;
  onCopyTraits: (t: CreatureTemplate) => void;
};

export function CreatureCreatorGuide({
  draft,
  activeField,
  onSelectField,
  onApplyPatch,
  onUseBase,
  onCopyTraits,
}: Props) {
  const openRulebook = useStore((s) => s.openRulebook);
  const [searchQuery, setSearchQuery] = useState('');
  const [context, setContext] = useState<CreatureContextPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const creatureTypeString =
    draft.kind === 'object'
      ? draft.objectKind
      : formatCreatureTypeParts({
          size: draft.size,
          type: draft.baseType,
          subtype: draft.subtype,
        });
  const tagsKey = draft.visualTags.join(',');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (draft.name.trim()) params.set('name', draft.name.trim());
        if (creatureTypeString.trim()) params.set('creatureType', creatureTypeString.trim());
        if (draft.kind === 'creature' && draft.level !== undefined) params.set('cr', String(draft.level));
        if (tagsKey) params.set('tags', tagsKey);
        params.set('field', activeField);
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        const res = await apiFetch(`/api/creatures/context?${params.toString()}`);
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as CreatureContextPayload;
        if (!cancelled) setContext(data);
      } catch {
        /* keep last context if offline/transient */
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [draft.name, creatureTypeString, draft.kind, draft.level, tagsKey, activeField, searchQuery]);

  const guide = FIELD_GUIDES[activeField];
  const effectiveCr = draft.level ?? 1;
  const crBench = crGuidanceFor(effectiveCr);
  const balance = compareToCrBenchmark(effectiveCr, draft.maxHp, draft.armorClass);

  const selectedTypeInfo =
    CREATURE_TYPES.find((t) => t.id === draft.baseType.toLowerCase()) ?? null;
  const selectedSubtypeInfo =
    CREATURE_SUBTYPES.find((s) => s.id === draft.subtype.trim().toLowerCase()) ?? null;

  return (
    <div className="panel guide-panel">
      <div className="panel-section">
        <div className="guide-head">
          <h3>📖 Reference &amp; Lore Guide</h3>
          <span className="guide-pill" title={context?.rulebookLoaded ? `Using uploaded PDF: ${context.rulebookName}` : 'Using built-in SRD 5.2 rules digest & bestiary'}>
            {context?.rulebookLoaded ? `PDF: ${context.rulebookName}` : 'SRD 5.2 + Library'}
          </span>
        </div>

        <div className="guide-search-row">
          <input
            className="guide-search"
            placeholder="Search rulebook & creature lore… (e.g. goblin, dragon, grappling)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button type="button" className="btn tiny" onClick={() => setSearchQuery('')}>
              ✕
            </button>
          )}
        </div>

        <div className="guide-tabs" role="tablist" aria-label="Guide topic">
          {FIELD_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeField === tab.id}
              className={`chip ${activeField === tab.id ? 'chip-on' : ''}`}
              onClick={() => onSelectField(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Section 1: Field-specific Guide & Clickable Presets */}
      <div className="panel-section guide-box">
        <h4>{guide.title}</h4>
        <p className="muted">{guide.summary}</p>
        <ul className="guide-tips">
          {guide.tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>

        {activeField === 'identity' && (
          <div className="guide-subsection">
            <strong>Sizes</strong>
            <div className="creator-chip-row">
              {CREATURE_SIZES.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  className={`chip ${draft.size === s.name ? 'chip-on' : ''}`}
                  title={`${s.spaceFt} · Hit Die ${s.hitDie} · ${s.summary}`}
                  onClick={() => onApplyPatch((p) => ({ ...p, kind: 'creature', size: s.name }))}
                >
                  {s.name} ({s.spaceFt})
                </button>
              ))}
            </div>

            <strong>Creature Types</strong>
            <div className="creator-chip-row">
              {CREATURE_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`chip ${draft.baseType === t.id ? 'chip-on' : ''}`}
                  title={t.summary}
                  onClick={() => onApplyPatch((p) => ({ ...p, kind: 'creature', baseType: t.id }))}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {selectedTypeInfo && (
              <div className="guide-lore-card">
                <strong>{selectedTypeInfo.label}</strong>
                <p>{selectedTypeInfo.summary}</p>
                <small className="muted">
                  Traits: {selectedTypeInfo.typicalTraits.join(' · ')}
                  <br />
                  Rules note: {selectedTypeInfo.spellNotes}
                </small>
              </div>
            )}

            <strong>Common Races &amp; Subtypes</strong>
            <div className="creator-chip-row">
              {CREATURE_SUBTYPES.map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  className={`chip ${draft.subtype.trim().toLowerCase() === sub.id ? 'chip-on' : ''}`}
                  title={sub.summary}
                  onClick={() =>
                    onApplyPatch((p) => ({
                      ...p,
                      kind: 'creature',
                      baseType: sub.baseType,
                      subtype: sub.id,
                      ...(sub.defaultDarkvisionFt && !p.darkvisionFt
                        ? { darkvisionFt: sub.defaultDarkvisionFt }
                        : {}),
                      visualTags: [
                        ...new Set([...p.visualTags, ...sub.suggestedTags]),
                      ],
                    }))
                  }
                >
                  {sub.label}
                </button>
              ))}
            </div>
            {selectedSubtypeInfo && (
              <div className="guide-lore-card">
                <strong>{selectedSubtypeInfo.label}</strong>
                <p>{selectedSubtypeInfo.summary}</p>
                {selectedSubtypeInfo.defaultDarkvisionFt && (
                  <small className="muted">
                    Typical Darkvision: {selectedSubtypeInfo.defaultDarkvisionFt} ft
                  </small>
                )}
              </div>
            )}
          </div>
        )}

        {(activeField === 'cr' || activeField === 'defenses') && (
          <div className="guide-subsection">
            <div className="guide-lore-card">
              <div className="guide-card-head">
                <strong>CR {crBench.label} Benchmark</strong>
                <span className="muted">{crBench.xp.toLocaleString()} XP · Prof +{crBench.profBonus}</span>
              </div>
              <small className="muted">{crBench.tier}</small>
              <div className="guide-cr-grid">
                <div><span>AC</span><strong>{crBench.ac}</strong></div>
                <div><span>HP Range</span><strong>{crBench.hpMin}–{crBench.hpMax}</strong></div>
                <div><span>Attack</span><strong>+{crBench.attackBonus}</strong></div>
                <div><span>Dmg/Rd</span><strong>{crBench.dprMin}–{crBench.dprMax}</strong></div>
                <div><span>Save DC</span><strong>{crBench.saveDc}</strong></div>
              </div>
              <p>{crBench.guidance}</p>
              <small className="muted">
                <strong>Your draft:</strong> {balance.hpNote} {balance.acNote}
              </small>
              <div>
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() =>
                    onApplyPatch((p) => ({
                      ...p,
                      level: effectiveCr,
                      ...matchCreatureDraftToCr(effectiveCr, p),
                    }))
                  }
                >
                  Apply CR {crBench.label} HP ({crBench.hpMid}), AC ({crBench.ac}), Stats &amp; Attacks
                </button>
              </div>
            </div>
          </div>
        )}

        {activeField === 'abilities' && (
          <div className="guide-subsection">
            <strong>Ability Archetype Presets</strong>
            <div className="guide-preset-list">
              {STAT_ARCHETYPES.map((arch) => (
                <button
                  key={arch.id}
                  type="button"
                  className="guide-preset-btn"
                  onClick={() =>
                    onApplyPatch((p) => ({
                      ...p,
                      stats: { ...arch.stats },
                    }))
                  }
                >
                  <strong>{arch.label}</strong>
                  <span className="muted">{arch.summary}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeField === 'senses' && (
          <div className="guide-subsection">
            <strong>Speed Presets</strong>
            <div className="creator-chip-row">
              {SPEED_PRESETS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`chip ${draft.speed === sp ? 'chip-on' : ''}`}
                  onClick={() => onApplyPatch((p) => ({ ...p, speed: sp }))}
                >
                  {sp}
                </button>
              ))}
            </div>
            <strong>Darkvision</strong>
            <div className="creator-chip-row">
              {[0, 30, 60, 120].map((ft) => (
                <button
                  key={ft}
                  type="button"
                  className={`chip ${(draft.darkvisionFt ?? 0) === ft ? 'chip-on' : ''}`}
                  onClick={() =>
                    onApplyPatch((p) => ({ ...p, darkvisionFt: ft > 0 ? ft : undefined }))
                  }
                >
                  {ft === 0 ? 'None' : `${ft} ft`}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeField === 'damage' && (
          <div className="guide-subsection">
            <strong>Add Resistance</strong>
            <div className="creator-chip-row">
              {DAMAGE_TYPES.map((dmg) => (
                <button
                  key={`res-${dmg}`}
                  type="button"
                  className={`chip ${draft.resistances.includes(dmg) ? 'chip-on' : ''}`}
                  onClick={() =>
                    onApplyPatch((p) => ({
                      ...p,
                      resistances: p.resistances.includes(dmg)
                        ? p.resistances.filter((x) => x !== dmg)
                        : [...p.resistances, dmg],
                    }))
                  }
                >
                  {dmg}
                </button>
              ))}
            </div>
            <strong>Add Immunity</strong>
            <div className="creator-chip-row">
              {DAMAGE_TYPES.map((dmg) => (
                <button
                  key={`imm-${dmg}`}
                  type="button"
                  className={`chip ${draft.immunities.includes(dmg) ? 'chip-on' : ''}`}
                  onClick={() =>
                    onApplyPatch((p) => ({
                      ...p,
                      immunities: p.immunities.includes(dmg)
                        ? p.immunities.filter((x) => x !== dmg)
                        : [...p.immunities, dmg],
                    }))
                  }
                >
                  {dmg}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeField === 'actions' && (
          <div className="guide-subsection">
            <strong>Common 5e Monster Traits</strong>
            <div className="guide-preset-list">
              {COMMON_TRAITS.map((tr) => {
                const added = draft.abilities.some(
                  (a) => a.name.trim().toLowerCase() === tr.name.toLowerCase(),
                );
                return (
                  <button
                    key={tr.name}
                    type="button"
                    disabled={added}
                    className="guide-preset-btn"
                    onClick={() =>
                      onApplyPatch((p) => ({
                        ...p,
                        abilities: [...p.abilities, { name: tr.name, description: tr.description }],
                      }))
                    }
                  >
                    <strong>{added ? `✓ ${tr.name}` : `+ ${tr.name}`}</strong>
                    <span className="muted">{tr.description}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeField === 'object' && (
          <div className="guide-subsection">
            <strong>Object Kinds</strong>
            <div className="guide-preset-list">
              {(Object.entries(OBJECT_KIND_GUIDE) as [ObjectKind, (typeof OBJECT_KIND_GUIDE)[ObjectKind]][]).map(
                ([k, info]) => (
                  <button
                    key={k}
                    type="button"
                    className={`guide-preset-btn ${draft.kind === 'object' && draft.objectKind === k ? 'picked' : ''}`}
                    onClick={() =>
                      onApplyPatch((p) => ({
                        ...p,
                        kind: 'object',
                        objectKind: k,
                        disposition: 'neutral',
                      }))
                    }
                  >
                    <strong>{info.label}</strong>
                    <span className="muted">{info.summary}</span>
                  </button>
                ),
              )}
            </div>
            <strong>Dispositions</strong>
            <div className="guide-preset-list">
              {(Object.entries(DISPOSITION_GUIDE) as [Disposition, (typeof DISPOSITION_GUIDE)[Disposition]][]).map(
                ([d, info]) => (
                  <button
                    key={d}
                    type="button"
                    className={`guide-preset-btn ${draft.disposition === d ? 'picked' : ''}`}
                    onClick={() => onApplyPatch((p) => ({ ...p, disposition: d }))}
                  >
                    <strong>{info.label}</strong>
                    <span className="muted">{info.summary}</span>
                  </button>
                ),
              )}
            </div>
          </div>
        )}
      </div>

      {/* Section 2: D&D Rulebook & Rules Digest Excerpts */}
      <div className="panel-section">
        <div className="guide-head">
          <h4>Rulebook &amp; D&amp;D Lore</h4>
          {loading && <small className="muted">Updating…</small>}
        </div>
        {!context?.rulebookLoaded && (
          <p className="hint">
            Showing built-in SRD 5.2 rules. Upload your D&amp;D rulebook PDF in Settings for cited book pages.
          </p>
        )}
        <div className="guide-list">
          {(context?.lore ?? []).map((chunk, i) => (
            <div key={`${chunk.source}-${chunk.title}-${i}`} className="guide-lore-card">
              <div className="guide-card-head">
                <span className={`library-src src-${chunk.source}`}>{chunk.source}</span>
                <strong>{chunk.title}</strong>
                {chunk.page !== undefined && (
                  <button
                    type="button"
                    className="cite-chip"
                    title={`Open rulebook at page ${chunk.page}`}
                    onClick={() => openRulebook(chunk.page)}
                  >
                    p.{chunk.page}
                  </button>
                )}
              </div>
              <p className="guide-excerpt">
                {chunk.text.length > 360 ? `${chunk.text.slice(0, 357)}…` : chunk.text}
              </p>
            </div>
          ))}
          {context && context.lore.length === 0 && (
            <p className="muted">No matching rulebook passages — try another search keyword above.</p>
          )}
        </div>
      </div>

      {/* Section 3: Similar Creatures from Library & SRD */}
      <div className="panel-section">
        <h4>Similar Creatures in Library &amp; SRD</h4>
        <div className="guide-list">
          {(context?.similar ?? []).map(({ creature, reasons }) => (
            <div key={`${creature.source}:${creature.name}`} className="guide-similar-card">
              <div className="guide-card-head">
                <strong>{creature.name}</strong>
                <span className={`library-src src-${creature.source}`}>{creature.source}</span>
              </div>
              <div className="muted">
                {creature.creatureType || 'creature'} · {creature.maxHp} HP · AC {creature.armorClass}
                {creature.level !== undefined ? ` · CR ${crLabel(creature.level)}` : ''}
              </div>
              {reasons.length > 0 && (
                <div className="guide-reasons">
                  {reasons.map((r) => (
                    <span key={r} className="guide-reason-pill">
                      {r}
                    </span>
                  ))}
                </div>
              )}
              {(creature.actions.length > 0 || creature.abilities.length > 0) && (
                <details className="guide-details">
                  <summary>
                    Inspect {creature.actions.length} actions &amp; {creature.abilities.length} traits
                  </summary>
                  <ul>
                    {creature.abilities.map((a, idx) => (
                      <li key={`ab-${idx}`}>
                        <strong>{a.name}:</strong> {a.description}
                      </li>
                    ))}
                    {creature.actions.map((a, idx) => (
                      <li key={`act-${idx}`}>
                        <strong>{a.name}:</strong> {a.description}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="dice-row">
                <button
                  type="button"
                  className="btn tiny"
                  onClick={() => onUseBase(creature)}
                  title="Load this creature's full stat block into the creator"
                >
                  🧬 Use as base
                </button>
                {(creature.actions.length > 0 || creature.abilities.length > 0) && (
                  <button
                    type="button"
                    className="btn tiny"
                    onClick={() => onCopyTraits(creature)}
                    title="Append this creature's actions and traits onto your draft"
                  >
                    + Copy traits &amp; actions
                  </button>
                )}
              </div>
            </div>
          ))}
          {context && context.similar.length === 0 && (
            <p className="muted">No close matches yet — type a creature name, type, or tag to see examples.</p>
          )}
        </div>
      </div>
    </div>
  );
}
