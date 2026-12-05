import { describe, expect, it } from 'vitest';
import {
  buildComfyLaunchArgs,
  canAutoStartComfy,
  parseLocalWorkerPort,
  resolveAssetBlender,
  resolveAssetPython,
  resolveHybridWorkerSpec,
} from './assets/hybridSupervisor.js';

describe('hybridSupervisor', () => {
  it('respects explicit ASSET_PYTHON and ASSET_BLENDER overrides and discovers host binaries', () => {
    expect(resolveAssetPython({ ASSET_PYTHON: 'C:/custom/python.exe' })).toBe('C:/custom/python.exe');
    expect(resolveAssetBlender({ ASSET_BLENDER: 'C:/custom/blender.exe' })).toBe('C:/custom/blender.exe');
    expect(resolveAssetPython({})).toBeTruthy();
    expect(resolveAssetBlender({})).toBeTruthy();
  });

  it('refuses auto-start during test runs, disabled flags, non-loopback hosts, and sentinel ports', () => {
    expect(parseLocalWorkerPort('http://127.0.0.1:42005', { VITEST: 'true' })).toBeNull();
    expect(parseLocalWorkerPort('http://127.0.0.1:42005', { HUNYUAN_AUTO_START: '0' })).toBeNull();
    expect(parseLocalWorkerPort('http://127.0.0.1:42005', { PLACEHOLDER_MODELS: '1' })).toBeNull();
    expect(parseLocalWorkerPort('http://127.0.0.1:1', {})).toBeNull();
    expect(parseLocalWorkerPort('http://shape', {})).toBeNull();
    expect(parseLocalWorkerPort('http://192.168.1.50:42005', {})).toBeNull();
    expect(parseLocalWorkerPort('http://127.0.0.1:42005', {})).toBe(42005);
    expect(parseLocalWorkerPort('http://localhost:42004', {})).toBe(42004);
  });

  it('returns null launch specs when nonexistent roots are supplied', () => {
    expect(resolveHybridWorkerSpec('shape', 42005, { HUNYUAN_SHAPE_ROOT: 'C:/nonexistent-hunyuan-root' })).toBeNull();
    expect(resolveHybridWorkerSpec('paint', 42004, { HUNYUAN_PAINT_ROOT: 'C:/nonexistent-hunyuan-root' })).toBeNull();
  });

  it('builds memory-safe ComfyUI launch args matching Visual Reader', () => {
    const args = buildComfyLaunchArgs('C:/ComfyUI/main.py', 8188);
    expect(args).toContain('--lowvram');
    expect(args).toContain('--cache-none');
    expect(args).toContain('--disable-pinned-memory');
    expect(args.slice(args.indexOf('--vram-headroom'), args.indexOf('--vram-headroom') + 2)).toEqual([
      '--vram-headroom',
      '4',
    ]);
    expect(args).not.toContain('--cache-classic');
  });

  it('gates canAutoStartComfy on env flags, loopback URL, and installed ComfyUI root', () => {
    expect(canAutoStartComfy('http://127.0.0.1:8188', { COMFY_AUTO_START: '0' })).toBe(false);
    expect(canAutoStartComfy('http://127.0.0.1:8188', { VITEST: 'true' })).toBe(false);
    expect(canAutoStartComfy('http://192.168.1.50:8188', {})).toBe(false);
    expect(canAutoStartComfy('http://127.0.0.1:8188', { COMFY_ROOT: 'C:/nonexistent-comfy-root' })).toBe(false);
  });
});
