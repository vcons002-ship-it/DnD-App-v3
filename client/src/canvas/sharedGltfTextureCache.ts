import {
  ImageBitmapLoader,
  Loader,
  LoadingManager,
  Mesh,
  Texture,
  TextureLoader,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export const SHARED_TEXTURE_URI_PATTERN = /(?:^|\/)textures\/[a-f0-9]{64}\.(?:webp|png|jpe?g)$/i;

type CachedSource = Texture['source'];

type CacheEntry = {
  url: string;
  promise: Promise<Texture>;
  source: CachedSource | null;
  owners: Set<object>;
  disposed: boolean;
};

export type SharedGltfTextureCache = {
  manager: LoadingManager;
  beginLoad: () => void;
  endLoad: () => void;
  retainAsset: (gltf: GLTF) => void;
  releaseAsset: (gltf: GLTF) => void;
  isShared: (texture: Texture) => boolean;
  stats: () => { cachedEntries: number; activeLoads: number };
  dispose: () => void;
};

function isImageBitmap(value: unknown): value is ImageBitmap {
  return typeof ImageBitmap !== 'undefined' && value instanceof ImageBitmap;
}

function closeSourceBitmap(source: CachedSource | null) {
  if (!source) return;
  if (isImageBitmap(source.data)) {
    source.data.close();
  }
}

function collectAssetTextures(gltf: GLTF): Set<Texture> {
  const textures = new Set<Texture>();
  gltf.scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      if (!material || typeof material !== 'object') continue;
      for (const value of Object.values(material)) {
        if (value instanceof Texture) textures.add(value);
      }
    }
  });
  return textures;
}

function createDefaultImageLoader(): (url: string) => Promise<unknown> {
  const internalManager = new LoadingManager();
  if (typeof createImageBitmap !== 'undefined') {
    const bitmapLoader = new ImageBitmapLoader(internalManager);
    return (url) => bitmapLoader.loadAsync(url);
  }
  const textureLoader = new TextureLoader(internalManager);
  return async (url) => {
    const texture = await textureLoader.loadAsync(url);
    return texture.image;
  };
}

class SharedTextureLoader extends Loader<Texture> {
  private readonly loadTextureForUrl: (url: string) => Promise<Texture>;

  constructor(manager: LoadingManager, loadTextureForUrl: (url: string) => Promise<Texture>) {
    super(manager);
    this.loadTextureForUrl = loadTextureForUrl;
  }

  override load(
    url: string,
    onLoad: (data: Texture) => void,
    _onProgress?: (event: ProgressEvent) => void,
    onError?: (err: unknown) => void,
  ): void {
    this.manager.itemStart(url);
    this.loadTextureForUrl(url).then(
      (texture) => {
        onLoad(texture);
        this.manager.itemEnd(url);
      },
      (err) => {
        onError?.(err);
        this.manager.itemError(url);
        this.manager.itemEnd(url);
      },
    );
  }
}

/**
 * Share decoded ImageBitmap + Three.js Source instances across GLTF loads for
 * content-addressed shared textures (`textures/<sha256>.<ext>`), with owner
 * reference counting so evicting one LOD never closes bitmaps still in use.
 */
export function createSharedGltfTextureCache(options?: {
  loadImage?: (url: string) => Promise<unknown>;
}): SharedGltfTextureCache {
  const loadImage = options?.loadImage ?? createDefaultImageLoader();
  const manager = new LoadingManager();
  const entries = new Map<string, CacheEntry>();
  const entryBySource = new WeakMap<CachedSource, CacheEntry>();
  let activeLoads = 0;
  let cacheDisposed = false;

  const evictEntry = (entry: CacheEntry) => {
    entry.disposed = true;
    if (entries.get(entry.url) === entry) {
      entries.delete(entry.url);
    }
    closeSourceBitmap(entry.source);
    entry.source = null;
  };

  const sweepUnused = () => {
    if (activeLoads > 0) return;
    for (const entry of [...entries.values()]) {
      if (entry.owners.size === 0) {
        evictEntry(entry);
      }
    }
  };

  const getOrCreateEntry = (url: string): CacheEntry => {
    const existing = entries.get(url);
    if (existing) return existing;

    const entry: CacheEntry = {
      url,
      promise: Promise.resolve(null as unknown as Texture),
      source: null,
      owners: new Set<object>(),
      disposed: false,
    };

    entry.promise = loadImage(url).then(
      (image) => {
        if (cacheDisposed || entry.disposed) {
          if (isImageBitmap(image)) image.close();
          throw new Error(`Shared texture cache disposed before "${url}" completed`);
        }
        const template = new Texture(image as TexImageSource);
        template.source.needsUpdate = true;
        entry.source = template.source;
        entryBySource.set(template.source, entry);
        return template;
      },
      (err) => {
        if (entries.get(url) === entry) {
          entries.delete(url);
        }
        throw err;
      },
    );

    entries.set(url, entry);
    return entry;
  };

  const loadTextureForUrl = async (url: string): Promise<Texture> => {
    const entry = getOrCreateEntry(url);
    const template = await entry.promise;
    if (cacheDisposed || entry.disposed) {
      throw new Error(`Shared texture cache entry "${url}" was disposed`);
    }
    const clone = new Texture();
    clone.source = template.source;
    // Mark texture initialized without calling `clone()` / `needsUpdate = true`,
    // which would bump `source.version` and force redundant GPU uploads.
    clone.version = 1;
    return clone;
  };

  manager.addHandler(SHARED_TEXTURE_URI_PATTERN, new SharedTextureLoader(manager, loadTextureForUrl));

  return {
    manager,
    beginLoad() {
      activeLoads++;
    },
    endLoad() {
      activeLoads = Math.max(0, activeLoads - 1);
      sweepUnused();
    },
    retainAsset(gltf: GLTF) {
      if (cacheDisposed) return;
      for (const texture of collectAssetTextures(gltf)) {
        const entry = entryBySource.get(texture.source);
        if (entry && !entry.disposed) {
          entry.owners.add(gltf);
        }
      }
    },
    releaseAsset(gltf: GLTF) {
      for (const texture of collectAssetTextures(gltf)) {
        const entry = entryBySource.get(texture.source);
        entry?.owners.delete(gltf);
      }
      for (const entry of [...entries.values()]) {
        entry.owners.delete(gltf);
        if (entry.owners.size === 0 && activeLoads === 0) {
          evictEntry(entry);
        }
      }
    },
    isShared(texture: Texture) {
      return entryBySource.has(texture.source);
    },
    stats() {
      return { cachedEntries: entries.size, activeLoads };
    },
    dispose() {
      if (cacheDisposed) return;
      cacheDisposed = true;
      for (const entry of [...entries.values()]) {
        evictEntry(entry);
      }
      entries.clear();
    },
  };
}
