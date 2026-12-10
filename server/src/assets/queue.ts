import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MONSTER_MODEL_TYPES } from '../../../shared/monsterAppearance.js';
import { assetJobPending, creatureArtBrief, heroArtBrief, productionFamily, validMiniatureDetail, type AssetCreature, type AssetJob, type ProducedMiniature, type SourceArt, type SourceArtView } from '../../../shared/assetProduction.js';
import type { Character } from '../../../shared/types.js';
import { WORKSHOP_CREATURE_MODELS } from '../../../shared/workshopModels.js';

type Snapshot = { paused: boolean; jobs: AssetJob[]; models: ProducedMiniature[] };
type State = Snapshot & { activeSourceArt?: string[]; localSourceArt?: string[] };
type Producer = (job: AssetJob, progress: (stage: string) => void, referenceArt: (url:string)=>void,signal?:AbortSignal,localBackup?:boolean) => Promise<ProducedMiniature>;
type ParallelSourceArt = {
  enabled: () => boolean;
  produce: (job: AssetJob, progress: (stage: string) => void, signal: AbortSignal) => Promise<SourceArt>;
};
const SOURCE_ART_CONCURRENCY = 3;
const craftOwner = (job: AssetJob) => job.sourceCharacterId ? `hero:${job.sourceCharacterId}` :
  job.sourceMonsterId ? `monster:${job.sourceMonsterId}` : undefined;

/** Durable, deduplicated queue. No timers or GPU jobs run until explicitly started. */
export class AssetQueue {
  private state: State;
  private started = false;
  private current = new Map<string, AbortController>();
  onCancelled:(job:AssetJob)=>void=()=>{};
  /** Called after a model is published (the public catalog changed). */
  onCatalogChange: () => void = () => {};
  onReferenceArt:(job:AssetJob,url:string)=>void=()=>{};
  onModelReady:(job:AssetJob,model:ProducedMiniature)=>void=()=>{};
  onCharacterChange:(sessionId:string)=>void=()=>{};
  constructor(private file: string, private produce: Producer, private notice: (message: string) => void = () => {}, private parallelSourceArt?: ParallelSourceArt) {
    this.state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { paused: false, jobs: [], models: [] };
    for (const job of this.state.jobs) if (job.state === 'running'||job.state==='cancelling') {
      const cancelled = job.state === 'cancelling';
      job.state = cancelled ? 'cancelled' : 'failed';
      job.stage = cancelled ? 'Cancelled' : 'Interrupted';
      if (this.state.activeSourceArt?.includes(job.id)) {
        if (!cancelled) job.error = 'Server restarted during source art generation. Retry when you are ready.';
      } else {
        // Keep the queue paused if a previously submitted GPU job might still be running.
        job.error = 'Server restarted during production. Check the 3D worker before resuming the queue.';
        this.state.paused = true;
      }
    }
    delete this.state.activeSourceArt;
  }
  private save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.state, null, 2));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }
  private announce(message: string) { try { this.notice(message); } catch { /* notices cannot break persistence */ } }
  start() { this.started = true; this.save(); void this.drain(); }
  snapshot(): Snapshot {
    const { paused, jobs, models } = this.state;
    return structuredClone({ paused, jobs, models });
  }
  enqueue(creature: AssetCreature, options?: { newModel: boolean; notes?: string }): AssetJob | undefined {
    if (creature.objectKind && !options?.newModel) return;
    const previousSubject = this.state.jobs.find(j => j.family === creature.modelType)?.subjectFamily;
    const subjectFamily = creature.objectKind ? `object-${creature.objectKind}` :
      productionFamily(options?.newModel ? { ...creature, modelType: previousSubject ?? (creature.modelType === 'none' ? '' : creature.modelType) } : creature);
    if (!subjectFamily) return;
    if (options?.newModel && !creature.id) return;
    const pending = options?.newModel && this.state.jobs.find(j => j.sourceMonsterId === creature.id && assetJobPending(j));
    if (pending) return { ...pending };
    const family = options?.newModel ? `${subjectFamily.slice(0, 30)}-custom-${randomUUID().slice(0, 8)}` : subjectFamily;
    if (!options?.newModel && (MONSTER_MODEL_TYPES.includes(family as typeof MONSTER_MODEL_TYPES[number]) ||
      WORKSHOP_CREATURE_MODELS.has(family) || this.state.models.some(m => m.id === family))) return;
    const existing = this.state.jobs.find(j => j.family === family);
    if (existing) return { ...existing };
    // Bound accidental bulk imports without evicting useful completed records.
    if (this.state.jobs.filter(j => assetJobPending(j)).length >= 100) return;
    const job: AssetJob = { id: randomUUID(), family, subjectFamily, objectKind: creature.objectKind, artBrief: creatureArtBrief(creature, options?.notes), sourceMonsterId: options?.newModel ? creature.id : undefined, state: 'queued', stage: 'Waiting', attempts: 0, updatedAt: new Date().toISOString() };
    this.state.jobs.push(job); this.save(); this.announce(`3D ${family}: queued. The 2D token remains available.`);
    void this.drain(); return { ...job };
  }
  pause(paused: boolean) { this.state.paused = paused; this.save(); if (!paused) void this.drain(); }
  enqueueCharacter(hero:Character,appearance:string,initial=false,heldWeapon?:string,requestedBy?:string):AssetJob|undefined {
    const previous=this.state.jobs.filter(j=>j.sourceCharacterId===hero.id).at(-1);
    const pending = this.state.jobs.find(j => j.sourceCharacterId === hero.id && assetJobPending(j));
    if (pending) return { ...pending };
    if (previous && initial) return { ...previous };
    if(this.state.jobs.filter(j=>assetJobPending(j)).length>=100)return;
    const slug=hero.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,20)||'adventurer';
    const job:AssetJob={id:randomUUID(),family:`hero-${slug}-${randomUUID().slice(0,8)}`,subjectFamily:hero.race.toLowerCase(),
      sourceCharacterId:hero.id,sourceModelType:hero.modelType,sourceIcon:hero.icon,heightInches:hero.heightInches,heldWeapon,artBrief:heroArtBrief(hero,appearance,heldWeapon),state:'queued',stage:'Waiting',attempts:0,updatedAt:new Date().toISOString(),
      ...(requestedBy?{requestedBy,requestedAt:new Date().toISOString()}:{})};
    this.state.jobs.push(job);this.save();this.announce('Character token crafting queued. The character remains playable.');void this.drain();return {...job};
  }
  publishImported(model:ProducedMiniature){
    this.state.models.push(model);this.save();try{this.onCatalogChange();}catch{/* next catalog fetch recovers */}
  }
  /** Drop a model from the public catalog (e.g. a replaced upload); returns it. */
  removeModel(id:string):ProducedMiniature|undefined{
    const model=this.state.models.find(m=>m.id===id);if(!model)return;
    this.state.models=this.state.models.filter(m=>m.id!==id);this.save();
    try{this.onCatalogChange();}catch{/* next catalog fetch recovers */}
    return model;
  }
  /** Record that a job's finished token art was applied to its character. */
  markIconApplied(jobId:string){
    const job=this.state.jobs.find(j=>j.id===jobId);if(!job||job.iconApplied)return;
    job.iconApplied=true;this.save();
  }
  retry(id: string): boolean {
    const job = this.state.jobs.find(j => j.id === id);
    if (!job || job.state !== 'failed' || this.hasOtherPendingCraft(job)) return false;
    job.state = 'queued'; job.stage = 'Waiting'; delete job.error;
    this.clearLocalSourceArt(id);
    this.save(); void this.drain(); return true;
  }
  approveArt(id:string,sha256:string):boolean {
    const job=this.state.jobs.find(j=>j.id===id);
    if(!job||job.state!=='awaiting_approval'||!job.sourceArt||job.sourceArt.sha256!==sha256)return false;
    job.sourceArt.approvedAt=new Date().toISOString();job.state='queued';job.stage='Approved · waiting for 3D worker';job.updatedAt=new Date().toISOString();
    this.save();void this.drain();return true;
  }
  regenerateArt(id:string,artBrief?:string,unlimited=false,heldWeapon?:string,options:{heightInches?:number;view?:SourceArtView;sourceIcon?:string;sourceModelType?:string;expectedRevision?:number}={}):boolean {
    const job=this.state.jobs.find(j=>j.id===id);
    if(!job||!['awaiting_approval','failed','ready','cancelled'].includes(job.state))return false;
    const previousRevision=job.referenceRevision??1;
    if(options.expectedRevision!==undefined&&options.expectedRevision!==previousRevision)return false;
    if(this.hasOtherPendingCraft(job))return false;
    if(options.view&&(!['front','back','left','right'].includes(options.view)||!job.sourceArt))return false;
    // Bound paid revisions as well as new hero jobs; approval/retry are free.
    if(!unlimited&&(job.referenceRevision??1)>=3)throw new Error('Three art versions have been requested. Ask the DM to regenerate another.');
    job.referenceRevision=previousRevision+1;
    job.refreshView=options.view;job.referenceSourceRevision=options.view?previousRevision:undefined;
    this.clearLocalSourceArt(id);
    delete job.sourceArt;delete job.error;
    if(artBrief)job.artBrief=artBrief;
    if(heldWeapon!==undefined)job.heldWeapon=heldWeapon;
    if(options.heightInches!==undefined)job.heightInches=options.heightInches;
    if(options.sourceIcon!==undefined)job.sourceIcon=options.sourceIcon;
    if(options.sourceModelType!==undefined)job.sourceModelType=options.sourceModelType;
    job.state='queued';job.stage='Waiting for new source art';job.updatedAt=new Date().toISOString();
    this.save();void this.drain();return true;
  }
  cancel(id:string):boolean {
    const job=this.state.jobs.find(j=>j.id===id);
    if(!job||!['queued','running','awaiting_approval','failed'].includes(job.state))return false;
    const active=this.current.get(id);
    job.state=active?'cancelling':'cancelled';job.stage=active?'Cancelling · waiting for the active worker to stop':'Cancelled';delete job.error;job.updatedAt=new Date().toISOString();
    if (!active) this.clearLocalSourceArt(id);
    this.save();try{this.onCancelled({...job});}catch{/* Existing token remains usable. */}
    active?.abort();
    this.announce('Token crafting cancelled. Existing models are kept. A submitted 3D operation may finish before the next job starts.');return true;
  }
  private clearLocalSourceArt(id: string) {
    this.state.localSourceArt = this.state.localSourceArt?.filter(value => value !== id);
  }
  private hasOtherPendingCraft(job: AssetJob): boolean {
    const owner = craftOwner(job);
    return !!owner && this.state.jobs.some(other => other.id !== job.id && craftOwner(other) === owner && assetJobPending(other));
  }
  private drain() {
    if (!this.started || this.state.paused) return;
    const parallel = this.parallelSourceArt?.enabled();
    const activeOwners = new Set(this.state.jobs.filter(job => this.current.has(job.id)).map(craftOwner));
    const activeCloud = this.state.activeSourceArt?.length ?? 0;
    let cloudSlots = SOURCE_ART_CONCURRENCY - activeCloud;
    let localFree = this.current.size === activeCloud;
    for (const job of this.state.jobs) {
      const owner = craftOwner(job);
      if (job.state !== 'queued' || (owner && activeOwners.has(owner))) continue;
      const cloud = !!parallel && !job.sourceArt?.approvedAt && !this.state.localSourceArt?.includes(job.id);
      if (cloud ? cloudSlots <= 0 : !localFree) continue;
      if (cloud) cloudSlots--;
      else localFree = false;
      if (owner) activeOwners.add(owner);
      void this.run(job, cloud);
    }
  }
  private async run(job: AssetJob, cloud: boolean) {
    const controller = new AbortController();
    const { signal } = controller;
    const localBackup = !cloud && !!this.state.localSourceArt?.includes(job.id);
    this.current.set(job.id, controller);
    if (cloud) (this.state.activeSourceArt ??= []).push(job.id);
    job.state = 'running'; job.attempts++; job.updatedAt = new Date().toISOString(); this.save();
    const progress = (stage: string) => {
      if (signal.aborted) return;
      job.stage = stage; job.updatedAt = new Date().toISOString(); this.save();
      this.announce(`3D ${job.family}: ${stage}.`);
    };
    try {
      if (cloud) throw new SourceArtApprovalRequired(await this.parallelSourceArt!.produce({ ...job }, progress, signal));
      const model = await this.produce({ ...job }, progress, url => {
        if (signal.aborted || !url.startsWith('/uploads/miniatures/')) return;
        job.tokenIcon = url; this.save();
        try { this.onReferenceArt({ ...job }, url); } catch { /* recovered on restart */ }
      }, signal, localBackup);
      signal.throwIfAborted();
      if (model.id !== job.family || !model.url.startsWith('/uploads/miniatures/') || !(model.bytes > 0) || !(model.triangles > 0)) throw Error('Model publication validation failed.');
      for (const detail of [model.highDetail, model.balancedDetail]) {
        if (detail && !validMiniatureDetail(detail, model.triangles)) throw Error('Model detail publication validation failed.');
      }
      this.state.models = [...this.state.models.filter(m => m.id !== model.id), model];
      job.state = 'ready'; job.stage = 'Ready'; delete job.error;
      try { this.onModelReady({ ...job }, model); } catch { /* recovered on restart */ }
      try { this.onCatalogChange(); } catch { /* a listener cannot break the queue */ }
      this.announce(`3D ${job.family}: ready. Matching tokens will load the model automatically.`);
    } catch (error) {
      if (error instanceof ProductionError && error.pauseQueue) this.state.paused = true;
      if (signal.aborted) {
        job.state = 'cancelled'; job.stage = 'Cancelled'; delete job.error;
        if (error instanceof ProductionError && error.pauseQueue) job.error = 'The worker did not confirm completion. Check it before resuming the queue.';
      } else if (error instanceof SourceArtApprovalRequired) {
        job.sourceArt = error.art; job.state = 'awaiting_approval';
        job.stage = 'Review the four views before creating the 3D model'; delete job.error;
        this.announce('Source art ready. Review all four views and approve to start 3D generation.');
      } else if (cloud && error instanceof LocalSourceArtRequired) {
        (this.state.localSourceArt ??= []).push(job.id);
        job.state = 'queued'; job.stage = 'Waiting for the local image worker';
      } else {
        job.state = 'failed'; job.stage = 'Needs attention';
        job.error = error instanceof ProductionError ? error.message : 'Production failed. Check the worker log, then retry from token info.';
        this.announce(`3D ${job.family}: ${job.error} The 2D token is unchanged.`);
      }
    } finally {
      if (cloud) this.state.activeSourceArt = this.state.activeSourceArt?.filter(id => id !== job.id);
      else if (localBackup) this.clearLocalSourceArt(job.id);
      this.current.delete(job.id);
      job.updatedAt = new Date().toISOString(); this.save();
      queueMicrotask(() => this.drain());
    }
  }
}
export class ProductionError extends Error {
  constructor(message: string, readonly pauseQueue = false) { super(message); }
}
/** Expected queue checkpoint, not a production failure or global pause. */
export class SourceArtApprovalRequired extends Error {
  constructor(readonly art:SourceArt){super('Source art approval required.');}
}
/** The cloud request ended and its backup may use the serial local worker. */
export class LocalSourceArtRequired extends Error {}
