import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import type { runWorker } from './production.js';

type BakeInput = {
  workerRoot: string;
  folder: string;
  target: string;
  receipt: string;
  coarse: string;
  front: string;
  scripts: string;
  blender: string;
  log: string;
  progress: (stage: string) => void;
  signal?: AbortSignal;
};

/** Keep Direct3D off the board mesh. Its full donor exists only in the private
 * job directory, and only the close-up tier receives the tangent normal map. */
export async function refineMiniatureNormals(input: BakeInput, run: typeof runWorker) {
  const { workerRoot, folder, target, receipt, coarse, front, scripts, blender, log, progress, signal } = input;
  const root = path.resolve(workerRoot);
  const python = process.env.ASSET_DIRECT3D_PYTHON ??
    path.join(root, process.platform === 'win32' ? '.runtime/Scripts/python.exe' : '.runtime/bin/python');
  const model = process.env.ASSET_DIRECT3D_MODEL ?? path.join(root, 'models', 'Direct3D-V3');
  const entry = path.join(root, 'worker.py');
  await Promise.all([python, model, entry].map(filename => fs.access(filename)));
  const env = { ...process.env, HF_HUB_OFFLINE: '1', PYTHONUNBUFFERED: '1' };
  const cache = process.env.ASSET_DIRECT3D_HF_HOME;
  if (cache) Object.assign(env, { HF_HOME: cache });
  const filter = path.join(scripts, 'clean_direct3d_donor.py');
  const script = path.join(scripts, 'direct3d_normals.mjs');
  const scratch = await fs.mkdtemp(path.join(folder, 'normal-bake-'));
  try {
    const rawDonor = path.join(scratch, 'raw.glb');
    const donor = path.join(scratch, 'clean.glb');
    const config = path.join(scratch, 'direct3d.json');
    const normalizedTarget = path.join(scratch, 'target.glb');
    const placement = path.join(scratch, 'fit.json');
    const rawNormalMap = path.join(scratch, 'raw-normal.png');
    const normalMap = path.join(scratch, 'normal.png');
    await run(process.execPath, [script, 'prepare', coarse, target, receipt, normalizedTarget, placement], log, undefined, signal);
    await fs.writeFile(config, JSON.stringify({
      model, image: front, coarse_mesh: coarse, output: rawDonor,
      resolution: 1536, max_tokens: 230000, token_fit: 'preserve_scale',
      steps: 8, guidance: 4, seed: 923300, dtype: 'fp16', use_alpha: true,
      stage_mode: 'single_stage', accel_mode: 'lossless', attention_backend: 'efficient',
      surface_extraction: 'marching_cubes', offline: true,
    }, null, 2));
    progress('Refining close-up surface detail locally with Direct3D');
    await run(python, [entry, '--config', config], log, undefined, signal, false, env);
    await run(python, [filter, 'clean', rawDonor, donor], log, undefined, signal, false, env);
    progress('Baking a 1K normal map for the close-up model');
    await run(blender, ['--background', '--python-exit-code', '1', '--python', path.join(scripts, 'bake_direct3d_normals.py'), '--',
      donor, normalizedTarget, placement, rawNormalMap], log, undefined, signal);
    await run(python, [filter, 'filter', rawNormalMap, normalMap], log, undefined, signal, false, env);
    const filename = 'high-with-normals.glb';
    await run(process.execPath, [script, 'attach', target, normalMap, path.join(folder, filename)], log, undefined, signal);
    const bytes = await fs.readFile(path.join(folder, filename));
    return { filename, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  } finally {
    await fs.rm(scratch, { recursive: true, force: true, maxRetries: 3 }).catch(error =>
      fs.appendFile(log, `\nCould not remove temporary normal-baking files: ${String(error)}\n`).catch(() => {}));
  }
}
