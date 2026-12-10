import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { config } from '../config.js';
import { generateImageWithBackup,generateApiImage,generateLocalImage,supportsNativeImageAlpha } from '../ai/imageGateway.js';
import { reportAi } from '../ai/status.js';
import { AssetQueue, LocalSourceArtRequired, ProductionError, SourceArtApprovalRequired } from './queue.js';
import {referenceArtPrompt,productionTargetHeight} from './referencePrompt.js';
import { setAssetProductionListener } from './hooks.js';
import type { AssetJob, ProducedMiniature, SourceArt } from '../../../shared/assetProduction.js';
import {runHybridPipeline} from './hybrid.js';
import {resolveAssetBlender,resolveAssetPython,warmHybridWorkers} from './hybridSupervisor.js';
import {wireCharacterAssets} from './heroTokens.js';
import {validMiniatureDetail} from '../../../shared/assetProduction.js';
import { refineMiniatureNormals } from './direct3dNormals.js';

const scripts = fileURLToPath(new URL('../../tools/asset-production/', import.meta.url));
const root = path.join(config.dataDir, 'asset-production');

/** Shell-free worker execution; output goes to the private job log, never DM chat. */
export async function runWorker(command: string, args: string[], log: string, timeoutMs = 90 * 60 * 1000,signal?:AbortSignal,finishRemote=false,env?:NodeJS.ProcessEnv) {
  signal?.throwIfAborted();
  const handle = await fs.open(log, 'a');
  try {
    signal?.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(command, args, { windowsHide: true, shell: false, stdio: ['ignore', handle.fd, handle.fd], env });
      // Hunyuan runs remotely inside a GPU thread: killing its HTTP client does
      // not stop that thread. Wait for its completion before freeing the queue.
      const abort=()=>{if(!finishRemote)child.kill();};signal?.addEventListener('abort',abort,{once:true});
      if(signal?.aborted)abort();
      const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
      const timer = setTimeout(() => { child.kill(); reject(new ProductionError('The worker timed out. Queue paused; check that its previous job has stopped before retrying.', true)); }, timeoutMs);
      child.once('error', () => { cleanup(); reject(new ProductionError('A required worker could not start. Check Python and Blender paths, then retry.')); });
      child.once('close', code => { cleanup(); signal?.aborted?reject(signal.reason):code === 0 ? resolve() : reject(new ProductionError('The 3D worker failed its generation or quality checks. Check the job log, then retry.')); });
    });
  } finally { await handle.close(); }
}

async function prepareSourceArt(job: AssetJob, progress: (stage: string) => void, signal?: AbortSignal, provider: 'auto' | 'cloud' | 'local' = 'auto'): Promise<{ refs: string; art: SourceArt }> {
  signal?.throwIfAborted();
  const work = path.join(root, job.id);
  const refs = path.join(work, `references-v${job.referenceRevision??1}`);
  await fs.mkdir(refs, { recursive: true });
  const views = ['front', 'back', 'left', 'right'] as const;
  const ready = await fs.access(path.join(refs, 'views.json')).then(() => true, () => false);
  if(!ready&&job.refreshView&&job.referenceSourceRevision){
    progress(`Refreshing ${job.refreshView} reference view`);
    const previous=path.join(work,`references-v${job.referenceSourceRevision}`);
    const source=await fs.readFile(path.join(previous,'sheet.png'));
    const panelSize=(await sharp(path.join(previous,'front.png')).metadata()).width??1024;
    const transparent=supportsNativeImageAlpha();
    const background=transparent?'Isolated on a transparent background, with no cast shadow.':'Plain white background.';
    const continuity = job.objectKind
      ? 'Show the complete prop with the same proportions, orientation, colors and materials. No base, floor or scenery.'
      : "Show the full body in a battle-ready stance. Keep the other views' proportions, equipment, colors and pose consistent.";
    const prompt=`Create only the ${job.refreshView} orthographic view of the same subject in this reference sheet. ${continuity} ${job.artBrief??''} ${background} Neutral lighting. One view only, no text or borders.`;
    const result=await generateApiImage(prompt,{width:2048,height:2048,transparentBackground:transparent},[{mimeType:'image/png',data:source.toString('base64')}],signal);
    signal?.throwIfAborted();
    if('error' in result)throw new ProductionError('The image API could not refresh this view. The existing token is kept; retry or regenerate source art.');
    const image=await fs.readFile(path.join(config.uploadsDir,path.basename(result.path)));
    const panels=await Promise.all(views.map(async view=>view===job.refreshView?sharp(image).resize(panelSize,panelSize,{fit:'contain',background:transparent?'#00000000':'#ffffff'}).png().toBuffer():fs.readFile(path.join(previous,`${view}.png`))));
    for(const [i,view]of views.entries())await fs.writeFile(path.join(refs,`${view}.png`),panels[i]);
    await sharp({create:{width:panelSize*2,height:panelSize*2,channels:transparent?4:3,background:transparent?'#00000000':'#ffffff'}}).composite(panels.map((input,i)=>({input,left:(i%2)*panelSize,top:Math.floor(i/2)*panelSize}))).png().toFile(path.join(refs,'sheet.png'));
    await fs.writeFile(path.join(refs,'views.json'),JSON.stringify({prompt,refreshedView:job.refreshView,sourceRevision:job.referenceSourceRevision,views:views.map((view,i)=>({view,sha256:createHash('sha256').update(panels[i]).digest('hex')}))},null,2));
  }else if (!ready) {
    progress(provider === 'cloud' ? 'Generating four reference views with Nano Banana' :
      provider === 'local' ? 'Generating four reference views with the local backup' : 'Generating four reference views');
    const transparent=provider!=='local'&&supportsNativeImageAlpha();
    const localPrompt=referenceArtPrompt(job);
    const apiPrompt=transparent?referenceArtPrompt(job,{transparent}):localPrompt;
    const options = { width: 2048, height: 2048, turnaround: true, transparentBackground: transparent };
    const result = provider === 'cloud' ? await generateApiImage(apiPrompt, options, [], signal) :
      provider === 'local' ? await generateLocalImage(localPrompt, options, signal) :
        await generateImageWithBackup(localPrompt, options, 'api', signal, apiPrompt);
    if ('completionUnconfirmed' in result && result.completionUnconfirmed) {
      throw new ProductionError('The local image worker did not confirm completion. Check ComfyUI before resuming the queue.', true);
    }
    signal?.throwIfAborted();
    if ('error' in result) {
      if (provider === 'cloud') {
        reportAi('Nano Banana could not complete the sheet. The local image backup will use the 3D queue.');
        throw new LocalSourceArtRequired();
      }
      throw new ProductionError('Reference art generation failed after the image backup attempts. Check AI settings and retry.');
    }
    const bytes = await fs.readFile(path.join(config.uploadsDir, path.basename(result.path)));
    const metadata = await sharp(bytes).metadata();
    if (!metadata.width || !metadata.height || metadata.width < 2048 || metadata.height < 2048 || metadata.width !== metadata.height) throw new ProductionError('The image service did not return a usable 2K square multi-view sheet. Retry with a high-resolution image model.');
    await fs.writeFile(path.join(refs, 'sheet.png'), await sharp(bytes).png().toBuffer());
    const width = Math.floor(metadata.width / 2), height = Math.floor(metadata.height / 2);
    const receipt: object[] = [];
    for (const [i, view] of views.entries()) {
      const png = await sharp(bytes).extract({ left: (i % 2) * width, top: Math.floor(i / 2) * height, width, height }).png().toBuffer();
      await fs.writeFile(path.join(refs, `${view}.png`), png);
      receipt.push({ view, width, height, sha256: createHash('sha256').update(png).digest('hex') });
    }
    await fs.writeFile(path.join(refs, 'views.json'), JSON.stringify({
      prompt:localPrompt, ...(transparent?{apiPrompt}:{}), hasAlpha:metadata.hasAlpha,
      source:result.path, views:receipt,
    }, null, 2));
  }
  signal?.throwIfAborted();
  // Fingerprint actual named image bytes. Approval cannot carry to a changed view.
  const viewBytes=await Promise.all(views.map(view=>fs.readFile(path.join(refs,`${view}.png`))));
  const sha256=createHash('sha256').update(Buffer.concat(viewBytes.map(bytes=>Buffer.from(createHash('sha256').update(bytes).digest('hex'))))).digest('hex');
  const artDir=path.join(config.uploadsDir,'miniatures');await fs.mkdir(artDir,{recursive:true});
  const prefix=`${job.family}-refs-${sha256}`;
  const sheetName=`${prefix}-sheet.png`;
  await fs.copyFile(path.join(refs,'sheet.png'),path.join(artDir,sheetName));
  await Promise.all(views.map((view,i)=>fs.writeFile(path.join(artDir,`${prefix}-${view}.png`),viewBytes[i])));
  return { refs, art: {sha256,sheetUrl:`/uploads/miniatures/${sheetName}`,views:views.map(view=>({view,url:`/uploads/miniatures/${prefix}-${view}.png`}))} };
}

export async function produceAsset(job: AssetJob, progress: (stage: string) => void, referenceArt?:(url:string)=>void,signal?:AbortSignal,localBackup=false): Promise<ProducedMiniature> {
  const { refs, art } = await prepareSourceArt(job, progress, signal, localBackup ? 'local' : 'auto');
  const { sha256 } = art;
  if(job.sourceArt?.sha256!==sha256||!job.sourceArt.approvedAt)throw new SourceArtApprovalRequired(art);
  signal?.throwIfAborted();
  const work = path.join(root, job.id), attempt = path.join(work, `attempt-${job.attempts}`);
  await fs.mkdir(attempt, { recursive: true });
  const log = path.join(attempt, 'worker.log');
  const python = resolveAssetPython();
  const blender = resolveAssetBlender();
  await runWorker(python, ['--version'], log, 10000,signal);
  await runWorker(blender, ['--version'], log, 20000,signal);
  if(job.sourceCharacterId){
    progress('Publishing character reference art');
    const front=await fs.readFile(path.join(refs,'front.png'));
    const filename=`${job.family}-front-${createHash('sha256').update(front).digest('hex').slice(0,12)}.png`;
    const artDir=path.join(config.uploadsDir,'miniatures');await fs.mkdir(artDir,{recursive:true});
    await fs.writeFile(path.join(artDir,filename),await sharp(front).resize({width:768,withoutEnlargement:true}).png().toBuffer());
    referenceArt?.(`/uploads/miniatures/${filename}`);
  }
  const hybrid=await runHybridPipeline(refs,work,sha256,progress,signal);
  progress('Correcting model shading and preparing 2K PBR textures');
  const corrected=path.join(attempt,'corrected.glb'),practical=path.join(attempt,'practical.glb');
  await runWorker(process.execPath,[path.join(scripts,'finish_normals.cjs'),hybrid.painted,corrected],log,undefined,signal);
  await runWorker(process.execPath,[path.join(scripts,'prepare_hybrid.mjs'),corrected,practical,'--crease-detail'],log,undefined,signal);
  progress('Reducing geometry and compressing textures');
  const reduced = path.join(attempt, 'reduced'), based = path.join(attempt, 'based');
  await runWorker(process.execPath, [path.join(scripts, 'reduce.mjs'), practical, reduced], log,undefined,signal);
  const reducedModel = path.join(reduced, 'model.glb');
  const fittedModel = path.join(based, `${job.family}-board-source.glb`);
  if (job.objectKind) {
    progress('Grounding and sizing the map object');
    await fs.mkdir(based, { recursive: true });
    await runWorker(blender, ['--background', '--python-exit-code', '1', '--python', path.join(scripts, 'prepare_object.py'), '--', reducedModel, fittedModel, job.family], log, undefined, signal);
  } else {
    progress('Fitting base and validating model');
    await runWorker(blender, ['--background', '--python', path.join(scripts, 'prepare_base.py'), '--', reducedModel, based, job.family, String(productionTargetHeight(job))], log, undefined, signal);
  }
  progress('Applying verified lossless texture and mesh compression');
  const output = path.join(attempt, 'model.glb');
  await runWorker(process.execPath, [path.join(scripts, 'package.mjs'), reducedModel, fittedModel, output, job.family], log,undefined,signal);
  const model = JSON.parse(await fs.readFile(path.join(attempt, 'model.json'), 'utf8')) as ProducedMiniature;
  const filename = `${job.family}-${model.sha256.slice(0, 16)}.glb`;
  const directory = path.join(config.uploadsDir, 'miniatures');
  await fs.mkdir(directory, { recursive: true });
  // Recover denser geometry from the already-painted master. No second AI call,
  // texture generation or fitting guess: retained UV landmarks verify alignment.
  // The ordinary 20k output remains usable if an unusual mesh cannot be matched.
  try{
    progress('Measuring screen-space error for close-up geometry');
    const inputs=path.join(attempt,'detail-inputs.json'),detailDir=path.join(attempt,'detail-models');
    await fs.writeFile(inputs,JSON.stringify({[job.family]:{master:corrected,current:output,baseDiameter:model.baseDiameter}}));
    await runWorker(process.execPath,[path.resolve(scripts,'../../../scripts/token-assets/trial-generated-quality.mjs'),inputs,detailDir,job.sourceCharacterId?'--pixel-character':'--pixel-creature'],log,undefined,signal);
    const details=JSON.parse(await fs.readFile(path.join(detailDir,'models.json'),'utf8')) as {tier:string;filename:string;bytes:number;triangles:number;sha256:string;minPixels:number}[];
    const high = details.find(detail => detail.tier === 'high' && detail.triangles > model.triangles);
    const workerRoot = process.env.ASSET_DIRECT3D_ROOT;
    if (high && workerRoot) {
      try {
        const refined = await refineMiniatureNormals({
          workerRoot, folder: detailDir, target: path.join(detailDir, high.filename), receipt: path.join(detailDir, `${job.family}-high.json`),
          coarse: hybrid.shape.output, front: hybrid.alignment.views.front.output, scripts, blender, log, progress, signal,
        }, runWorker);
        if (refined.bytes > 12 * 1024 * 1024) throw Error('Normal map exceeds the detail byte limit.');
        Object.assign(high, refined);
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof ProductionError && error.pauseQueue) throw error;
        await fs.appendFile(log, `\nOptional Direct3D normal bake failed: ${error instanceof Error ? error.message : String(error)}\n`);
        reportAi('Local normal-map refinement could not finish. Publishing the Hunyuan model and its measured detail tiers.');
      }
    }
    for(const detail of details){
      if(detail.triangles<=model.triangles)continue;
      const key=detail.tier==='high'?'highDetail':detail.tier==='balanced'&&job.sourceCharacterId?'balancedDetail':undefined;
      if(!key)throw Error('Unexpected detail tier');
      const detailName=`${job.family}-${key==='highDetail'?'high':'balanced'}-${detail.sha256.slice(0,16)}.glb`;
      const asset={url:`/uploads/miniatures/${detailName}`,bytes:detail.bytes,triangles:detail.triangles,sha256:detail.sha256,minPixels:detail.minPixels};
      if(!validMiniatureDetail(asset,model.triangles))throw Error('Detail budget validation failed');
      const bytes=await fs.readFile(path.join(detailDir,detail.filename));
      if(bytes.length!==asset.bytes||createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw Error('Detail file verification failed');
      await fs.writeFile(path.join(directory,`${detailName}.pending`),bytes);
      signal?.throwIfAborted();
      await fs.rename(path.join(directory,`${detailName}.pending`),path.join(directory,detailName));
      model[key]=asset;
    }
  }catch(error){
    signal?.throwIfAborted();
    if(error instanceof ProductionError&&error.pauseQueue)throw error;
    delete model.highDetail;delete model.balancedDetail;
    await fs.appendFile(log,`\nOptional detail preparation failed: ${error instanceof Error?error.message:String(error)}\n`);
    reportAi('Higher-detail geometry could not be prepared. The standard compressed model is ready and works with every graphics preset.');
  }
  await fs.copyFile(output, path.join(directory, `${filename}.pending`));
  signal?.throwIfAborted();
  await fs.rename(path.join(directory, `${filename}.pending`), path.join(directory, filename));
  return { ...model, url: `/uploads/miniatures/${filename}` };
}

let queue: AssetQueue | undefined;
export function assetQueue() {
  if (!queue) {
    queue = new AssetQueue(path.join(root, 'queue.json'), produceAsset, reportAi, {
      enabled: () => !!config.geminiApiKey && supportsNativeImageAlpha(),
      produce: async (job, progress, signal) => (await prepareSourceArt(job, progress, signal, 'cloud')).art,
    });
    wireCharacterAssets(queue);
  }
  return queue;
}
export function startAssetProduction() {
  warmHybridWorkers();
  const worker = assetQueue();
  setAssetProductionListener(creature => { worker.enqueue(creature); });
  worker.start();
}
