import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CreatureTemplate, StateSnapshot } from '../../../shared/types';
import { CHALLENGE_RATINGS, crLabel } from '../../../shared/creatureScaling';
import {
  assessBattle, creatureXp, DIFFICULTIES, MAX_BATTLE_GROUPS, MAX_GROUP_SIZE, suggestedAllyLevel,
  type BattleDraft, type BattleGroup, type SavedBattle,
} from '../../../shared/battlePlanner';
import { apiFetch } from '../lib/api';
import { groupFromCreature, groupsFromMap, type NeutralBattleRole } from '../../../shared/battleGroups';
import { confirmAction } from '../lib/dialogs';
import { BattleAdvicePanel } from './BattleAdvicePanel';
import type { BattlePlacement } from '../../../shared/battlePlacement';
import './AppDialog.css';
import './battle-planner.css';

type Side = 'enemies' | 'allies';
const XP = new Intl.NumberFormat();
const LEVELS = Array.from({ length: 20 }, (_, index) => index + 1);
const formatXp = (value: number) => XP.format(value);

function GroupList({ side, groups, onChange, canPlace, prepare }: {
  side: Side; groups: BattleGroup[]; onChange: (next: BattleGroup[]) => void;
  canPlace: boolean; prepare: (group: BattleGroup, place: boolean) => void;
}) {
  const allied = side === 'allies';
  return <section className="battle-group-list" aria-label={allied ? 'Allies' : 'Enemies'}>
    <div className="battle-section-heading">
      <h3>{allied ? 'Allies' : 'Enemies'}</h3>
      <button type="button" className="btn" disabled={groups.length >= MAX_BATTLE_GROUPS} onClick={() => onChange([
        ...groups, { name: allied ? 'Custom ally' : 'Custom enemy', cr: null, count: 1, ...(allied ? { allyLevel: 0 } : {}) },
      ])}>{allied ? 'Add custom ally' : 'Add custom enemy'}</button>
    </div>
    {!groups.length && <p className="battle-muted">{allied ? 'No allies in this plan.' : 'Add enemies from the creature search or the map.'}</p>}
    {groups.map((group, index) => {
      const groupLabel = `${allied ? 'Ally' : 'Enemy'} ${index + 1}`;
      const xp = creatureXp(group);
      const patch = (values: Partial<BattleGroup>) => onChange(groups.map((row, i) => i === index ? { ...row, ...values } : row));
      const clearScaling = group.scaledFrom ? { scaledFrom: undefined, hp: undefined, ac: undefined, attack: undefined, traits: undefined } : {};
      return <div className="battle-group" key={index}>
        <div className="battle-group-title">
          <input aria-label={`${groupLabel} name`} maxLength={100} value={group.name} onChange={event => patch({ ...clearScaling, name: event.target.value })} />
          <button type="button" className="btn" aria-label={`Remove ${groupLabel.toLowerCase()}`} onClick={() => onChange(groups.filter((_, i) => i !== index))}>Remove</button>
        </div>
        <div className="battle-group-fields">
          <label>Count <input aria-label={`${groupLabel} count`} type="number" min={1} max={MAX_GROUP_SIZE} value={group.count || ''}
            onChange={event => patch({ count: Math.min(MAX_GROUP_SIZE, Math.max(0, Math.trunc(Number(event.target.value)))) })}
            onBlur={() => { if (!group.count) patch({ count: 1 }); }} /></label>
          <label>CR <select aria-label={`${groupLabel} CR`} value={group.cr ?? 'unknown'} onChange={event => {
            const cr = event.target.value === 'unknown' ? null : Number(event.target.value);
            patch({ ...clearScaling, cr, zeroXp: false, ...(allied ? { allyLevel: suggestedAllyLevel({ ...group, cr, zeroXp: false }) } : {}) });
          }}>
            <option value="unknown">Unknown</option>
            {CHALLENGE_RATINGS.map(cr => <option key={cr} value={cr}>{crLabel(cr)}</option>)}
          </select></label>
          {allied ? <label>Effective level <select aria-label={`${groupLabel} effective level`} value={group.allyLevel ?? 0}
            onChange={event => patch({ allyLevel: Number(event.target.value) })}>
            <option value={0}>No XP credit</option>
            {LEVELS.map(level => <option key={level} value={level}>{level}</option>)}
          </select></label> : <span className="battle-group-xp">{xp === undefined ? 'Set CR for XP' : `${formatXp(xp * group.count)} XP`}</span>}
        </div>
        {group.cr === 0 && <label className="battle-check"><input type="checkbox" checked={!!group.zeroXp} onChange={event => patch({ zeroXp: event.target.checked })} /> CR 0 worth 0 XP</label>}
        {(group.hp !== undefined || group.ac !== undefined || group.attack) && <p className="battle-profile battle-muted">
          {group.scaledFrom ? `Scaled from CR ${crLabel(group.scaledFrom.cr)}` : 'Source stats'} · {[group.hp !== undefined && `${group.hp} HP`, group.ac !== undefined && `AC ${group.ac}`,
            group.attack && `${group.attack.name} averages ${group.attack.average} damage`].filter(Boolean).join(' · ')}
        </p>}
        {!!group.traits?.length && <p className="battle-profile">{group.traits.join(' · ')}</p>}
        {group.neutralOnMap && <p className="battle-profile battle-muted">Neutral on the map</p>}
        <div className="battle-placement-actions">
          <button type="button" className="btn" disabled={!group.name.trim() || !group.count} onClick={() => prepare(group, false)}
            aria-label={`Add ${group.name} to Creatures`}>Add to Creatures</button>
          <button type="button" className="btn" disabled={!canPlace || !group.name.trim() || !group.count} onClick={() => prepare(group, true)}
            aria-label={`Place ${group.name} on map`}>Place on map</button>
        </div>
      </div>;
    })}
  </section>;
}

export function BattlePlanner({ snapshot, onClose, onPlace, paused }: {
  snapshot: StateSnapshot; onClose: () => void; onPlace: (placement: BattlePlacement) => void; paused: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const endpoint = `/api/sessions/${encodeURIComponent(snapshot.sessionCode)}/battle-plans`;
  const [draft, setDraft] = useState<BattleDraft>(() => ({ name: 'New battle', target: 'Moderate',
    partyIds: snapshot.characters.map(pc => pc.id), enemies: [], allies: [], notes: '' }));
  const [saved, setSaved] = useState<SavedBattle[]>([]);
  const [active, setActive] = useState<SavedBattle | null>(null);
  const [dirty, setDirty] = useState(false);
  const [neutralRole, setNeutralRole] = useState<NeutralBattleRole>('exclude');
  const [adviceReset, setAdviceReset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [placementMessage, setPlacementMessage] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CreatureTemplate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const pendingWrite = useRef(false);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!paused) element?.showModal();
    return () => element?.close();
  }, [paused]);
  useEffect(() => {
    const request = new AbortController();
    apiFetch(endpoint, { signal: request.signal }).then(async response => {
      if (!response.ok) throw Error('Could not load saved battles.');
      const plans: SavedBattle[] = await response.json();
      if (!request.signal.aborted) setSaved(plans);
    }).catch(() => { if (!request.signal.aborted) setMessage('Could not load saved battles.'); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [endpoint]);
  useEffect(() => {
    const term = query.trim();
    setResults([]);
    setSearchError(false);
    setSearching(!!term);
    if (!term) return;
    const request = new AbortController();
    const timer = setTimeout(() => {
      apiFetch(`/api/creatures?q=${encodeURIComponent(term)}`, { signal: request.signal }).then(async response => {
        if (!response.ok) throw Error('Creature search failed.');
        const data: { results: CreatureTemplate[] } = await response.json();
        if (!request.signal.aborted) setResults(data.results.filter(creature => !creature.objectKind));
      }).catch(() => { if (!request.signal.aborted) setSearchError(true); })
        .finally(() => { if (!request.signal.aborted) setSearching(false); });
    }, 200);
    return () => { clearTimeout(timer); request.abort(); };
  }, [query]);

  const party = snapshot.characters.filter(pc => draft.partyIds.includes(pc.id));
  const assessment = useMemo(() => assessBattle(draft, snapshot.characters.filter(pc => draft.partyIds.includes(pc.id))), [draft, snapshot.characters]);
  const mapRoster = useMemo(() => snapshot.map ? groupsFromMap(snapshot, neutralRole) : null,
    [neutralRole, snapshot.map, snapshot.tokens, snapshot.monsters, snapshot.monsterTemplates, snapshot.characters]);
  const hasBudget = assessment.combinedBudget[2] > 0;
  const hasSupport = assessment.combinedBudget[2] > assessment.partyBudget[2];
  const term = query.trim().toLowerCase();
  const templates = snapshot.monsterTemplates.filter(creature => !creature.objectKind && creature.name.toLowerCase().includes(term)).slice(0, 10);
  const candidates = [...templates.map((creature) => ({ key: creature.id, creature, source: 'Campaign' })),
    ...results.map(creature => ({ key: `${creature.source}:${creature.name}`, creature, source: creature.source === 'library' ? 'Saved library' : 'Rules' }))];

  const change = (patch: Partial<BattleDraft>) => { setDraft(current => ({ ...current, ...patch })); setDirty(true); setMessage(''); };
  const add = (side: Side, group: BattleGroup) => {
    if (!group.name) return;
    change({ [side]: [...draft[side], side === 'allies' ? { ...group, allyLevel: suggestedAllyLevel(group) } : group] });
  };
  const mayDiscard = () => !dirty || confirmAction({ title: 'Discard unsaved changes?', message: 'Changes since the last save will be discarded.', acceptLabel: 'Discard changes' });
  const close = async () => { if (!busy && await mayDiscard()) onClose(); };
  const load = async (plan?: SavedBattle) => {
    if (busy || !await mayDiscard()) return;
    setActive(plan ?? null);
    setAdviceReset(value => value + 1);
    setNeutralRole('exclude');
    setDraft(plan ?? { name: 'New battle', target: 'Moderate', partyIds: snapshot.characters.map(pc => pc.id), enemies: [], allies: [], notes: '' });
    setDirty(false);
    setMessage('');
    setPlacementMessage('');
  };
  const importMap = async () => {
    if (!mapRoster) return;
    if ((draft.enemies.length || draft.allies.length) && !await confirmAction({ title: 'Use current map combatants?',
      message: 'This replaces the enemies and allies in this draft and selects any PCs placed on the map.', acceptLabel: 'Use map combatants' })) return;
    const { enemies, allies, omitted, partyIds } = mapRoster;
    change({ enemies, allies, ...(partyIds.length ? { partyIds } : {}) });
    if (omitted) setMessage('The map exceeded the number of groups this plan can hold. Some combatants were omitted.');
    else if (!enemies.length && !allies.length) setMessage('No living enemy or friendly creatures were found on this map.');
  };
  const save = async () => {
    if (pendingWrite.current) return;
    pendingWrite.current = true;
    setBusy(true);
    setMessage('');
    try {
      const path = active ? `${endpoint}/${encodeURIComponent(active.id)}` : endpoint;
      const response = await apiFetch(path, { method: active ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...draft, partyIds: party.map(pc => pc.id), revision: active?.revision }) });
      const plan = await response.json();
      if (!response.ok) throw Error(plan.error || 'Could not save battle.');
      setActive(plan);
      setDraft(plan);
      setSaved(existing => [plan, ...existing.filter(item => item.id !== plan.id)]);
      setDirty(false);
      setMessage('Battle saved.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save battle.'); }
    finally { pendingWrite.current = false; setBusy(false); }
  };
  const remove = async () => {
    if (!active || pendingWrite.current || !await confirmAction({ title: 'Delete saved battle?', message: `Delete ${active.name} from this campaign’s saved battles?`, acceptLabel: 'Delete battle', danger: true })) return;
    pendingWrite.current = true;
    setBusy(true);
    try {
      const response = await apiFetch(`${endpoint}/${encodeURIComponent(active.id)}?revision=${active.revision}`, { method: 'DELETE' });
      if (!response.ok) throw Error((await response.json()).error || 'Could not delete battle.');
      setSaved(existing => existing.filter(item => item.id !== active.id));
      setActive(null);
      setDirty(true);
      setMessage('Saved battle deleted. The draft is still open.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not delete battle.'); }
    finally { pendingWrite.current = false; setBusy(false); }
  };

  const prepare = async (side: Side, group: BattleGroup, place: boolean) => {
    if (pendingWrite.current || (place && !snapshot.map)) return;
    pendingWrite.current = true;
    setBusy(true);
    setPlacementMessage('');
    try {
      const response = await apiFetch(`${endpoint}/prepare-creature`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group, side, neutralRole, ...(place ? { mapId: snapshot.map?.id } : {}) }) });
      const result = await response.json() as BattlePlacement & { error?: string };
      if (!response.ok) throw Error(result.error || 'Could not prepare this creature.');
      if (!place) { setPlacementMessage(result.created ? `${result.name} added to Creatures.` : `${result.name} is already in Creatures.`); return; }
      if (!result.remaining) { setPlacementMessage(`This map already has the planned number of ${result.name}.`); return; }
      onPlace(result);
    } catch (error) { setPlacementMessage(error instanceof Error ? error.message : 'Could not prepare this creature.'); }
    finally { pendingWrite.current = false; setBusy(false); }
  };

  return createPortal(<dialog ref={dialog} className="app-dialog battle-planner" aria-labelledby={title}
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); void close(); }}>
    <header className="battle-header">
      <h2 id={title}>Battle planner</h2>
      <button type="button" className="btn" disabled={busy} onClick={() => void close()}>Close</button>
    </header>
    <fieldset disabled={busy} className="battle-editor">
      <div className="battle-plan-controls">
        <label>Battle name <input value={draft.name} maxLength={100} onChange={event => change({ name: event.target.value })} /></label>
        <label>Saved battles <select value={active?.id ?? ''} disabled={loading || !saved.length} onChange={event => {
          const plan = saved.find(item => item.id === event.target.value);
          if (plan) void load(plan);
        }}>
          <option value="" disabled>{loading ? 'Loading…' : saved.length ? 'Open saved battle' : 'No saved battles'}</option>
          {saved.map(plan => <option value={plan.id} key={plan.id}>{plan.name}</option>)}
        </select></label>
        <button type="button" className="btn" onClick={() => void load()}>New battle</button>
      </div>

      <section className="battle-summary" aria-label="Difficulty estimate">
        <div className="battle-section-heading">
          <div><h3>Difficulty estimate</h3><p className="battle-muted">2024 encounter budgets</p></div>
          <label>Target difficulty <select value={draft.target} onChange={event => change({ target: event.target.value as BattleDraft['target'] })}>
            {DIFFICULTIES.map(difficulty => <option key={difficulty}>{difficulty}</option>)}
          </select></label>
        </div>
        <div className="battle-score" aria-live="polite">
          <div><small>Enemy XP{assessment.missingCr ? ' (known)' : ''}</small><strong>{formatXp(assessment.enemyXp)}</strong></div>
          <div><small>Party alone</small><strong>{assessment.partyRating}</strong></div>
          {!!assessment.allies && <div><small>With allies · estimate</small><strong>{assessment.supportedRating}</strong></div>}
        </div>
        <table className="battle-budgets">
          <thead><tr><th scope="col">XP budget</th>{DIFFICULTIES.map(d => <th key={d} scope="col" className={d === draft.target ? 'battle-target' : ''}>{d}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">Party</th>{assessment.partyBudget.map((xp, i) => <td key={i}>{formatXp(xp)}</td>)}</tr>
            {hasSupport && <tr><th scope="row">With allies</th>{assessment.combinedBudget.map((xp, i) => <td key={i}>{formatXp(xp)}</td>)}</tr>}
          </tbody>
        </table>
        {hasBudget && !assessment.missingCr && <p className="battle-budget-note">{formatXp(Math.abs(assessment.remainingXp))} XP {assessment.remainingXp >= 0 ? 'left in' : 'over'} the {draft.target.toLowerCase()} budget{hasSupport ? ' with allies' : ''}.</p>}
        {assessment.missingCr > 0 && <p className="battle-budget-note">Set CR for {assessment.missingCr} {assessment.missingCr === 1 ? 'enemy' : 'enemies'} to see the full difficulty.</p>}
        <p className="battle-budget-note">{assessment.enemies} {assessment.enemies === 1 ? 'enemy' : 'enemies'} vs. {party.length} {party.length === 1 ? 'PC' : 'PCs'}{assessment.allies ? ` and ${assessment.allies} ${assessment.allies === 1 ? 'ally' : 'allies'}` : ''}</p>
        {!!assessment.alerts.length && <div className="battle-alerts"><h4>Watch for</h4><ul>{assessment.alerts.map(alert => <li key={alert}>{alert}</li>)}</ul></div>}
      </section>

      {mapRoster && <section className="battle-map-roster" aria-label="Current map roster">
        <div className="battle-section-heading">
          <div><h3>Current map roster</h3><p className="battle-muted">{snapshot.map?.name} · {mapRoster.partyIds.length} PCs · {mapRoster.neutralCount} neutral</p></div>
          <div className="battle-advice-controls">
            <label>Neutral creatures <select value={neutralRole} onChange={event => setNeutralRole(event.target.value as NeutralBattleRole)}>
              <option value="exclude">Leave out</option>
              <option value="allies">Include as allies</option>
              <option value="enemies">Include as enemies</option>
            </select></label>
            <button type="button" className="btn" onClick={() => void importMap()}>Use current map roster</button>
          </div>
        </div>
      </section>}

      <BattleAdvicePanel key={adviceReset} endpoint={endpoint} draft={draft} snapshot={snapshot} mapRoster={mapRoster} neutralRole={neutralRole} onApply={change} />

      <section className="battle-party" aria-label="Player characters">
        <h3>Player characters</h3>
        {!snapshot.characters.length && <p className="battle-muted">Create player characters in this campaign to calculate the party’s XP budget.</p>}
        <div className="battle-party-grid">{snapshot.characters.map(pc => <label key={pc.id} className="battle-check">
          <input type="checkbox" checked={draft.partyIds.includes(pc.id)} onChange={event => change({
            partyIds: event.target.checked ? [...draft.partyIds, pc.id] : draft.partyIds.filter(id => id !== pc.id),
          })} />
          <span>{pc.name} <small className="battle-muted">Lv {pc.level} · {pc.curHp}/{pc.maxHp} HP{pc.tempHp > 0 ? ` + ${pc.tempHp} temp` : ''}</small></span>
        </label>)}</div>
      </section>

      <section aria-label="Find creatures">
        <div className="battle-section-heading"><h3>Add combatants</h3></div>
        <label>Search creatures <input type="search" value={query} maxLength={100} placeholder="Search campaign, library, or rules" onChange={event => setQuery(event.target.value)} /></label>
        {searching && <p className="battle-muted" role="status">Searching…</p>}
        {searchError && !searching && <p className="battle-muted" role="status">Library and rules search failed. Campaign templates are still available.</p>}
        {!searching && !searchError && term && !candidates.length && <p className="battle-muted">No creatures found.</p>}
        {!!candidates.length && <ul className="battle-results">{candidates.map(({ creature, key, source }) => <li key={key}>
          <span><strong>{creature.name}</strong><small>{source} · {creature.level === undefined ? 'CR unknown' : `CR ${crLabel(creature.level)}`}</small></span>
          <button type="button" className="btn" aria-label={`Add ${creature.name} as enemy (${source})`} disabled={draft.enemies.length >= MAX_BATTLE_GROUPS} onClick={() => add('enemies', groupFromCreature(creature))}>+ Enemy</button>
          <button type="button" className="btn" aria-label={`Add ${creature.name} as ally (${source})`} disabled={draft.allies.length >= MAX_BATTLE_GROUPS} onClick={() => add('allies', groupFromCreature(creature))}>+ Ally</button>
        </li>)}</ul>}
      </section>

      <div className="battle-sides">
        <GroupList side="enemies" groups={draft.enemies} onChange={enemies => change({ enemies })} canPlace={!!snapshot.map}
          prepare={(group, place) => void prepare('enemies', group, place)} />
        <div><GroupList side="allies" groups={draft.allies} onChange={allies => change({ allies })} canPlace={!!snapshot.map}
          prepare={(group, place) => void prepare('allies', group, place)} />
          {!!draft.allies.length && <p className="battle-muted">Ally support starts from the ally’s CR and is adjustable. Use no XP credit for allies offering only situational help.</p>}
        </div>
      </div>
      {placementMessage && <p className="battle-muted" role="status">{placementMessage}</p>}
      <label>DM notes <textarea value={draft.notes} maxLength={3000} rows={3} onChange={event => change({ notes: event.target.value })} /></label>
      <div className="battle-save">
        <span role="status">{message || (dirty ? 'Unsaved changes' : '')}</span>
        {active && <button type="button" className="btn" onClick={() => void remove()}>Delete saved battle</button>}
        <button type="button" className="btn primary" disabled={loading || !draft.name.trim() || [...draft.enemies, ...draft.allies].some(group => !group.name.trim() || !group.count)} onClick={() => void save()}>Save battle</button>
      </div>
    </fieldset>
  </dialog>, document.body);
}
