import { useCallback, useEffect, useRef, useState } from 'react';
import type { Monster } from '../../../shared/types';
import { productionFamily, type AssetJob, type SourceArtView } from '../../../shared/assetProduction';
import { apiFetch } from '../lib/api';
import { resolveMiniature, useMiniatureCatalog } from '../lib/miniatures';
import { useStore } from '../state/socket';
import {ModelUploadControl} from './ModelUploadControl';
import {SourceArtReview} from './SourceArtReview';
import {assetJobPending} from '../../../shared/assetProduction';

/** Private job names/status never go to the player catalog or player UI. */
export function AssetProductionStatus({ monster, initiallyExpanded=false }: { monster: Monster; initiallyExpanded?: boolean }) {
  const role = useStore(s => s.snapshot?.role);
  const updateMonster = useStore(s => s.updateMonster);
  const [notes, setNotes] = useState('');
  const [requestOpen,setRequestOpen]=useState(initiallyExpanded);
  const [state, setState] = useState<{ jobs: AssetJob[]; paused: boolean }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const statusRequest = useRef(0);
  useMiniatureCatalog();
  const refresh = useCallback(async (clearError = true) => {
    if (role !== 'dm') return;
    const request = ++statusRequest.current;
    try {
      const response = await apiFetch('/api/assets/jobs', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error('Could not read 3D job status.');
      const next = await response.json();
      if (request === statusRequest.current) {
        setState(next);
        if (clearError) setError('');
      }
    } catch { if (request === statusRequest.current) setError('3D job status temporarily unavailable.'); }
  }, [role]);
  useEffect(() => { void refresh(); const timer = setInterval(() => { void refresh(); }, 5000); return () => clearInterval(timer); }, [refresh]);
  useEffect(() => { setNotes(''); }, [monster.id]);
  const family = productionFamily(monster);
  if (role !== 'dm') return null;
  const model = resolveMiniature(monster.name, 'monster', monster);
  const custom = state?.jobs.filter(j => j.sourceMonsterId === monster.id).at(-1);
  const job = custom ?? state?.jobs.find(j => j.family === family);
  const action = async (url: string, body: object) => {
    if (submitting.current) return;
    submitting.current = true;
    statusRequest.current++;
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) { const result = await response.json(); throw Error(result.error || 'Could not update the 3D job.'); }
      const result = await response.json() as { job?: AssetJob | null };
      if (result.job) {
        const updated = result.job;
        setState(current => current && {
          ...current,
          jobs: current.jobs.some(job => job.id === updated.id) ?
            current.jobs.map(job => job.id === updated.id ? updated : job) : [...current.jobs, updated],
        });
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update the 3D job. Try again.'); }
    finally {
      await refresh(false);
      submitting.current = false;
      setBusy(false);
    }
  };
  const regenerate = (view?: SourceArtView) => {
    if (job) void action(`/api/assets/jobs/${job.id}/art`, { action: 'regenerate', notes, view, expectedRevision: job.referenceRevision ?? 1 });
  };
  return <div className="asset-production-status" aria-live="polite">
    <small>{job ? `3D ${job.state}: ${job.stage}` : model ? '3D model ready' : '2D placeholder · no 3D model yet'}{state?.paused ? ' · Queue paused' : ''}</small>
    {job?.error && <small>{job.error}</small>}
    {error && <small role="alert">{error}</small>}
    {job&&<SourceArtReview job={job} busy={busy} onApprove={()=>void action(`/api/assets/jobs/${job.id}/art`,{action:'approve',sha256:job.sourceArt?.sha256})} onRegenerate={()=>regenerate()} onRefresh={regenerate}/>}
    <div>
      {!model && !job && family && <button disabled={busy} onClick={() => void action('/api/assets/queue', { monsterId: monster.id })}>Create 3D model</button>}
      {custom?.state === 'ready' && monster.modelType !== custom.family && <button onClick={() => updateMonster({ monsterId: monster.id, modelType: custom.family })}>Use this model</button>}
      {job?.state === 'failed' && <button disabled={busy} onClick={() => void action(`/api/assets/jobs/${job.id}/retry`, {})}>Retry 3D</button>}
      {job&&(assetJobPending(job)||job.state==='failed')&&<button disabled={busy} onClick={()=>void action(`/api/assets/jobs/${job.id}/art`,{action:'cancel'})}>Cancel crafting</button>}
      {state && <button disabled={busy} title="Pausing lets active source art and 3D jobs finish and holds queued jobs." onClick={() => void action('/api/assets/pause', { paused: !state.paused })}>{state.paused ? 'Resume 3D queue' : 'Pause 3D queue'}</button>}
    </div>
    <details open={requestOpen} onToggle={e=>setRequestOpen(e.currentTarget.open)}>
      <summary>New 3D model</summary>
      <small>{monster.objectKind ? 'Describe the prop’s shape, materials, and colors.' : 'Creates source art using this token’s weapons, attacks, and armor details.'} Review all four views before approving 3D generation. Keeps the current model until you choose Use this model.</small>
      {monster.objectKind === 'door' && <small>Creates a static door model. Doors linked to walls use their Map Features marker.</small>}
      <label>Appearance notes (optional)<textarea aria-label="3D appearance notes" maxLength={600} value={notes} onChange={e => setNotes(e.target.value)} placeholder={monster.objectKind ? 'For example, weathered oak with brass hinges' : 'For example, chainmail with a crossbow held ready'} /></label>
      <button disabled={!state || busy || !!(custom && assetJobPending(custom))} onClick={() => void action('/api/assets/queue', { monsterId: monster.id, newModel: true, notes, expectedJobId: custom?.id ?? null })}>Generate new 3D model</button>
    </details>
    {!monster.objectKind&&<ModelUploadControl key={monster.id} kind="monster" id={monster.id}/>}
  </div>;
}
