import { useEffect, useRef, useState } from 'react';
import type { BattleDraft } from '../../../shared/battlePlanner';
import type { BattleAdjustment, BattleAdvice, BattleAdviceOption } from '../../../shared/battleAdvice';
import { crLabel } from '../../../shared/creatureScaling';
import type { StateSnapshot } from '../../../shared/types';
import { apiFetch } from '../lib/api';
import { confirmAction } from '../lib/dialogs';
import type { groupsFromMap, NeutralBattleRole } from '../../../shared/battleGroups';

type Props = {
  endpoint: string;
  draft: BattleDraft;
  snapshot: StateSnapshot;
  mapRoster: ReturnType<typeof groupsFromMap> | null;
  neutralRole: NeutralBattleRole;
  onApply: (patch: Partial<BattleDraft>) => void;
};
type AdviceResult = { input: string; advice: BattleAdvice };
const xp = new Intl.NumberFormat();

export function BattleAdvicePanel({ endpoint, draft, snapshot, mapRoster, neutralRole, onApply }: Props) {
  const mapId = snapshot.map?.id;
  const initialSource = mapId ? 'map' : 'draft';
  const [selectedSource, setSource] = useState<'map' | 'draft'>(initialSource);
  const [adjustment, setAdjustment] = useState<BattleAdjustment>('any');
  const source = mapId ? selectedSource : 'draft';
  const [result, setResult] = useState<AdviceResult>();
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const request = useRef<AbortController>();
  const mapWrite = useRef(false);
  useEffect(() => () => { request.current?.abort(); request.current = undefined; }, []);

  // Compare group profiles rather than token positions so panning and movement
  // leave advice intact while a changed roster or injured PC invalidates it.
  const roster = source === 'map' ? mapRoster : null;
  const partyIds = roster?.partyIds.length ? roster.partyIds : draft.partyIds;
  const party = snapshot.characters.filter(pc => partyIds.includes(pc.id))
    .map(({ id, level, curHp, maxHp, tempHp, armorClass }) => [id, level, curHp, maxHp, tempHp, armorClass]);
  const input = JSON.stringify({ source, adjustment, mapId, neutralRole, target: draft.target, party,
    enemies: roster?.enemies ?? draft.enemies, allies: roster?.allies ?? draft.allies });
  const latestInput = useRef(input);
  latestInput.current = input;
  const stale = result && result.input !== input;
  const missingCr = source === 'draft' && draft.enemies.some(group => group.cr === null);

  const suggest = async (autoScale = false) => {
    if (request.current || mapWrite.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setStatus('');
    setError('');
    setResult(undefined);
    try {
      const response = await apiFetch(`${endpoint}/suggest`, { method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, adjustment, mapId, neutralRole, draft: { ...draft, notes: '' } }) });
      const data = await response.json() as BattleAdvice & { error?: string };
      if (!response.ok) throw Error(data.error || 'Could not get battle suggestions.');
      if (controller.signal.aborted) return;
      const next = { input, advice: data };
      setResult(next);
      if (autoScale && latestInput.current === input) {
        const choice = data.options.find(option => option.mapApplication && option.rating === draft.target);
        if (choice) await applyToMap(next, choice);
        else setStatus('No automatic CR change reaches the target difficulty on this map.');
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not get battle suggestions.');
    } finally {
      if (request.current === controller) {
        request.current = undefined;
        setBusy(false);
      }
    }
  };
  const apply = async (option: BattleAdviceOption) => {
    if (!result || mapWrite.current || result.input !== latestInput.current) return;
    const roster = result.advice.mapRoster;
    if (roster && (draft.enemies.length > 0 || draft.allies.length > 0) && !await confirmAction({ title: 'Apply this map suggestion?',
      message: 'This copies the map roster into the draft and applies the suggested enemy changes.', acceptLabel: 'Apply to draft' })) return;
    if (mapWrite.current || result.input !== latestInput.current) return;
    onApply(roster ? { ...roster, enemies: option.enemies } : { enemies: option.enemies });
    setSource('draft');
    setResult(undefined);
  };
  const applyToMap = async (result: AdviceResult, option: BattleAdviceOption) => {
    const change = option.crChange;
    const names = option.mapApplication?.creatureNames;
    const { mapRevision, mapName, currentXp } = result.advice;
    if (!change || !names?.length || !mapRevision || !mapId || mapWrite.current || result.input !== latestInput.current) return;
    const targets = names.length <= 4 ? names.join(', ') : `${names.length} × ${change.name}`;
    mapWrite.current = true;
    setApplying(true);
    setStatus('');
    setError('');
    try {
      if (!await confirmAction({
        title: 'Apply CR to map?',
        message: `Set ${targets} to CR ${crLabel(change.after.cr)} on ${mapName}. Encounter XP goes from ${xp.format(currentXp)} to ${xp.format(option.xp)} (${option.rating}). Remaining HP adjusts proportionally.`,
        acceptLabel: 'Apply CR to map',
      })) return;
      if (result.input !== latestInput.current) return;
      const response = await apiFetch(`${endpoint}/apply-map-cr`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          mapId, mapRevision, neutralRole, groupIndex: change.groupIndex, count: change.count, cr: change.after.cr,
          draft: { ...draft, notes: '' },
        }) });
      const data = await response.json() as { changed: number; error?: string };
      if (!response.ok) {
        if (response.status === 409) setResult(undefined);
        throw Error(data.error || 'Could not apply CR to the map.');
      }
      setResult(undefined);
      setStatus(`Updated ${data.changed} ${data.changed === 1 ? 'creature' : 'creatures'} on ${mapName} to CR ${crLabel(change.after.cr)}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not apply CR to the map.');
    } finally {
      mapWrite.current = false;
      setApplying(false);
    }
  };

  return <section className="battle-advice" aria-label="AI battle assist">
    <div className="battle-section-heading">
      <h3>AI battle assist</h3>
      <div className="battle-advice-controls">
        <label>Evaluate <select value={source} disabled={applying} onChange={event => { setSource(event.target.value as 'map' | 'draft'); setError(''); setStatus(''); }}>
          {mapId && <option value="map">Current map</option>}
          <option value="draft">Battle draft</option>
        </select></label>
        <label>Adjust <select value={adjustment} disabled={applying} onChange={event => { setAdjustment(event.target.value as BattleAdjustment); setError(''); setStatus(''); }}>
          <option value="any">Any changes</option>
          <option value="cr">CR only</option>
        </select></label>
        <button type="button" className="btn" disabled={busy || applying || missingCr || !draft.name.trim()} onClick={() => void suggest()}>
          {busy ? 'Checking…' : 'Suggest changes'}
        </button>
        {source === 'map' && adjustment === 'cr' && <button type="button" className="btn"
          disabled={busy || applying || !draft.name.trim()} onClick={() => void suggest(true)}>Auto-scale to target</button>}
        {busy && !applying && <button type="button" className="btn" onClick={() => request.current?.abort()}>Cancel</button>}
      </div>
    </div>
    {mapId && source === 'map' && <p className="battle-muted">Reads the placed roster on {snapshot.map?.name}, including DM-hidden enemies. Everyone on this map is considered one encounter.</p>}
    {adjustment === 'cr' && <p className="battle-muted">Adjusts challenge ratings while keeping the same roster.</p>}
    {missingCr && <p className="battle-muted">Set the missing enemy CR before getting suggestions.</p>}
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
    {stale && <p role="status">The roster or suggestion settings changed. Run the suggestions again.</p>}
    {result && !stale && <>
      <p role="status">{result.advice.source === 'map' ? result.advice.mapName : 'Battle draft'} · {xp.format(result.advice.currentXp)} XP / {xp.format(result.advice.targetXp)} XP budget</p>
      {!result.advice.options.length && <p className="battle-muted">{adjustment === 'cr'
        ? 'No CR adjustment from a matching stat block would bring this roster closer to the target.' : 'No change suggested for this target.'}</p>}
      {!!result.advice.options.length && !result.advice.aiUsed && <p className="battle-muted">Budget suggestions are available. AI commentary is unavailable.</p>}
      <div className="battle-advice-options">{result.advice.options.map((option, index) => <article key={index}>
        <h4>{option.changes.join(' · ')}</h4>
        <p>{xp.format(option.xp)} XP · {option.rating}</p>
        {option.crChange && <p className="battle-muted">Per creature · {option.crChange.before.hp} → {option.crChange.after.hp} HP · AC {option.crChange.before.ac} → {option.crChange.after.ac}
          {option.crChange.before.attack && option.crChange.after.attack && <> · Average damage on a hit or failed save {option.crChange.before.attack.average} → {option.crChange.after.attack.average}</>}</p>}
        {option.explanation && <p>{option.explanation}</p>}
        {option.alerts.length > 0 && <ul>{option.alerts.map(alert => <li key={alert}>{alert}</li>)}</ul>}
        <div className="battle-advice-actions">
          <button type="button" className="btn" disabled={applying} onClick={() => void apply(option)}>Apply to draft</button>
          {option.mapApplication && <button type="button" className="btn" disabled={applying} onClick={() => void applyToMap(result, option)}>Apply CR to map</button>}
        </div>
      </article>)}</div>
    </>}
  </section>;
}
