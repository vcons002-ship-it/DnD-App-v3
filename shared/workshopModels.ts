import manifest from './workshopModels.json' with { type: 'json' };
import type { ObjectKind } from './types.js';
import type { ProducedMiniature } from './assetProduction.js';

type WorkshopModel = ProducedMiniature & {
  objectKind?: ObjectKind;
  portrait: { url: string; bytes: number; sha256: string };
  sourceArtSha256: string;
};

export const WORKSHOP_MODELS = manifest.models as WorkshopModel[];
export const WORKSHOP_MODELS_BY_ID = new Map(WORKSHOP_MODELS.map(model => [model.id, model]));
export const WORKSHOP_CREATURE_MODELS = new Set(WORKSHOP_MODELS.filter(model => !model.objectKind).map(model => model.id));
export const WORKSHOP_PORTRAITS = new Set(WORKSHOP_MODELS.map(model => model.portrait.url));
