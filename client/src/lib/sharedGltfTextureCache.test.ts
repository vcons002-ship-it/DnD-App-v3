import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  SHARED_TEXTURE_URI_PATTERN,
  createSharedGltfTextureCache,
} from '../canvas/sharedGltfTextureCache.js';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

class FakeImageBitmap {
  closed = false;
  close() {
    this.closed = true;
  }
}

function makeFakeGltf(texture: Texture): GLTF {
  const scene = new Group();
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: texture }));
  scene.add(mesh);
  return { scene, scenes: [scene], animations: [], cameras: [], asset: { version: '2.0' }, userData: {} } as unknown as GLTF;
}

function loadViaHandler(cache: ReturnType<typeof createSharedGltfTextureCache>, url: string): Promise<Texture> {
  const handler = cache.manager.getHandler(url);
  if (!handler) throw new Error(`Missing handler for ${url}`);
  return new Promise((resolve, reject) => {
    handler.load(
      url,
      (data) => resolve(data as Texture),
      undefined,
      (err) => reject(err),
    );
  });
}

describe('sharedGltfTextureCache', () => {
  it('matches content-addressed shared texture URIs and ignores non-hashed URIs', () => {
    expect(SHARED_TEXTURE_URI_PATTERN.test(`/miniatures/textures/${HASH_A}.webp`)).toBe(true);
    expect(SHARED_TEXTURE_URI_PATTERN.test(`textures/${HASH_A}.png`)).toBe(true);
    expect(SHARED_TEXTURE_URI_PATTERN.test(`/miniatures/textures/${HASH_A}.jpeg`)).toBe(true);
    expect(SHARED_TEXTURE_URI_PATTERN.test(`/miniatures/textures/${HASH_A}.jpg`)).toBe(true);

    expect(SHARED_TEXTURE_URI_PATTERN.test('/miniatures/textures/druid.webp')).toBe(false);
    expect(SHARED_TEXTURE_URI_PATTERN.test(`/miniatures/${HASH_A}.webp`)).toBe(false);
    expect(SHARED_TEXTURE_URI_PATTERN.test(`/miniatures/textures/${'a'.repeat(63)}.webp`)).toBe(false);
  });

  it('deduplicates concurrent and sequential loads to one image decode and shares Source', async () => {
    const bitmaps: FakeImageBitmap[] = [];
    const loadImage = vi.fn(async () => {
      const bmp = new FakeImageBitmap();
      bitmaps.push(bmp);
      return bmp;
    });

    const cache = createSharedGltfTextureCache({ loadImage });
    const url = `/miniatures/textures/${HASH_A}.webp`;

    cache.beginLoad();
    cache.beginLoad();
    const [tex1, tex2] = await Promise.all([loadViaHandler(cache, url), loadViaHandler(cache, url)]);
    const tex3 = await loadViaHandler(cache, url);

    expect(loadImage).toHaveBeenCalledTimes(1);
    expect(tex1).not.toBe(tex2);
    expect(tex2).not.toBe(tex3);
    expect(tex1.source).toBe(tex2.source);
    expect(tex2.source).toBe(tex3.source);
    expect(tex1.version).toBeGreaterThanOrEqual(1);
    expect(tex2.version).toBeGreaterThanOrEqual(1);
    expect(tex1.source.version).toBe(1);
    expect(cache.isShared(tex1)).toBe(true);

    cache.endLoad();
    cache.endLoad();
    cache.dispose();
  });

  it('reference-counts shared ImageBitmaps across LOD tiers until the final owner releases', async () => {
    vi.stubGlobal('ImageBitmap', FakeImageBitmap);
    try {
      const bitmaps: FakeImageBitmap[] = [];
      const cache = createSharedGltfTextureCache({
        loadImage: async () => {
          const bmp = new FakeImageBitmap();
          bitmaps.push(bmp);
          return bmp;
        },
      });
      const url = `/miniatures/textures/${HASH_A}.webp`;

      cache.beginLoad();
      const texHigh = await loadViaHandler(cache, url);
      const gltfHigh = makeFakeGltf(texHigh);
      cache.retainAsset(gltfHigh);
      cache.endLoad();

      cache.beginLoad();
      const texBf = await loadViaHandler(cache, url);
      const gltfBf = makeFakeGltf(texBf);
      cache.retainAsset(gltfBf);
      cache.endLoad();

      expect(bitmaps).toHaveLength(1);
      expect(cache.stats().cachedEntries).toBe(1);

      // Releasing one tier keeps the bitmap open for the second tier.
      cache.releaseAsset(gltfBf);
      expect(bitmaps[0].closed).toBe(false);
      expect(cache.stats().cachedEntries).toBe(1);

      // Releasing the final tier closes the bitmap once and evicts the entry.
      cache.releaseAsset(gltfHigh);
      expect(bitmaps[0].closed).toBe(true);
      expect(cache.stats().cachedEntries).toBe(0);

      cache.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('evicts unretained textures after failed GLB loads and retries after image fetch failures', async () => {
    vi.stubGlobal('ImageBitmap', FakeImageBitmap);
    try {
      let shouldFail = true;
      const bitmaps: FakeImageBitmap[] = [];
      const loadImage = vi.fn(async () => {
        if (shouldFail) throw new Error('network error');
        const bmp = new FakeImageBitmap();
        bitmaps.push(bmp);
        return bmp;
      });
      const cache = createSharedGltfTextureCache({ loadImage });
      const failUrl = `/miniatures/textures/${HASH_A}.webp`;
      const okUrl = `/miniatures/textures/${HASH_B}.webp`;

      // Failed image load must evict failed promise so next attempt retries.
      await expect(loadViaHandler(cache, failUrl)).rejects.toThrow('network error');
      expect(cache.stats().cachedEntries).toBe(0);

      shouldFail = false;
      await loadViaHandler(cache, failUrl);
      expect(loadImage).toHaveBeenCalledTimes(2);

      // If GLB load finishes/aborts without retaining the asset, endLoad() sweeps it.
      cache.beginLoad();
      await loadViaHandler(cache, okUrl);
      expect(cache.stats().cachedEntries).toBe(2);
      cache.endLoad();
      expect(cache.stats().cachedEntries).toBe(0);
      expect(bitmaps.every((b) => b.closed)).toBe(true);

      cache.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('closes all resolved shared bitmaps when dispose() is called', async () => {
    vi.stubGlobal('ImageBitmap', FakeImageBitmap);
    try {
      const bitmaps: FakeImageBitmap[] = [];
      const cache = createSharedGltfTextureCache({
        loadImage: async () => {
          const bmp = new FakeImageBitmap();
          bitmaps.push(bmp);
          return bmp;
        },
      });
      cache.beginLoad();
      const tex = await loadViaHandler(cache, `/miniatures/textures/${HASH_A}.webp`);
      cache.retainAsset(makeFakeGltf(tex));
      cache.endLoad();

      expect(bitmaps[0].closed).toBe(false);
      cache.dispose();
      expect(bitmaps[0].closed).toBe(true);
      expect(cache.stats().cachedEntries).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
