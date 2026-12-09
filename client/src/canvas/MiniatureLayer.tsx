import {requestBattlefieldFrame,cancelBattlefieldFrame} from './battlefieldFrame';
import {attachWebglContextRecovery} from './webglContextRecovery';
import {
  cancelLoadingTask,
  cancelLoadingTasksByPrefix,
  completeLoadingTask,
  startLoadingTask,
  updateLoadingTaskStage,
} from '../lib/loadingProgress';
import {centeredMiniatureOutlineBounds,createMiniatureSilhouetteOutline,isMiniatureWeaponPart,type OutlineRect} from './miniatureSilhouetteOutline';
import { createMiniatureDepthProxyGeometries, type DepthProxyGeometries } from './miniatureDepthProxy';
import {miniatureLodForPixels,miniatureLodPair,miniatureLodShouldPrepare,type MiniatureLod} from '../../../shared/miniatureLod';
import {warmMiniatureGpuBuffers} from './miniatureGpuWarmup';
import {prepareMiniatureLighting} from './miniatureLightingPreparation';
import {createMiniatureLodTransitions} from './miniatureLodTransitions';
import {createMiniatureLodVisibility} from './miniatureLodVisibility';
import {createMiniatureBatches} from './miniatureBatches';
import {createMiniatureTransform,retainMiniatureLocalTransforms} from './miniatureTransforms';
import {miniatureAppearanceKey} from './miniatureAppearance';
import {createMiniatureMovePreviewGeometry} from './miniatureMovePreview';
import {createMirrorImages} from './mirrorImages';
import {createMiniatureFootprints} from './miniatureFootprints';
import type {FootprintMark} from './FootprintTrails';
import {createSpiritualWeapon} from './spiritualWeapon';
import {DEATH_SKULL,SPIRITUAL_WEAPON,miniatureForLod,miniatureForPreload} from '../lib/miniatures';
import {NEUTRAL_MINIATURE_LIGHTING} from './miniatureLightingDefaults';
import {COMBAT_ROLE_ICON} from '../../../shared/combatRole';
import type {CombatRole} from '../../../shared/types';
import { createGpuMapFloor, type GpuMapFloorConfig } from './gpuMapFloor';
import type { GpuGroundTokenSprite } from './gpuGroundTokens';
import { mergeStaticHeroMeshes } from './miniatureStaticMerge';
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import {
  Vector2, Color, AnimationMixer, ACESFilmicToneMapping, BufferGeometry, DirectionalLight, Group, HemisphereLight,
  Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, OrthographicCamera, PMREMGenerator, RingGeometry,
  Box3, Sprite, SpriteMaterial, CanvasTexture, PlaneGeometry, Scene, SkinnedMesh, Texture, DepthTexture, Matrix4, Vector3, WebGLRenderer, PerspectiveCamera, WebGLRenderTarget,
  DataTexture, NearestFilter, RGBAFormat, ShaderMaterial, HalfFloatType, SRGBColorSpace,
  AdditiveBlending, CylinderGeometry, DoubleSide, Raycaster, Ray,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
let meshoptWorkersConfigured = false;
import type { MiniatureDefinition } from '../lib/miniatures';
import { facingAfterMove } from '../../../shared/tokenFacing';
import { createMiniatureNameLayer, MINIATURE_NAME_LAYER } from './miniatureNameLayer';
import {createMiniatureMaskCache} from './miniatureMaskCache';
import { createMiniatureVisibilityMaterial, createMiniatureVisionLift } from './miniatureVisionLift';
import {createMiniatureVisionComposite,type SpellFlash,type VisionCoverFrame} from './miniatureVisionComposite';
import {spellLightReach} from './battlefieldLighting';
import type { MiniatureNameLabel } from './miniatureNameLabels';
import { prepareMiniatureBase } from './miniatureBaseMaterial';
import { createSharedGltfTextureCache, type SharedGltfTextureCache } from './sharedGltfTextureCache';
import { createBattlefieldEnvironment, type EnvironmentPreviewSettings } from './battlefieldEnvironment';
import {createPreviewGpuTiming} from './previewGpuTiming';
import {measureMistBody,mistBodyInMap,type MistBody} from './miniatureMistBody';
import { createVanecLightning } from './vanecLightning';
import {createMiniatureTorchLighting,measureLanternAnchor} from './miniatureTorchLighting';
import {createMiniatureShaderWarmup} from './miniatureShaderWarmup';
import {createSpellImpactEffects,SPELL_IMPACT_LAYER,type SpellImpact} from './spellImpactEffects';
import {spellMistEnabled} from './spellMist';
import {createSpellColorOverlay} from './spellColorOverlay';
import {createLocalLightShadows} from './localLightShadows';
import {useEnvironmentQuality,recordGraphicsFrame} from '../lib/useEnvironmentQuality';
import {graphicsBudget} from '../../../shared/graphicsQuality';
import {rollBackgroundBudget} from '../lib/rollBackgroundBudget';
import { useStore } from '../state/socket';
import {createRaisedMapStudy} from './raisedMapStudy';
import {createArchArtLayer} from './archArtLayer';
import {createArchArtStudy} from './archArtStudy';
import {CARRIED_LANTERN_LIGHT_HEIGHT_FT} from '../../../shared/lightFalloff';
import {
  miniatureCameraTarget,
  perspectiveDistance,
  type BattlefieldView,
} from './miniatureProjection';
import {
  conditionRingBand3D,
  computeTokenRingLayout3D,
  TURN_PULSE_MAX_SCALE,
} from '../lib/tokenRings';
import {
  ON_BASE_HP_PLANE_SIZE,
  drawOnBaseHpArc,
  measureBaseRimHeight,
} from './miniatureBaseHpArc';
import {
  TURN_COMPASS_PLANE_SIZE,
  TURN_SPOTLIGHT_PLANE_SIZE,
  drawTurnBeamTexture,
  drawTurnCompassRing,
  drawTurnSpotlight,
} from './miniatureStatusMarkers';
import {
  buildMiniaturePickHull,
  intersectPickHullLocal,
} from './miniaturePickHull';

export type MiniatureToken = {
  sharedSightOnly?: boolean;
  partiallyRevealed?: boolean;
  invisible?: boolean;
  id: string; x: number; y: number; diameter: number; hidden: boolean;
  facing?: number;
  carriedLantern?: boolean;
  tint?: string;
  outline?: string;
  affinity?: 'enemy' | 'neutral' | 'friendly' | 'unknown';
  shade?: [number, number, number];
  activeTurn?: boolean;
  selected?: boolean;
  hovered?: boolean;
  conditionColors?: string[];
  hunterMarked?: boolean;
  mirrorImages?:number;
  combatRole?: CombatRole | null;
  hpFrac?: number | null;
  tempHpFrac?: number;
  definition: MiniatureDefinition;
};
const EMPTY_WALLS:import('../../../shared/mapWalls').MapWall[]=[];
const NO_FLASHES:SpellFlash[]=[];
const FLASH_CIRCLE=Array.from({length:48},(_,i)=>({x:Math.cos(i*Math.PI/24),y:Math.sin(i*Math.PI/24)}));
type Props = {
  rollBackground?: boolean;
  rollBackgroundPrepared?: boolean;
  spellColorOverlay?: boolean;
  /** Cosmetic A/B comparison; never changes game state. */
  spellMist?: boolean;
  graphics?: ReturnType<typeof graphicsBudget>;
  footprints?: ()=>FootprintMark[];
  spellImpacts?: SpellImpact[];
  preparedSpellImpacts?: SpellImpact[];
  /** A player's map fog: spell art is clipped to revealed cells. Bounds in map pixels. */
  spellFog?: {grid:number;revealed:readonly string[];x0:number;y0:number;x1:number;y1:number};
  onPrepareVisionLights?: (lights:import('../../../shared/playerVision').VisionLight[])=>void;
  memoryTerrainCanvas?: ()=>HTMLCanvasElement|null;
  visionCoverFrame?: ()=>VisionCoverFrame|undefined;
  personalVision?: boolean;
  onVisionLights?: (lights:import('../../../shared/playerVision').VisionLight[])=>void;
  tokens: MiniatureToken[];
  rayTargetIds?: readonly string[];
  preloadDefinitions?: MiniatureDefinition[];
  onFailed?: (tokenIds: ReadonlySet<string>) => void;
  onUnavailable?: () => void;
  view: BattlefieldView;
  tiltDegrees: number;
  rotationDegrees?: number;
  width: number;
  height: number;
  isVisibleAt?: (id: string, x: number, y: number) => boolean;
  isOutlineVisibleAt?: (id: string, x: number, y: number) => boolean;
  visualPosition?: (id:string)=>{x:number;y:number}|undefined;
  onReady: (tokenIds: ReadonlySet<string>) => void;
  nameLabels?: () => MiniatureNameLabel[];
  onRenderedNames?: (ids: ReadonlySet<string>) => void;
  /** Shared renderer settings for figure illumination. */
  environmentPreview?: EnvironmentPreviewSettings;
  floorTerrain?: GpuMapFloorConfig;
  groundTokenSprites?: () => GpuGroundTokenSprite[];
  onGpuFloorChange?: (active: boolean) => void;
};
export type MiniatureLayerHandle = {
  headPosition: (id:string)=>{x:number;y:number}|undefined;
  screenBounds: (id:string)=>{left:number;top:number;right:number;bottom:number}|undefined;
  /** Return visible 3D miniature token IDs pierced by the camera ray at (clientX, clientY), sorted front-to-back. */
  pickTokensAt: (clientX: number, clientY: number) => string[];
  setGridHot: (hot: boolean) => void;
  setFootprints: (marks:FootprintMark[])=>void;
  spellCast: (tokenIds: string[]) => void;
  setView: (view: BattlefieldView, immediate?: boolean) => void;
  setProjection: (tilt:number, rotation:number, view:BattlefieldView) => void;
  moveToken: (id: string, x: number, y: number, finished: boolean, facing?: number) => void;
  previewMove: (id: string, point: {x:number;y:number;facing:number} | null) => void;
  invalidate: () => void;
};
type FxManifest = {
  duration_seconds: number;
  material_channels: Record<string, string>;
  keyframes: Array<Record<string, number> & { time: number }>;
};
type Instance = {
  appearanceKey?:string;
  activeOutline?:string;
  outlineHidden?:boolean;
  outlineBold?:boolean;
  outlineHovered?:boolean;
  outlineActiveTurn?:boolean;
  outlineInitialized?:boolean;
  modelId:string;
  mirrors:ReturnType<typeof createMirrorImages>;
  baseDiameter:number;
  outlineBounds:Box3;
  pickHull:Box3[];
  lanternAnchor:Vector3;
  torchLighting:ReturnType<typeof createMiniatureTorchLighting>;
  measureBody: () => MistBody;
  root: Group;
  movePreviewGeometry?:ReturnType<typeof createMiniatureMovePreviewGeometry>;
  movePreviewKey?:string;
  depthProxyKey?:string;
  depthBodyProxy?:Mesh;
  depthWeaponProxy?:Mesh;
  updateTransform:()=>boolean;
  turnRingGroup: Group;
  turnRing: Mesh<PlaneGeometry, MeshBasicMaterial>;
  turnRingTexture: CanvasTexture;
  turnSpotlight: Mesh<PlaneGeometry, MeshBasicMaterial>;
  turnSpotlightTexture: CanvasTexture;
  turnBeam: Mesh<CylinderGeometry, MeshBasicMaterial>;
  turnBeamTexture: CanvasTexture;
  turnBeamBaseRadius?: number;
  wasActiveTurn?: boolean;
  turnFlareStart?: number;
  turnRingKey?: string;
  targetRing: Group;
  targetInnerRing: Mesh<RingGeometry, MeshBasicMaterial>;
  targetOuterRing: Group;
  targetOuterMaterial: MeshBasicMaterial;
  conditionRings: Mesh<RingGeometry, MeshBasicMaterial>[];
  hunterMark: Sprite;
  combatBadge: Group;
  badgeMesh: Mesh<PlaneGeometry,MeshBasicMaterial>;
  badgeTexture: CanvasTexture;
  badgeRole?: CombatRole | null;
  hpArcGroup: Group;
  hpArcMesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  hpArcTexture: CanvasTexture;
  hpArcKey?: string;
  url: string;
  materials: Material[];
  originalColors: Array<Color | null>;
  originalOpacity: number[];
  originalTransparent: boolean[];
  mixer: AnimationMixer | null;
  shadowAnimated: boolean;
  mistBody?: MistBody;
  fx: FxManifest | null;
  lightning: ReturnType<typeof createVanecLightning> | null;
  mergedGeometries?: BufferGeometry[];
};
type Engine = MiniatureLayerHandle & { sync: (props: Props) => void; dispose: () => void };

// Lift illumination above humanoid figures; the fixture remains on the hip.
const CARRIED_LIGHT_HEIGHT_FT=CARRIED_LANTERN_LIGHT_HEIGHT_FT;

function disposeAsset(gltf: GLTF, sharedTextures?: SharedGltfTextureCache) {
  const geometries = new Set<Mesh['geometry']>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  gltf.scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  textures.forEach((texture) => {
    texture.dispose();
    // GLTFLoader uses ImageBitmap where available; release unshared CPU copies
    // directly while shared textures are ref-counted across loaded LODs.
    if (!sharedTextures?.isShared(texture) && typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) {
      texture.image.close();
    }
  });
  sharedTextures?.releaseAsset(gltf);
}

function applyFx(instance: Instance, seconds: number) {
  const fx = instance.fx;
  if (!fx || fx.keyframes.length < 2 || fx.duration_seconds <= 0) return;
  const time = seconds % fx.duration_seconds;
  const index = fx.keyframes.findIndex((key) => key.time > time);
  const a = fx.keyframes[Math.max(0, index - 1)];
  const b = fx.keyframes[index < 0 ? fx.keyframes.length - 1 : index];
  const fraction = b.time > a.time ? (time - a.time) / (b.time - a.time) : 0;
  for (const material of instance.materials) {
    const channel = fx.material_channels[material.name];
    if (channel && material instanceof MeshStandardMaterial && Number.isFinite(a[channel]) && Number.isFinite(b[channel])) {
      material.emissiveIntensity = a[channel] + (b[channel] - a[channel]) * fraction;
    }
  }
}

/** One renderer for all visible miniatures. Konva remains the sole input owner. */
function createEngine(host: HTMLDivElement, initial: Props, report: (ids: string[], status: string) => void): Engine {
  const hostDataCache:Record<string,string>=Object.create(null);
  const setHostData=(key:string,value:string)=>{if(hostDataCache[key]===value)return;hostDataCache[key]=value;host.dataset[key]=value;};
  let sharedTokenIdsCache='';
  let instancesVersion=0;
  let lastLoadedUrlsVersion=-1,cachedLoadedUrls='[]';
  let lastPreparedUrlsVersion=-1,cachedPreparedUrls='[]',cachedPreparedInScene='0',cachedActiveUrls='[]';
  let lastMistBodiesVersion=-1,lastMistBodiesBattlefield=false,cachedMistBodies='[]';
  let lastSpellPositionsKey='',cachedSpellPositions='[]';
  let lastEnvBoundsKey='',cachedEnvBounds='[]';
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;pointer-events:none';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  host.appendChild(renderer.domElement);
  const scene = new Scene();
  // All transforms are prepared once after environment/token animation. Color,
  // body-mask and shared-sight passes then reuse those exact world matrices.
  scene.matrixAutoUpdate=false;scene.matrixWorldAutoUpdate=false;
  const footprints=createMiniatureFootprints(scene);
  const spellImpacts=createSpellImpactEffects(scene);
  const spellColor=createSpellColorOverlay(host.parentElement!);
  const localShadows=createLocalLightShadows(renderer,()=>invalidate());
  // Shared screen mask measures local silhouette thickness for every model,
  // including weapons merged into a body mesh. Layer 1 contains opaque bodies only.
  const pickRaycaster = new Raycaster();
  const pickNdc = new Vector2();
  const pickBox = new Box3();
  const pickInvMatrix = new Matrix4();
  const pickLocalRay = new Ray();
  const pickHitPoint = new Vector3();
  const outlineMask = new WebGLRenderTarget(1, 1);
  const highlightMask = new WebGLRenderTarget(1, 1);
  let lastHighlightMaskKey = '';
  const bodyMaskCache=createMiniatureMaskCache();
  const bodySlots=new Map<string,number>();
  outlineMask.depthTexture = new DepthTexture(1, 1);
  const outlineProjectionInverse = {value: new Matrix4()};
  const maskMaterial = createMiniatureVisibilityMaterial();
  const outlineResolution = {value: new Vector2(1, 1)};
  const silhouette=createMiniatureSilhouetteOutline(outlineMask.texture,outlineMask.depthTexture,outlineProjectionInverse,highlightMask.texture);

  const names=createMiniatureNameLayer(scene,outlineMask.depthTexture,outlineResolution);
  const legacyVision=new URLSearchParams(location.search).get('legacyVisionLift')==='1'||!initial.visionCoverFrame;
  let visionLift=legacyVision?createMiniatureVisionLift(renderer,host,outlineMask.texture):null;
  const visionComposite=legacyVision?null:createMiniatureVisionComposite(renderer,host,outlineMask.texture,outlineMask.depthTexture);
  const gpuMapFloor=createGpuMapFloor(scene,renderer,()=>invalidate());
  let lastGpuFloorActive=false;
  const setGpuFloorActive=(active:boolean)=>{
    if(host.parentElement){
      const next=active?'true':'false';
      if(host.parentElement.dataset.gpuFloorActive!==next)host.parentElement.dataset.gpuFloorActive=next;
    }
    if(lastGpuFloorActive!==active){lastGpuFloorActive=active;props.onGpuFloorChange?.(active);}
  };
  // Copy only the party-awareness pass above the personal vision cover. Reuse
  // this renderer and its loaded assets; never copy terrain, lights or effects.
  const sharedCanvas=document.createElement('canvas');
  sharedCanvas.dataset.testid='shared-sight-miniatures';
  sharedCanvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none;filter:grayscale(1);opacity:.78';
  host.parentElement?.appendChild(sharedCanvas);
  const sharedContext=sharedCanvas.getContext('2d')!;
  const sharedDepth=new MeshBasicMaterial({colorWrite:false});
  const sharedTarget=new WebGLRenderTarget(1,1,{type:HalfFloatType,depthBuffer:true});
  const sharedClearColor=new Color();
  const sharedQuadScene=new Scene(),sharedQuadCamera=new OrthographicCamera(-1,1,1,-1,0,1);
  const sharedQuadGeometry=new PlaneGeometry(2,2);
  const sharedCompositeMaterial=new ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,toneMapped:true,
    uniforms:{tex:{value:sharedTarget.texture},grayscale:{value:0},opacity:{value:1}},
    vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`uniform sampler2D tex;uniform float grayscale,opacity;varying vec2 vUv;
      void main(){
        vec4 c=texture2D(tex,vUv);
        if(c.a<=.001)discard;
        c.rgb/=c.a;
        gl_FragColor=c;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float g=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
        gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(g),grayscale);
        gl_FragColor.a*=opacity;
      }`,
  });
  sharedQuadScene.add(new Mesh(sharedQuadGeometry,sharedCompositeMaterial));
  let sharedFrameKey='';
  const labelVersions=new WeakMap<HTMLCanvasElement,number>();let nextLabelVersion=0;

  const ambient = new HemisphereLight(0xe5edff, 0x726856, NEUTRAL_MINIATURE_LIGHTING.ambient);
  scene.add(ambient);
  const key = new DirectionalLight(0xffeddb, NEUTRAL_MINIATURE_LIGHTING.key);
  key.position.set(-3, 8, 5);
  scene.add(key);
  for(const layer of [1,4,5,6,SPELL_IMPACT_LAYER,MINIATURE_NAME_LAYER]){ambient.layers.enable(layer);key.layers.enable(layer);}
  // A small neutral environment keeps metal readable without per-token lights/shadows.
  let environment: WebGLRenderTarget | null = null;
  const buildRoomEnvironment = () => {
    let gen: PMREMGenerator | null = null;
    let roomEnv: RoomEnvironment | null = null;
    const prevEnv = environment;
    try {
      gen = new PMREMGenerator(renderer);
      roomEnv = new RoomEnvironment();
      environment = gen.fromScene(roomEnv, 0.04, 0.1, 100);
      scene.environment = environment.texture;
      scene.environmentIntensity = NEUTRAL_MINIATURE_LIGHTING.reflection;
      prevEnv?.dispose();
    } finally {
      roomEnv?.dispose();
      gen?.dispose();
    }
  };
  try {
    buildRoomEnvironment();
  } catch (error) {
    spellImpacts.dispose();spellColor.dispose();localShadows.dispose();gpuMapFloor.dispose();
    sharedCanvas.remove();sharedDepth.dispose();sharedTarget.dispose();sharedQuadGeometry.dispose();sharedCompositeMaterial.dispose();names.dispose();visionLift?.dispose();visionComposite?.dispose();
    silhouette.dispose();outlineMask.dispose();highlightMask.dispose(); maskMaterial.dispose();
    (environment as WebGLRenderTarget | null)?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    throw error;
  }
  let camera: OrthographicCamera | PerspectiveCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1000000);
  const sharedTextures = createSharedGltfTextureCache();
  const loader = new GLTFLoader(sharedTextures.manager);
  if(!meshoptWorkersConfigured){meshoptWorkersConfigured=true;if(typeof Worker!=='undefined'){try{MeshoptDecoder.useWorkers(Math.max(1,Math.min(4,Math.floor(((typeof navigator!=='undefined'?navigator.hardwareConcurrency:4)||4)/2))));}catch{}}}
  loader.setMeshoptDecoder(MeshoptDecoder);
  const assets = new Map<string, Promise<GLTF | null>>();
  const failedAssets = new Set<string>();
  let lastFailedIds: string | undefined;
  const manifests = new Map<string, Promise<FxManifest | null>>();
  const instances = new Map<string, Instance>();
  const movePreviewGeometries=new Map<string,{geometry:ReturnType<typeof createMiniatureMovePreviewGeometry>;users:number}>();
  const depthProxyGeometries=new Map<string,{geometries:DepthProxyGeometries;users:number}>();
  const depthProxyMaterial=new MeshBasicMaterial({colorWrite:false});
  const opacityFades=new Map<string,{start:number;from:number;to:number;value:number}>();
  const repaintAfterWarmup = () => { if (disposed || failed || document.hidden || !hasRendered) return; cancelBattlefieldFrame(frame); frame = 0; lastPaint = 0; if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; } draw(performance.now()); };
  const shaderWarmup=createMiniatureShaderWarmup(renderer,createMiniatureTorchLighting(localShadows.uniforms),repaintAfterWarmup);
  const loading = new Map<string, string>();
  const moves = new Map<string, { x: number; y: number; facing: number; fromX: number; fromY: number; until: number }>();
  // One local planning silhouette, baked while loading. It has no effects,
  // shadows, labels, hit region or network representation and costs one draw.
  let preview: {id:string;root:Group} | null = null;
  const previewMaterial = new MeshBasicMaterial({color: '#83aab6', transparent:true, opacity:.3,depthWrite:false,toneMapped:false});
  const clearPreview = () => {
    if(preview)scene.remove(preview.root);
    preview=null;tokensDirty=true;delete host.dataset.previewTokenId;delete host.dataset.previewDrawCalls;
    delete hostDataCache.previewTokenId;delete hostDataCache.previewDrawCalls;
  };
  const abort = new AbortController();
  let props = initial,sourceProps=initial;
  // Revealed map-fog cells as a texture for clipping spell art (players only).
  let lastSpellFog:Props['spellFog']|null=null,spellFogTexture:DataTexture|null=null;
  // Every snapshot brings a fresh revealed-cell array, so compare contents and
  // only build while spell art is drawing.
  const sameSpellFog=(a:Props['spellFog']|null,b:Props['spellFog'])=>a===b||!!a&&!!b&&a.grid===b.grid&&a.x0===b.x0&&a.y0===b.y0&&a.x1===b.x1&&a.y1===b.y1&&
    a.revealed.length===b.revealed.length&&a.revealed.every((key,i)=>key===b.revealed[i]);
  const syncSpellFog=()=>{
    const fog=props.spellFog;if(sameSpellFog(lastSpellFog,fog)){lastSpellFog=fog;return;}lastSpellFog=fog;
    spellFogTexture?.dispose();spellFogTexture=null;
    if(!fog||!(fog.grid>0)){spellImpacts.setFogClip(null);return;}
    const originX=Math.floor(fog.x0/fog.grid),originY=Math.floor(fog.y0/fog.grid);
    const cols=Math.max(1,Math.min(4096,Math.ceil(fog.x1/fog.grid)-originX)),rows=Math.max(1,Math.min(4096,Math.ceil(fog.y1/fog.grid)-originY));
    const data=new Uint8Array(cols*rows*4);
    for(const key of fog.revealed){
      const [cx,cy]=key.split(',').map(Number),i=cx-originX,j=cy-originY;
      if(Number.isInteger(i)&&Number.isInteger(j)&&i>=0&&j>=0&&i<cols&&j<rows)data[(j*cols+i)*4]=255;
    }
    spellFogTexture=new DataTexture(data,cols,rows,RGBAFormat);
    spellFogTexture.magFilter=spellFogTexture.minFilter=NearestFilter;spellFogTexture.needsUpdate=true;
    spellImpacts.setFogClip({texture:spellFogTexture,originX,originY,cols,rows,grid:fog.grid});
  };
  const lodLevels=new Map<string,MiniatureLod>();
  const lodVisibility=createMiniatureLodVisibility();
  const lodTransitions=createMiniatureLodTransitions(1200);
  const wantedModels=new Map<string,MiniatureDefinition>();
  const preparedInstances=new Map<string,Instance>();
  let lodDecisionKey='';
  let lodTimer:ReturnType<typeof setTimeout>|undefined;
  let tokenById=new Map(initial.tokens.map(t=>[t.id,t]));
  const batches=createMiniatureBatches(scene);
  const batchingEnabled=new URLSearchParams(location.search).get('batching')!=='off';
  const measurements=new Map<string,{anchor:Vector3;body?:MistBody;baseRimY:number;pickHull:Box3[]}>();
  const playerAssetUrls=new Set<string>();
  const backgroundAssetUrls=new Set<string>();
  const warmedAssets=new Set<string>();
  const preloadQueue=new Map<string,MiniatureDefinition>();
  let preloadTimer:ReturnType<typeof setTimeout>|undefined;
  let preloadRunning=false;
  function evictRetiredPlayerAssets(){
    const quality=props.graphics?.modelQuality??'high',pair=miniatureLodPair(quality);
    const keep=new Set([...(props.preloadDefinitions??[]).map(d=>miniatureForPreload(d,quality).url),...props.tokens.flatMap(t=>[t.definition.url,miniatureForLod(t.definition,pair.far,quality).url,miniatureForLod(t.definition,pair.near,quality).url]),...[...instances.values(),...preparedInstances.values()].map(i=>i.url),...loading.values(),...[...wantedModels.values()].map(d=>d.url)]);
    for(const url of new Set([...playerAssetUrls,...backgroundAssetUrls])){
      if(keep.has(url)||!assets.has(url))continue;
      const promise=assets.get(url)!;assets.delete(url);measurements.delete(url);warmedAssets.delete(url);backgroundAssetUrls.delete(url);
      void promise.then(asset=>{if(asset)disposeAsset(asset,sharedTextures);});
    }
    setHostData('cachedModelAssets',String(assets.size));
  }
  let view = initial.view;
  let committedView = initial.view;
  let committedTilt = initial.tiltDegrees,committedRotation=initial.rotationDegrees??0;
  let disposed = false;
  let failed = false;
  let frame = 0;
  let idleTimer:ReturnType<typeof setTimeout>|undefined;
  let lastPaint = 0;
  const started = performance.now();
  let lastIds = '';
  let lastStatus = '';
  let hasRendered = false;
  let renderedWidth = 0;
  let renderedHeight = 0;
  let renderedPixelRatio = 0;
  let battlefield: ReturnType<typeof createBattlefieldEnvironment> | null = null;
  let lastEnvironment: EnvironmentPreviewSettings | undefined;
  let hadPreparedTransientLights = false;
  let paintCount = 0, paintEpoch = performance.now();
  let totalPaintCount = 0, totalFrameCount = 0, countedFrame = -Infinity;
  const timing=initial.environmentPreview&&new URLSearchParams(location.search).has('benchmark')?createPreviewGpuTiming(renderer.getContext()):null;
  const visionTiming=timing?createPreviewGpuTiming(renderer.getContext()):null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paintedReducedMotion: boolean | undefined;
  let drawnCameraKey = '';
  let tokensDirty = true;
  const currentCameraKey = () => `${view.x}:${view.y}:${view.scale}:${props.tiltDegrees}:${props.rotationDegrees ?? 0}:${props.width}:${props.height}`;
  let syncedScene: {tokens:Props['tokens'];preloadDefinitions:Props['preloadDefinitions'];environmentPreview:Props['environmentPreview'];floorTerrain:Props['floorTerrain'];spellImpacts:Props['spellImpacts'];spellFog:Props['spellFog'];preparedSpellImpacts:Props['preparedSpellImpacts'];spellColorOverlay:Props['spellColorOverlay'];spellMist:Props['spellMist'];personalVision:Props['personalVision'];rollBackground:Props['rollBackground'];rollBackgroundPrepared:Props['rollBackgroundPrepared'];graphics:Props['graphics'];width:number;height:number;pixelRatio:number;mapId:string|undefined}|null=null;

  const updateCamera = () => {
    const scale = Math.max(0.0001, view.scale);
    const center = miniatureCameraTarget(props.width, props.height, view, props.tiltDegrees);
    const perspective = props.tiltDegrees > 0;
    if (perspective && !(camera instanceof PerspectiveCamera)) camera = new PerspectiveCamera();
    if (!perspective && !(camera instanceof OrthographicCamera)) camera = new OrthographicCamera();
    const focal = perspectiveDistance(props.width, props.height, props.tiltDegrees);
    if (camera instanceof PerspectiveCamera) {
      camera.fov = 2 * Math.atan(props.height / (2 * focal)) * 180 / Math.PI;
      camera.aspect = props.width / Math.max(1, props.height);
    } else {
      camera.left = -props.width / (2 * scale); camera.right = -camera.left;
      camera.top = props.height / (2 * scale); camera.bottom = -camera.top;
    }
    const distance = perspective ? focal / scale : Math.max(props.width, props.height) / scale + 10000;
    const depthSpan = Math.max(props.width, props.height) / scale * 2
      + Math.max(1, ...props.tokens.map((token) => token.diameter)) * 4;
    camera.near = Math.max(0.1, distance - depthSpan);
    camera.far = distance + depthSpan;
    const tilt = props.tiltDegrees * Math.PI / 180;
    const yaw=(props.rotationDegrees ?? 0)*Math.PI/180;
    camera.position.set(center.x+distance*Math.sin(tilt)*Math.sin(yaw), distance * Math.cos(tilt), center.z + distance * Math.sin(tilt)*Math.cos(yaw));
    // At exactly overhead the default Y-up is parallel to the viewing axis.
    // An explicit screen-up keeps flat mode oriented identically to the map.
    camera.up.set(-Math.cos(tilt)*Math.sin(yaw), Math.sin(tilt), -Math.cos(tilt)*Math.cos(yaw));
    camera.lookAt(center.x, 0, center.z);
    camera.updateProjectionMatrix();camera.updateMatrixWorld();
    outlineProjectionInverse.value.copy(camera.projectionMatrixInverse);
    setHostData('cameraRotation',String(props.rotationDegrees??0));setHostData('cameraTilt',String(props.tiltDegrees));
  };
  const publish = () => {
    if(lastPreparedUrlsVersion!==instancesVersion){
      lastPreparedUrlsVersion=instancesVersion;
      cachedPreparedUrls=JSON.stringify([...preparedInstances.values()].map(i=>i.url));
      cachedPreparedInScene=String([...preparedInstances.values()].filter(i=>i.root.parent===scene).length);
      cachedActiveUrls=JSON.stringify([...instances.values()].map(i=>i.url));
    }
    setHostData('preparedModelUrls',cachedPreparedUrls);
    setHostData('preparedModelsInScene',cachedPreparedInScene);
    setHostData('activeModelUrls',cachedActiveUrls);
    setHostData('deathSkullCount',String(props.tokens.filter(t=>t.definition.id===DEATH_SKULL.id&&instances.get(t.id)?.url===DEATH_SKULL.url).length));
    const failedIds = props.tokens.filter(t => failedAssets.has(t.definition.url)&&!instances.has(t.id)).map(t => t.id).sort();
    if (failedIds.join("|") !== lastFailedIds) {
      lastFailedIds = failedIds.join("|");
      props.onFailed?.(new Set(failedIds));
    }
    const ids = failed ? [] : props.tokens.filter((token) => instances.has(token.id)).map((token) => token.id).sort();
    const key = ids.join('|');
    const status = failed ? 'unavailable' : ids.length || (!props.tokens.length && battlefield?.ready) ? 'ready' : 'loading';
    if (key !== lastIds || status !== lastStatus || !hasRendered) {
      lastIds = key;
      lastStatus = status;
      hasRendered = true;
      props.onReady(new Set(ids));
      report(ids, status);
    }
  };
  const fail = () => {
    if (disposed) return;
    failed = true;
    setGpuFloorActive(false);
    props.onUnavailable?.();
    renderer.domElement.style.visibility = 'hidden';
    cancelBattlefieldFrame(frame);
    frame = 0;
    publish();
    dispose();
  };
  const isTokenTargeted = (tokenId: string): boolean => {
    if (props.rayTargetIds?.length) return props.rayTargetIds.includes(tokenId);
    const st = useStore.getState();
    if (!st.showTargetLine || st.rayCast || st.areaCast) return false;
    const active = st.floatingMenuTarget ?? st.combatPanelTarget;
    if (!active || active.attackerTokenId === active.targetTokenId || active.targetTokenId !== tokenId) return false;
    return tokenById.has(active.attackerTokenId) || !!st.snapshot?.tokens.some((t) => t.id === active.attackerTokenId && t.mapId === st.snapshot?.map?.id);
  };
  const updateTargetRing = (token: MiniatureToken, instance: Instance, seconds = 0) => {
    const targeted = !token.sharedSightOnly && !token.partiallyRevealed && isTokenTargeted(token.id);
    instance.targetRing.visible = targeted;
    if (!targeted) return;
    const aff = (() => {
      const targetAff = token.affinity ?? 'enemy';
      if (targetAff !== 'friendly') return targetAff;
      const st = useStore.getState();
      if (st.rayCast) {
        if (st.rayCast.payload.kind === 'monster') {
          return st.snapshot?.monsters.find((m) => m.id === st.rayCast!.payload.refId)?.disposition ?? 'enemy';
        }
        return 'friendly';
      }
      const active = st.floatingMenuTarget ?? st.combatPanelTarget;
      if (!active) return targetAff;
      const casterMini = tokenById.get(active.attackerTokenId);
      if (casterMini?.affinity) return casterMini.affinity;
      const casterTok = st.snapshot?.tokens.find((t) => t.id === active.attackerTokenId);
      if (!casterTok || casterTok.kind === 'pc') return 'friendly';
      return st.snapshot?.monsters.find((m) => m.id === casterTok.refId)?.disposition ?? 'enemy';
    })();
    const innerHex = aff === 'unknown' ? '#8e96a4' : aff === 'friendly' ? '#39c46b' : aff === 'neutral' ? '#94a3b8' : '#e23b3b';
    const outerHex = aff === 'unknown' ? '#c8d0dc' : aff === 'friendly' ? '#8cf0ae' : aff === 'neutral' ? '#cbd5e1' : '#ff8a8a';
    instance.targetInnerRing.material.color.set(innerHex);
    instance.targetOuterMaterial.color.set(outerHex);
    const fade = token.hidden ? 0.45 : 1;
    instance.targetInnerRing.material.opacity = fade * 0.92;
    instance.targetOuterMaterial.opacity = fade * 0.88;
    instance.targetRing.scale.setScalar(token.definition.baseDiameter);
    instance.targetOuterRing.rotation.z = reducedMotion.matches ? 0 : -seconds * 0.65;
  };
  const draw = (_frameTime: number) => {
    // RAF's frame-start timestamp can precede an immediate camera redraw in the
    // same frame. One live clock keeps movement, fog history and FX monotonic.
    const now = performance.now();
    frame = 0;

    if (disposed || failed || document.hidden) return;
    const environment=props.environmentPreview;
    const atmosphereAnimated = !!environment?.enabled && !reducedMotion.matches &&
      ((environment.particles&&environment.particles!=='none'&&(environment.particleIntensity??.5)>0&&(environment.particleScale??1)>0) || (environment.groundWetness??0)>0 || environment.lightning || (environment.mist&&environment.mistQuality!=='off') || (!!environment.weather && environment.weather!=='none' && (environment.weatherIntensity??.5)>0) || !!environment.lights?.some(light=>light.flicker));
    const animated = !reducedMotion.matches && [...instances.entries()].some(([id, instance]) => instance.mixer || instance.fx || instance.lightning || instance.turnRing.visible || instance.turnFlareStart !== undefined || isTokenTargeted(id));
    const settling = moves.size > 0;
    const casting = [...instances.entries()].filter(([, instance]) => instance.lightning?.active(now / 1000));
    const flaring = [...instances.values()].some((instance) => instance.turnFlareStart !== undefined);
    const fading=[...opacityFades.values()].some(f=>now-f.start<850);
    const fastAnimation=settling||casting.length>0||flaring||spellImpacts.active||fading||localShadows.pending;
    setHostData('castingTokenIds',casting.map(([id]) => id).join(','));
    // Paint the preference change even inside the frame cap: this may be the
    // last frame once animation stops, so no flash or moving effect may linger.
    // Camera/input invalidation bypasses this cap. Only motion, active casts
    // and spells need 60 Hz; stationary cosmetic animation follows the budget.
    const fps=props.rollBackground?12:fastAnimation?60:props.graphics?.idleSceneFps??24;
    setHostData('idleSceneFps',String(props.graphics?.idleSceneFps??24));
    if (paintedReducedMotion !== reducedMotion.matches || now - lastPaint >= 1000/fps-1) {
      paintedReducedMotion = reducedMotion.matches;
      lastPaint = now;drawnCameraKey = currentCameraKey();
      const seconds = (now - started) / 1000;
      const turnPulse = reducedMotion.matches ? 1 : (Math.sin(seconds / 0.28) + 1) / 2;
      setHostData('mirrorImageCount',String(props.tokens.reduce((n,t)=>n+(instances.has(t.id)?t.mirrorImages??0:0),0)));
      if(moves.size>0)tokensDirty=true;
      for(const [id,move] of moves)if(move.until<now)moves.delete(id);
      for (const token of props.tokens) {
        const instance = instances.get(token.id);
        if (!instance) {
          if (battlefield && token.carriedLantern && props.visualPosition?.(token.id)) tokensDirty = true;
          continue;
        }
        const move = moves.get(token.id);
        if (move && move.until < now) moves.delete(token.id);
        const position = {...(moves.get(token.id) ?? token),...props.visualPosition?.(token.id),...(preview?.id===token.id?{facing:preview.root.rotation.y}:{})};
        const wasVisible = instance.root.visible;
        instance.root.visible = props.isVisibleAt?.(token.id, position.x, position.y) ?? true;
        if (instance.root.visible) applyOutline(token, instance, position);
        const tokenMoved = wasVisible !== instance.root.visible || instance.root.position.x !== position.x || instance.root.position.z !== position.y || instance.root.rotation.y !== (position.facing ?? 0);
        if (tokenMoved) tokensDirty = true;
        if (battlefield && (tokenMoved || (animated && instance.shadowAnimated))) renderer.shadowMap.needsUpdate = true;
        instance.root.position.set(position.x, 0, position.y);
        instance.root.rotation.y = position.facing ?? 0;
        instance.updateTransform();
    const screenYaw = (props.rotationDegrees??0)*Math.PI/180-instance.root.rotation.y;
    instance.combatBadge.rotation.y=screenYaw;
    instance.hpArcGroup.rotation.y=screenYaw;
    if (token.activeTurn || instance.turnFlareStart !== undefined) {
      instance.turnRingGroup.rotation.y=screenYaw;
      const ringScalePulse = reducedMotion.matches ? 0 : turnPulse;
      instance.turnRingGroup.scale.setScalar(token.definition.baseDiameter * (1 + ringScalePulse * (TURN_PULSE_MAX_SCALE - 1)));
      instance.turnRing.material.opacity = (reducedMotion.matches ? 0.96 : 0.58 + turnPulse * 0.42) * (token.hidden ? 0.45 : 1);
      let flareEnv = 0;
      if (instance.turnFlareStart !== undefined) {
        const flareAge = (now - instance.turnFlareStart) / 1000;
        if (reducedMotion.matches || !token.activeTurn || flareAge >= 1.65) {
          instance.turnFlareStart = undefined;
          instance.turnBeam.visible = false;
        } else {
          if (flareAge < 0.18) {
            const t = flareAge / 0.18;
            flareEnv = t * (2 - t);
          } else if (flareAge < 0.55) {
            flareEnv = 1;
          } else {
            const u = (flareAge - 0.55) / 1.1;
            flareEnv = (1 - u) * (1 - u);
          }
          instance.turnBeam.visible = flareEnv > 0.01;
          instance.turnBeam.material.opacity = flareEnv * (token.hidden ? 0.45 : 0.96);
          const radial = (instance.turnBeamBaseRadius ?? token.definition.baseDiameter) * (1 + (1 - flareEnv) * 0.12);
          instance.turnBeam.scale.set(radial, token.definition.baseDiameter, radial);
          instance.turnBeam.rotation.y = seconds * 0.55;
        }
      }
      instance.turnSpotlight.material.opacity = Math.min(1, (reducedMotion.matches ? 0.92 : 0.48 + turnPulse * 0.52 + flareEnv * 0.3)) * (token.hidden ? 0.45 : 1);
    }
        updateTargetRing(token, instance, seconds);
        if (animated) { instance.mixer?.setTime(seconds); applyFx(instance, seconds); }
        instance.lightning?.update(seconds, now / 1000, reducedMotion.matches, token.hidden);
      }
      for(const [id,fade] of opacityFades){
        const instance=instances.get(id);if(!instance){opacityFades.delete(id);continue;}
        const t=reducedMotion.matches?1:Math.min(1,(now-fade.start)/850),ease=t*t*(3-2*t);fade.value=fade.from+(fade.to-fade.from)*ease;
        // A newly loaded, fully opaque figure has no fade. Marking every new
        // material transparent for 850 ms invalidated the shaders just compiled
        // above, then compiled them again when lighting changed its appearance.
        const token=tokenById.get(id),fading=t<1&&fade.from!==fade.to;
        instance.materials.forEach((m,i)=>{const transparent=!!(instance.originalTransparent[i]||token?.hidden||token?.invisible||fading);if(m.transparent!==transparent){m.transparent=transparent;m.needsUpdate=true;}m.opacity=instance.originalOpacity[i]*fade.value;});
      }
      const staged=props.preparedSpellImpacts??[];
      if(staged.length||spellImpacts.active)syncSpellFog();
      const preparedLights=spellImpacts.prepare(staged,now,props.environmentPreview?.pixelsPerFoot??12.8,reducedMotion.matches,id=>{
        const impact=staged.find(e=>e.tokenId===id);if(!impact)return;
        const instance=instances.get(id),x=impact.fixed?impact.x:instance?.root.position.x??impact.x,y=impact.fixed?impact.y:instance?.root.position.z??impact.y;
        return {x,y,height:instance?.mistBody?instance.mistBody.height*instance.root.scale.x:undefined,visible:props.isVisibleAt?.(id,x,y)??true};
      });
      if(preparedLights.length){
        if(!props.spellColorOverlay){battlefield?.lighting.prepareTransient(preparedLights,renderer);props.onPrepareVisionLights?.(preparedLights);hadPreparedTransientLights=true;}
        else if(hadPreparedTransientLights){battlefield?.lighting.prepareTransient([]);props.onPrepareVisionLights?.([]);hadPreparedTransientLights=false;}
      }else if(!staged.length&&!spellImpacts.active&&hadPreparedTransientLights){battlefield?.lighting.prepareTransient([]);props.onPrepareVisionLights?.([]);hadPreparedTransientLights=false;}
      if(spellImpacts.preparation.pending)spellImpacts.warm(renderer,camera);
      setHostData('spellPreparedCount',String(spellImpacts.preparation.pending));
      setHostData('spellGeometryBuilt',String(spellImpacts.preparation.built));
      setHostData('spellPreparedPromoted',String(spellImpacts.preparation.promoted));
      setHostData('spellGpuWarmCount',String(spellImpacts.preparation.gpuWarmCount));
      const impactLights=spellImpacts.tick(now,props.environmentPreview?.pixelsPerFoot??12.8,reducedMotion.matches,id=>{
        const impact=props.spellImpacts?.find(e=>e.tokenId===id);if(!impact)return;
        const instance=instances.get(id),point=impact.fixed?impact:props.visualPosition?.(id)??impact;
        return {...point,visible:props.isVisibleAt?.(id,point.x,point.y)??true,
          height:instance?.mistBody?instance.mistBody.height*instance.root.scale.x:undefined};
      });
      setHostData('spellImpactCount',String(spellImpacts.kinds.length));
      setHostData('spellTransientCount',String(spellImpacts.transientCount));
      setHostData('spellImpactKinds',spellImpacts.kinds.join(','));
      setHostData('spellLightStrength',String(impactLights.reduce((sum,l)=>sum+l.strength,0)));
      const spellPosKey=impactLights.length?impactLights.map(l=>`${l.x},${l.height},${l.y}`).join('|'):'';
      if(spellPosKey!==lastSpellPositionsKey){lastSpellPositionsKey=spellPosKey;cachedSpellPositions=impactLights.length?JSON.stringify(impactLights.map(l=>[l.x,l.height,l.y])):'[]';}
      setHostData('spellLightPositions',cachedSpellPositions);
      // Full illumination remains the default; the overlay is a diagnostic comparison.
      battlefield?.lighting.setTransient(props.spellColorOverlay?[]:impactLights);
      spellColor.draw(props.spellColorOverlay?impactLights:[],view,props.tiltDegrees,props.rotationDegrees??0,props.width,props.height);
      if (tokensDirty) {
        tokensDirty = false;
        battlefield?.setTokens(props.tokens.map(token => {
          const instance=instances.get(token.id);
          const x=instance?.root.position.x??token.x,y=instance?.root.position.z??token.y;
          const body=instance?.mistBody?mistBodyInMap(instance.mistBody,x,y,instance.root.rotation.y,instance.root.scale.x):undefined;
          return {id:token.id,x,y,diameter:token.diameter,body,visible:!!instance?.root.visible && !token.hidden && !token.sharedSightOnly};
        }));
        if(battlefield){
          const ppf=props.environmentPreview?.pixelsPerFoot??12.8;
          const carriers=new Map((props.environmentPreview?.carriedLanterns??[]).map(t=>[t.id,t]));
          for(const token of props.tokens)if(token.carriedLantern&&!token.hidden)carriers.set(token.id,{...token,facing:token.facing??0});
          battlefield.lighting.setCarried([...carriers.values()].flatMap(token=>{
            const instance=instances.get(token.id),move=moves.get(token.id);
            const x=instance?.root.position.x??move?.x??token.x,y=instance?.root.position.z??move?.y??token.y;
            if(!(props.isVisibleAt?.(token.id,x,y)??true))return [];
            if(instance){
              const belt=instance.root.localToWorld(instance.lanternAnchor.clone()),facing=instance.root.rotation.y;
              return [{id:token.id,x,y,fixtureX:belt.x-Math.cos(facing)*ppf*.34+Math.sin(facing)*ppf*.08,fixtureY:belt.z+Math.sin(facing)*ppf*.34+Math.cos(facing)*ppf*.08,height:ppf*CARRIED_LIGHT_HEIGHT_FT,fixtureHeight:belt.y-ppf*.52,facing}];
            }
            const facing=move?.facing??token.facing,dx=-token.diameter*.30,dz=token.diameter*.10;
            return [{id:token.id,x,y,fixtureX:x+dx*Math.cos(facing)+dz*Math.sin(facing),fixtureY:y-dx*Math.sin(facing)+dz*Math.cos(facing),height:ppf*CARRIED_LIGHT_HEIGHT_FT,fixtureHeight:ppf*2.8,facing}];
          }));
        }
      }
      if(battlefield){
        const disturbMist=props.spellMist!==false&&spellMistEnabled(props.graphics?.resolved,!!props.environmentPreview?.mist,props.environmentPreview?.mistInteraction!==false,reducedMotion.matches);
        battlefield.setSpellMist(disturbMist?spellImpacts.mistImpulses(now,seconds,props.environmentPreview?.pixelsPerFoot??12.8):[],disturbMist);
        battlefield.tick(reducedMotion.matches?0:seconds);
        props.onVisionLights?.(battlefield.lighting.lights);
      }
      try {
        scene.updateMatrixWorld();
        spellImpacts.faceCamera(camera);
        timing?.begin();
        localShadows.render(renderer,scene,camera,battlefield?.lighting.lights.filter(l=>!l.transient)??[],[...instances].map(([id,i])=>({id,root:i.root,diameter:i.baseDiameter*i.root.scale.x,x:i.root.position.x,y:i.root.position.z,visible:i.root.visible&&!tokenById.get(id)?.sharedSightOnly,animated:animated&&i.shadowAnimated})),props.environmentPreview?.walls??EMPTY_WALLS,!!environment?.enabled&&environment.shadows,environment?.shadowLength??1.3,props.graphics,true);
        battlefield?.lighting.renderField(renderer,localShadows.revision);
        const sightFrame=props.visionCoverFrame?.();
        visionComposite?.gradeBodies(sightFrame,[...instances].filter(([,i])=>i.root.visible).map(([id,i])=>({slot:bodySlots.get(id)??0,x:i.root.position.x,y:i.root.position.z,radius:i.baseDiameter*i.root.scale.x*.5})),battlefield?.lighting.fieldUniforms,impactLights,props.environmentPreview?.walls);
        const lightMode=props.graphics?.miniatureLightMode??'directional';
        setHostData('miniatureLightMode',lightMode);
        for(const instance of instances.values())instance.torchLighting.update(battlefield?.lighting.lights??impactLights,instance.root,camera,!!props.environmentPreview?.darkvisionTerrain,props.environmentPreview?.walls,lightMode,battlefield?.lighting.fieldUniforms);
        const batching=batches.update([...instances].map(([id,i])=>({root:i.root,lighting:i.torchLighting,
          eligible:!['druk','varis','vanec',DEATH_SKULL.id,SPIRITUAL_WEAPON.id].includes(tokenById.get(id)?.definition.id??'')&&!i.mixer&&!i.fx&&!i.lightning&&!tokenById.get(id)?.sharedSightOnly&&!tokenById.get(id)?.hidden&&!tokenById.get(id)?.invisible&&!tokenById.get(id)?.mirrorImages})),batchingEnabled,true,(props.graphics?.resolved??'high')==='high');
        setHostData('batchLighting',(props.graphics?.resolved??'high')==='high'?'instance-rows':'shared-uniforms');
        // New batch meshes were added after the scene transform preparation.
        for(const child of scene.children)if(child.name==='batched-miniatures')child.updateMatrixWorld();
        setHostData('miniatureBatches',String(batching.batches));setHostData('batchedMeshInstances',String(batching.instances));
        battlefield?.prepareMist(renderer);
        const visible=new Set([...instances].filter(([,instance])=>instance.root.visible).map(([id])=>id));
        const sharedIds=new Set(props.tokens.filter(t=>t.sharedSightOnly).map(t=>t.id));
        const labels=props.nameLabels?.()??[];
        const renderedNames=names.sync(labels,visible,sharedIds);
        Object.assign(host.dataset,names.state);
        if ((archArtStudy || archArtLayer.hasArt || props.personalVision || battlefield || renderedNames.size || props.tokens.some(token => token.outline)) &&
          bodyMaskCache.needsRender(outlineMask,scene,camera,true)) {
          const originalLayers = camera.layers.mask;
          camera.layers.set(1); scene.overrideMaterial = maskMaterial;
          const shadowUpdate = renderer.shadowMap.needsUpdate;
          renderer.shadowMap.needsUpdate = false;
          renderer.setRenderTarget(outlineMask); renderer.clear(); renderer.render(scene, camera);
          if(props.tokens.some(t=>t.mirrorImages)) {
            // Lift raised duplicate pixels through terrain fog just like the
            // real figure. Alpha-aware sprites never become rectangle masks.
            const autoClear=renderer.autoClear;
            scene.overrideMaterial=null;camera.layers.set(6);renderer.autoClear=false;
            for(const [id,instance] of instances)instance.mirrors.setVisibilityPass(true,bodySlots.get(id));
            try {renderer.render(scene,camera);} finally {
              for(const instance of instances.values())instance.mirrors.setVisibilityPass(false);
              renderer.autoClear=autoClear;
            }
          }
          renderer.shadowMap.needsUpdate = shadowUpdate;
          scene.overrideMaterial = null; camera.layers.mask = originalLayers;
          renderer.setRenderTarget(null);
        }
        setHostData('bodyMaskUpdates',String(bodyMaskCache.updates));
        // Shared figures cannot cast shadows or light the viewer's actual map.
        // A depth-only pass of personal figures preserves overlap ordering.
        const sw=renderer.domElement.width,sh=renderer.domElement.height;
        const visibleSharedIds=[...sharedIds].filter(id=>visible.has(id));
        const sharedTokenIdsStr=visibleSharedIds.join(',');
        if(sharedTokenIdsCache!==sharedTokenIdsStr){sharedTokenIdsCache=sharedTokenIdsStr;sharedCanvas.dataset.tokenIds=sharedTokenIdsStr;}
        const colorMemory=useStore.getState().snapshot?.map?.explorationMode!=='off'&&!environment?.darkvisionTerrain;
        const gpuFloorActive=!!props.floorTerrain&&gpuMapFloor.ready;
        gpuMapFloor.setVisible(gpuFloorActive);
        gpuMapFloor.syncGroundSprites(gpuFloorActive ? (props.groundTokenSprites?.() ?? []) : []);
        setGpuFloorActive(gpuFloorActive);
        const hasExplored=!!sightFrame?.explored.length;
        const needsGpuMemory=hasExplored&&!!(props.environmentPreview?.heavyDarkness||props.environmentPreview?.darkvisionTerrain);
        let memoryTex:Texture|null=null;
        if(needsGpuMemory&&battlefield){
          battlefield.renderMemory(renderer,camera,props.memoryTerrainCanvas?.()??null,!!visionComposite);
          memoryTex=battlefield.memoryTexture;
        }else if(gpuFloorActive&&hasExplored){
          gpuMapFloor.renderMemory(renderer,camera,!!sightFrame.keepRevealed,props.floorTerrain!.exploredBrightness);
          memoryTex=gpuMapFloor.memoryTexture;
        }
        const useComposite=!!visionComposite&&!!sightFrame&&(!needsGpuMemory||!!memoryTex||sightFrame.memory?.dataset.ready==='true');
        const gpuCompositeActive=!!props.personalVision&&useComposite&&(!!sightFrame.enabled||(!!sightFrame.grade&&!sightFrame.grade.daylight));
        const sharedAnimated=visibleSharedIds.some(id=>{const inst=instances.get(id);return !!(inst?.mixer||inst?.fx||inst?.lightning||(!reducedMotion.matches&&tokenById.get(id)?.activeTurn));});
        // Static awareness need not redraw for weather or torch flicker. Camera,
        // pose, name, appearance and foreground occlusion changes invalidate it.
        const sharedKey=visibleSharedIds.length?JSON.stringify([sw,sh,gpuCompositeActive,camera.projectionMatrix.elements,camera.matrixWorld.elements,
          useStore.getState().snapshot?.map?.explorationMode,environment?.heavyDarkness,ambient.intensity,key.intensity,scene.environmentIntensity,ambient.color.toArray(),key.color.toArray(),
          props.tokens.map(t=>{const i=instances.get(t.id);return [t.id,t.sharedSightOnly,t.activeTurn,t.tint,t.shade,t.mirrorImages,i?.root.visible,i?.root.position.toArray(),i?.root.rotation.y,i?.root.scale.x];}),
          labels.filter(l=>!l.alwaysVisible).map(l=>{if(!labelVersions.has(l.canvas))labelVersions.set(l.canvas,++nextLabelVersion);return [l.id,labelVersions.get(l.canvas),l.points,l.opacity];})]):'';
        const renderSharedPass=()=>{
          const layers=camera.layers.mask,autoClear=renderer.autoClear;
          const ambientIntensity=ambient.intensity,keyIntensity=key.intensity,reflection=scene.environmentIntensity;
          const shadowUpdate=renderer.shadowMap.needsUpdate;
          const prevTarget=renderer.getRenderTarget(),clearAlpha=renderer.getClearAlpha();renderer.getClearColor(sharedClearColor);
          try{
            renderer.shadowMap.needsUpdate=false;
            if(gpuCompositeActive){
              if(sharedTarget.width!==sw||sharedTarget.height!==sh)sharedTarget.setSize(sw,sh);
              renderer.setRenderTarget(sharedTarget);renderer.setClearColor(0,0);renderer.autoClear=false;renderer.clear(true,true,true);
            }
            camera.layers.set(5);scene.overrideMaterial=sharedDepth;
            renderer.render(scene,camera);
            scene.overrideMaterial=null;camera.layers.set(4);renderer.autoClear=false;
            // Shared sight uses the map's unlit darkvision appearance. Daylight
            // lighting here made party sightings much brighter than personal sight.
            if(!environment?.heavyDarkness||colorMemory){
              ambient.intensity=NEUTRAL_MINIATURE_LIGHTING.ambient;key.intensity=NEUTRAL_MINIATURE_LIGHTING.key;
              scene.environmentIntensity=NEUTRAL_MINIATURE_LIGHTING.reflection;
            }
            for(const id of visibleSharedIds){const i=instances.get(id);if(i)i.torchLighting.update([],i.root,camera,!!environment?.darkvisionTerrain&&!colorMemory,[]);}
            renderer.render(scene,camera);
            if(!gpuCompositeActive){
              if(sharedCanvas.width!==sw||sharedCanvas.height!==sh){sharedCanvas.width=sw;sharedCanvas.height=sh;}
              sharedContext.clearRect(0,0,sw,sh);
              sharedContext.drawImage(renderer.domElement,0,0);
            }
          }finally{
            renderer.setRenderTarget(prevTarget);renderer.setClearColor(sharedClearColor,clearAlpha);
            camera.layers.mask=layers;renderer.autoClear=autoClear;scene.overrideMaterial=null;
            ambient.intensity=ambientIntensity;key.intensity=keyIntensity;scene.environmentIntensity=reflection;
            renderer.shadowMap.needsUpdate=shadowUpdate;
          }
        };
        if(gpuCompositeActive){
          sharedCanvas.style.display='none';
          if(!visibleSharedIds.length)sharedFrameKey='';
          else if(sharedKey!==sharedFrameKey||sharedAnimated){sharedFrameKey=sharedKey;renderSharedPass();}
        }else{
          sharedCanvas.style.filter=colorMemory?'none':'grayscale(1)';
          sharedCanvas.style.opacity=colorMemory?'1':'.78';
          sharedCanvas.style.display=visibleSharedIds.length?'block':'none';
          if(!visibleSharedIds.length){
            if(sharedFrameKey){sharedFrameKey='';sharedContext.clearRect(0,0,sw,sh);}
          }else if(sharedKey!==sharedFrameKey||sharedAnimated){
            sharedFrameKey=sharedKey;renderSharedPass();
          }
        }
        for(const id of sharedIds){const i=instances.get(id);if(i)i.root.visible=false;}
        raisedStudy?.update(useStore.getState().snapshot?.playerVision,props.visualPosition);
        // Keep the existing path until the remembered-art texture is ready;
        // this also covers daylight boards without an environment renderer.
        const deferSpells=!!props.personalVision&&(!useComposite||!!sightFrame?.enabled||!!sightFrame?.grade&&!sightFrame.grade.daylight);
        if(deferSpells)camera.layers.disable(SPELL_IMPACT_LAYER);else camera.layers.enable(SPELL_IMPACT_LAYER);
        const deferNames=!!props.personalVision&&useComposite&&!!(sightFrame?.enabled||(sightFrame?.grade&&!sightFrame.grade.daylight));
        if(deferNames)camera.layers.disable(MINIATURE_NAME_LAYER);else camera.layers.enable(MINIATURE_NAME_LAYER);
        if(gpuFloorActive)renderer.setClearColor(props.floorTerrain!.canvasBg,1);
        else renderer.setClearColor(0,0);
        renderer.render(scene, camera);
        if(gpuFloorActive)renderer.setClearColor(0,0);
        camera.layers.enable(SPELL_IMPACT_LAYER);
        camera.layers.enable(MINIATURE_NAME_LAYER);
        setHostData('colorDrawCalls',String(renderer.info.render.calls));
        setHostData('colorTriangles',String(renderer.info.render.triangles));
        if(lastLoadedUrlsVersion!==instancesVersion){lastLoadedUrlsVersion=instancesVersion;cachedLoadedUrls=JSON.stringify([...instances.values()].map(i=>i.url).sort());}
        setHostData('loadedModelUrls',cachedLoadedUrls);
        recordGraphicsFrame(now,!!(animated||atmosphereAnimated||settling||casting.length||spellImpacts.active),loading.size>0);
        const outlineRects:OutlineRect[]=[];
        const outlinedIds:string[]=[];
        const screenEntries:Array<{id:string;rect:OutlineRect;highlighted:boolean;instance:Instance}>=[];
        let hasBoldOutline=false;
        for(const [id,instance] of instances){
          const token=tokenById.get(id);if(!instance.root.visible||!token||token.invisible||token.sharedSightOnly)continue;
          const b=instance.outlineBounds;let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
          for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){
            const p=new Vector3(x,y,z).applyMatrix4(instance.root.matrixWorld).project(camera);
            const sx=(p.x+1)*props.width/2,sy=(p.y+1)*props.height/2;
            minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,sy);maxY=Math.max(maxY,sy);
          }
          const x=Math.max(0,Math.floor(minX)-6),y=Math.max(0,Math.floor(minY)-6);
          const rect:OutlineRect={x,y,width:Math.min(props.width,Math.ceil(maxX)+6)-x,height:Math.min(props.height,Math.ceil(maxY)+6)-y};
          const highlighted=!!instance.activeOutline&&!token.partiallyRevealed&&Boolean(token.selected||token.hovered);
          screenEntries.push({id,rect,highlighted,instance});
          if(!instance.activeOutline)continue;
          outlinedIds.push(id);
          if(instance.outlineBold)hasBoldOutline=true;
          outlineRects.push(rect);
        }
        setHostData('outlineMethod','silhouette');setHostData('outlineShells','0');setHostData('outlinedTokenIds',outlinedIds.join(','));
        battlefield?.renderMist(renderer,camera);
        archArtLayer.draw(useStore.getState().snapshot?.map?.id,view,props.width,props.height,props.tiltDegrees,props.rotationDegrees??0,
          [...instances.values()].map(i=>({x:i.root.position.x,y:i.root.position.z,visible:i.root.visible})),battlefield?.lighting,!!props.environmentPreview?.heavyDarkness);
        archArtStudy?.draw(useStore.getState().snapshot?.map?.id,view,props.width,props.height,props.tiltDegrees,props.rotationDegrees??0,
          [...instances.values()].map(i=>({x:i.root.position.x,y:i.root.position.z,visible:i.root.visible})),battlefield?.lighting,!!props.environmentPreview?.heavyDarkness);
        timing?.end();visionTiming?.begin();
        // Only run the X-ray highlight mask pass when a Selected or Hovered token
        // actually overlaps another visible token on screen, and cache its pixels
        // across idle animation frames while the camera and highlighted pose are unchanged.
        const overlappedHighlights = screenEntries.filter((entry) => {
          if (!entry.highlighted) return false;
          const a = entry.rect;
          return screenEntries.some((other) => {
            if (other.id === entry.id) return false;
            const b = other.rect;
            return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
          });
        });
        const hasHighlightXray = overlappedHighlights.length > 0;
        if (hasHighlightXray) {
          const anyAnimatedHighlight = overlappedHighlights.some((e) => !!e.instance.mixer);
          const highlightKey = anyAnimatedHighlight
            ? ''
            : `${currentCameraKey()}:${outlineResolution.value.x}x${outlineResolution.value.y}:` +
              overlappedHighlights
                .map((e) => {
                  const p = e.instance.root.position;
                  return `${e.id}@${p.x.toFixed(2)},${p.z.toFixed(2)},${e.instance.root.rotation.y.toFixed(3)},${e.instance.activeOutline ?? ''},${e.instance.outlineHovered ? 1 : 0}`;
                })
                .join(';');
          if (!highlightKey || highlightKey !== lastHighlightMaskKey) {
            const xraySaved: Array<[Mesh, number]> = [];
            for (const { instance } of overlappedHighlights) {
              if (instance.depthBodyProxy || instance.depthWeaponProxy) {
                if (instance.depthBodyProxy) { xraySaved.push([instance.depthBodyProxy, instance.depthBodyProxy.layers.mask]); instance.depthBodyProxy.layers.enable(9); }
                if (instance.depthWeaponProxy) { xraySaved.push([instance.depthWeaponProxy, instance.depthWeaponProxy.layers.mask]); instance.depthWeaponProxy.layers.enable(9); }
              } else {
                instance.root.children[0]?.traverse((node) => {
                  if (node instanceof Mesh && node.userData.outlineId > 0) {
                    xraySaved.push([node, node.layers.mask]);
                    node.layers.enable(9);
                  }
                });
              }
            }
            if (xraySaved.length > 0) {
              const savedLayers = camera.layers.mask;
              const savedShadow = renderer.shadowMap.needsUpdate;
              const savedOverride = scene.overrideMaterial;
              try {
                renderer.shadowMap.needsUpdate = false;
                camera.layers.set(9);
                scene.overrideMaterial = maskMaterial;
                renderer.setRenderTarget(highlightMask);
                renderer.clear();
                renderer.render(scene, camera);
                lastHighlightMaskKey = highlightKey;
              } finally {
                for (const [mesh, mask] of xraySaved) mesh.layers.mask = mask;
                renderer.shadowMap.needsUpdate = savedShadow;
                scene.overrideMaterial = savedOverride;
                camera.layers.mask = savedLayers;
                renderer.setRenderTarget(null);
              }
            }
          }
        } else {
          lastHighlightMaskKey = '';
        }
        visionLift?.render(false);
        silhouette.render(renderer,outlineRects,hasHighlightXray,hasBoldOutline,turnPulse);
        // Flashing spells light terrain in sight. Outside magical darkness all
        // of it is visible already, so only heavy darkness needs the reach.
        const flashes=useComposite&&sightFrame?.enabled&&sightFrame.grade?.heavy?impactLights.filter(l=>l.revealsTerrain).map(l=>({source:l,
          polygon:battlefield?.lighting.wallPolygon(l.id)??FLASH_CIRCLE.map(v=>({x:l.x+v.x*spellLightReach(l),y:l.y+v.y*spellLightReach(l)}))})):NO_FLASHES;
        visionComposite?.render(!!props.personalVision&&useComposite,sightFrame,camera,flashes,memoryTex,gpuFloorActive);
        if(gpuCompositeActive&&visibleSharedIds.length){
          sharedCompositeMaterial.uniforms.grayscale.value=colorMemory?0:1;
          sharedCompositeMaterial.uniforms.opacity.value=colorMemory?1:.78;
          const autoClear=renderer.autoClear;
          try{renderer.autoClear=false;renderer.render(sharedQuadScene,sharedQuadCamera);}
          finally{renderer.autoClear=autoClear;}
        }
        if(deferNames)names.renderForeground(renderer,camera,[...instances.values()].some(i=>i.root.visible&&i.hunterMark.visible));
        if(deferSpells){
          if(useComposite){
            // Drawn above terrain fog, so clip to the live sight cover here.
            spellImpacts.setCoverClip(sightFrame?.enabled&&visionComposite?visionComposite.cover:null);
            spellImpacts.renderForeground(renderer,camera);
            spellImpacts.setCoverClip(null);
          }else{
            spellImpacts.renderForeground(renderer,camera);
          }
        }
        setHostData('spellFogPass',deferSpells?(useComposite?'foreground':'legacy-lift'):'scene');
        visionTiming?.end();
        for(const id of sharedIds){const i=instances.get(id);if(i)i.root.visible=visible.has(id);}
        setHostData('lastRenderedPixelRatio',String(renderer.getPixelRatio()));
        setHostData('renderCount',String(++totalPaintCount));
        // Count distinct browser frames, not extra scene draws within a frame.
        if (_frameTime !== countedFrame) {
          countedFrame = _frameTime; paintCount++;
          setHostData('frameCount',String(++totalFrameCount));
        }
        if(now-paintEpoch>=1500){setHostData('renderFps',(paintCount*1000/(now-paintEpoch)).toFixed(1));paintCount=0;paintEpoch=now;}
        if (battlefield) {
          setHostData('environment',props.environmentPreview?.enabled ? 'on' : 'off');
          setHostData('shadows',String(!!props.environmentPreview?.enabled && props.environmentPreview.shadows));
          setHostData('directionalShadow',String(key.castShadow));
          for(const [name,value] of Object.entries(localShadows.state))setHostData(name,String(value));
          setHostData('groundReady',String(battlefield.ready));
          const environment=props.environmentPreview!;
          const boundsKey=`${environment.mapX??0}:${environment.mapY??0}:${environment.mapWidth}:${environment.mapHeight}`;
          if(boundsKey!==lastEnvBoundsKey){lastEnvBoundsKey=boundsKey;cachedEnvBounds=JSON.stringify([environment.mapX??0,environment.mapY??0,environment.mapWidth,environment.mapHeight]);}
          setHostData('environmentBounds',cachedEnvBounds);
          const mistState=battlefield.mistState;
          for(const [name,value] of Object.entries(battlefield.atmosphereState))setHostData(name,String(value));
          setHostData('mistVisible',String(mistState.visible));
          setHostData('mistCoverage',mistState.coverage);
          setHostData('mistHeight',String(mistState.height));
          setHostData('mistLayers',String(mistState.layers));
          setHostData('mistShadows',String(mistState.shadows));
          setHostData('mistForm','volume');
          setHostData('mistStyle','wisps');
          setHostData('mistQuality',mistState.quality);
          setHostData('mistScale',String(mistState.scale));
          setHostData('mistSteps',String(mistState.steps));
          setHostData('mistResolution',`${mistState.bufferWidth}x${mistState.bufferHeight}`);
          setHostData('mistDensityCache',String(mistState.densityCache));
          setHostData('mistCacheUpdates',String(mistState.cacheUpdates));
          setHostData('mistCacheResolution',mistState.cacheResolution);
          setHostData('mistCacheSlices',String(mistState.cacheSlices));
          setHostData('mistCacheHz',String(mistState.cacheHz));
          setHostData('mistWakes',String(mistState.wakes));
          setHostData('mistSpellImpulses',String(mistState.spellImpulses));
          setHostData('mistSpellEnabled',String(mistState.spellEnabled));
          setHostData('mistSpellSamples',String(mistState.spellSamples));
          setHostData('mistSpellUpdateMs',String(mistState.spellUpdateMs));
          setHostData('mistTime',String(mistState.time));
          setHostData('mistOldestWakeAge',String(mistState.oldestWakeAge));
          if(lastMistBodiesVersion!==instancesVersion||lastMistBodiesBattlefield!==!!battlefield){
            lastMistBodiesVersion=instancesVersion;lastMistBodiesBattlefield=!!battlefield;
            cachedMistBodies=JSON.stringify([...instances].flatMap(([id,instance])=>instance.mistBody?[{id,source:instance.mistBody.source,
              height:instance.mistBody.height*instance.root.scale.x,width:instance.mistBody.radiusX*2*instance.root.scale.x,depth:instance.mistBody.radiusZ*2*instance.root.scale.x}]:[]));
          }
          setHostData('mistBodies',cachedMistBodies);
          setHostData('mistObstacles',String(mistState.obstacles));
          setHostData('mistInteraction',String(mistState.enabled));
          if(timing){setHostData('gpuMs',String(timing.median===null?'unavailable':timing.median+(visionTiming?.median??0)));setHostData('gpuSamples',String(timing.count));
            setHostData('gpuSceneMs',String(timing.median??'unavailable'));setHostData('gpuVisionMs',String(visionTiming?.median??'unavailable'));}
        }
        const tokenNameCount=labels.filter(l=>!l.alwaysVisible&&renderedNames.has(l.id)).length;
        props.onRenderedNames?.(renderedNames);
        setHostData('nameRendering','per-pixel');setHostData('nameCount',String(tokenNameCount));
        publish();
      } catch(error) { console.error('Miniature WebGL rendering failed',error); fail(); }
    }
    if (!failed && (fastAnimation || archArtStudy?.animating || archArtLayer.animating || animated || atmosphereAnimated))
      queueDraw(fastAnimation?0:Math.max(0,1000/fps-(performance.now()-lastPaint)-2));
  };
  const queueDraw = (delay=0) => {
    if (frame || idleTimer || disposed || failed) return;
    if(delay>0){idleTimer=setTimeout(()=>{idleTimer=undefined;queueDraw();},delay);return;}
    frame = requestBattlefieldFrame(draw);
  };
  const invalidate = () => {

    if (disposed || failed || document.hidden) return;
    // Pointer/camera changes paint on the next frame even when an animated
    // miniature already has a frame pending under the quality's idle effect cap.
    lastPaint = 0;
    if(idleTimer){clearTimeout(idleTimer);idleTimer=undefined;}
    queueDraw();
  };
  const disposeInstance = (instance:Instance) => {
    batches.restore();
    instance.mirrors.dispose();
    const depthProxy=instance.depthProxyKey?depthProxyGeometries.get(instance.depthProxyKey):undefined;
    if(depthProxy&&--depthProxy.users===0){
      depthProxy.geometries.body?.dispose();
      depthProxy.geometries.weapon?.dispose();
      depthProxyGeometries.delete(instance.depthProxyKey!);
    }
    const silhouette=instance.movePreviewKey?movePreviewGeometries.get(instance.movePreviewKey):undefined;
    if(silhouette&&--silhouette.users===0){silhouette.geometry.dispose();movePreviewGeometries.delete(instance.movePreviewKey!);}
    setHostData('previewGeometryAssets',String(movePreviewGeometries.size));
    instance.mixer?.stopAllAction();
    if (instance.mixer) instance.mixer.uncacheRoot(instance.mixer.getRoot());
    scene.remove(instance.root);
    if (battlefield) renderer.shadowMap.needsUpdate = true;
    instance.mergedGeometries?.forEach((geometry) => geometry.dispose());
    instance.materials.forEach((material) => material.dispose());
    instance.torchLighting.dispose();
    instance.lightning?.dispose();
    instance.badgeMesh.geometry.dispose();instance.badgeMesh.material.dispose();instance.badgeTexture.dispose();
    instance.hpArcMesh.geometry.dispose();instance.hpArcMesh.material.dispose();instance.hpArcTexture.dispose();
    instance.hunterMark.material.map?.dispose();instance.hunterMark.material.dispose();
    instance.conditionRings.forEach(ring=>{ring.geometry.dispose();ring.material.dispose();});
    instance.turnRing.geometry.dispose();
    instance.turnRing.material.dispose();
    instance.turnRingTexture.dispose();
    instance.turnSpotlight.geometry.dispose();
    instance.turnSpotlight.material.dispose();
    instance.turnSpotlightTexture.dispose();
    instance.turnBeam.geometry.dispose();
    instance.turnBeam.material.dispose();
    instance.turnBeamTexture.dispose();
    instance.targetInnerRing.geometry.dispose();
    instance.targetInnerRing.material.dispose();
    instance.targetOuterRing.children.forEach((seg) => { if (seg instanceof Mesh) seg.geometry.dispose(); });
    instance.targetOuterMaterial.dispose();
  };
  const removeInstance = (id: string) => {
    if(preview?.id===id)clearPreview();cancelLoadingTask(`miniature:${id}`);cancelLoadingTask(`lod:${id}`);
    const instance = instances.get(id);
    if (!instance) return;
    tokensDirty = true;
    disposeInstance(instance);
    instances.delete(id);
    instancesVersion++;
    bodySlots.delete(id);
    loading.delete(id);
    moves.delete(id);
  };
  const applyOutline = (token: MiniatureToken, instance: Instance, position: { x: number; y: number }, force = false) => {
    const visibleHighlight = !token.invisible && !token.sharedSightOnly && !token.partiallyRevealed;
    const outlineSelected = !!token.selected && visibleHighlight;
    const outlineActiveTurn = !outlineSelected && !!token.activeTurn && visibleHighlight;
    const outlineHovered = !outlineSelected && !!token.hovered && visibleHighlight;
    const outlineBold = outlineSelected || outlineActiveTurn || outlineHovered;
    const baseOutline = visibleHighlight && token.outline && (props.isOutlineVisibleAt?.(token.id, position.x, position.y) ?? true) ? token.outline : undefined;
    // Priority: Selected (pure white) > Active Turn (warm gold, brightened softly when hovered) > Hover (soft silver-white) > Disposition.
    const activeOutline = outlineSelected
      ? '#ffffff'
      : outlineActiveTurn
        ? (outlineHovered ? '#fff2b2' : '#ffd21a')
        : outlineHovered
          ? '#e8f1ff'
          : baseOutline;
    const outlineHidden = !!token.hidden;
    if (!force && instance.outlineInitialized && instance.activeOutline === activeOutline && instance.outlineHidden === outlineHidden && instance.outlineBold === outlineBold && instance.outlineHovered === outlineHovered && instance.outlineActiveTurn === outlineActiveTurn) return;
    instance.outlineInitialized = true;
    instance.activeOutline = activeOutline;
    instance.outlineHidden = outlineHidden;
    instance.outlineBold = outlineBold;
    instance.outlineHovered = outlineHovered;
    instance.outlineActiveTurn = outlineActiveTurn;
    const baseAlpha = (outlineHidden ? 0.45 : 1) * (outlineSelected ? 1 : outlineActiveTurn ? 0.96 : outlineHovered ? 0.54 : 1);
    const outlineId = silhouette.slot(activeOutline, baseAlpha, outlineBold, outlineActiveTurn);
    const weaponOutlineId = outlineId ? silhouette.slot(activeOutline, baseAlpha * (outlineSelected ? 0.78 : outlineActiveTurn ? 0.72 : outlineHovered ? 0.55 : 0.25), outlineBold, outlineActiveTurn) : 0;
    const model = instance.root.children[0];
    model?.traverse(node => { if (node instanceof Mesh) node.userData.outlineId = node.userData.outlineWeapon ? weaponOutlineId : outlineId; });
    if (instance.depthBodyProxy) instance.depthBodyProxy.userData.outlineId = outlineId;
    if (instance.depthWeaponProxy) instance.depthWeaponProxy.userData.outlineId = weaponOutlineId;
  };
  const place = (token: MiniatureToken, instance: Instance) => {
    const appearanceKey=miniatureAppearanceKey(token,!!props.environmentPreview?.enabled&&!!props.environmentPreview.shadows);
    const appearanceChanged=appearanceKey!==instance.appearanceKey;
    instance.appearanceKey=appearanceKey;
    const factor = token.diameter / token.definition.baseDiameter;
    const position = {...(moves.get(token.id) ?? token),...props.visualPosition?.(token.id),...(preview?.id===token.id?{facing:preview.root.rotation.y}:{})};
    const visible=props.isVisibleAt?.(token.id,position.x,position.y) ?? true;
    if(battlefield && (instance.root.visible!==visible || instance.root.scale.x!==factor))renderer.shadowMap.needsUpdate=true;
    instance.root.scale.setScalar(factor);
    const model = instance.root.children[0];
    if(appearanceChanged){
    instancesVersion++;
    setHostData('bodyAppearanceUpdates',String(Number(hostDataCache.bodyAppearanceUpdates??host.dataset.bodyAppearanceUpdates??0)+1));
    const hasDepthProxies=!!(instance.depthBodyProxy||instance.depthWeaponProxy);
    model.traverse(node=>{
      if(!(node instanceof Mesh)||node.name==='disposition-outline')return;
      node.layers.disable(4);node.layers.disable(5);
      if(token.sharedSightOnly)node.layers.enable(4);
      else if(!hasDepthProxies)node.layers.enable(5);
      if(!bodySlots.has(token.id)){
        const used=new Set(bodySlots.values());let slot=1;while(slot<255&&used.has(slot))slot++;
        bodySlots.set(token.id,slot<255?slot:0);
      }
      node.userData.bodySlot=bodySlots.get(token.id);
    });
    for(const proxy of [instance.depthBodyProxy,instance.depthWeaponProxy]){
      if(!proxy)continue;
      proxy.layers.disable(4);proxy.layers.disable(5);
      if(!token.sharedSightOnly)proxy.layers.enable(5);
      proxy.userData.bodySlot=bodySlots.get(token.id);
      proxy.userData.sharedSightOnly=!!token.sharedSightOnly;
    }
    model.position.set(...token.definition.baseCenter.map((value) => -value) as [number, number, number]);
    model.updateMatrix();
    }
    if(battlefield && (instance.root.position.x!==position.x || instance.root.position.z!==position.y || instance.root.rotation.y!==(position.facing??0)))renderer.shadowMap.needsUpdate=true;
    instance.hunterMark.visible=!!token.hunterMarked && !token.sharedSightOnly && !token.partiallyRevealed;
    instance.root.visible = visible;
    instance.root.position.set(position.x, 0, position.y);
    instance.root.rotation.y = position.facing ?? 0;
    instance.updateTransform();
    instance.mirrors.update(token.mirrorImages??0,camera,!!token.sharedSightOnly,token.hidden);
        instance.combatBadge.rotation.y=(props.rotationDegrees??0)*Math.PI/180-instance.root.rotation.y;
    instance.hpArcGroup.rotation.y=(props.rotationDegrees??0)*Math.PI/180-instance.root.rotation.y;
    instance.combatBadge.visible=!!token.combatRole;
    instance.combatBadge.scale.setScalar(token.definition.baseDiameter);
    instance.badgeMesh.material.opacity=token.hidden ? .45 : 1;
    if(token.combatRole&&instance.badgeRole!==token.combatRole){
      const c=(instance.badgeTexture.image as HTMLCanvasElement).getContext('2d')!;
      c.clearRect(0,0,128,128);c.beginPath();c.arc(64,64,59,0,Math.PI*2);
      c.fillStyle='#0b0d12';c.fill();c.strokeStyle='#fff';c.lineWidth=6;c.stroke();
      c.font='76px "Segoe UI Emoji",sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillStyle='#fff';
      c.fillText(COMBAT_ROLE_ICON[token.combatRole],64,66);
      instance.badgeTexture.needsUpdate=true;instance.badgeRole=token.combatRole;
    }
    const showHpArc = token.hpFrac !== null && token.hpFrac !== undefined;
    instance.hpArcGroup.visible = showHpArc;
    instance.hpArcGroup.scale.setScalar(token.definition.baseDiameter);
    instance.hpArcMesh.material.opacity = token.hidden ? 0.45 : 1;
    if (token.sharedSightOnly) instance.hpArcMesh.layers.enable(4);
    else instance.hpArcMesh.layers.disable(4);
    if (showHpArc) {
      const tempFrac = token.tempHpFrac ?? 0;
      const hpKey = `${token.hpFrac!.toFixed(4)}|${tempFrac.toFixed(4)}`;
      if (instance.hpArcKey !== hpKey) {
        drawOnBaseHpArc(instance.hpArcTexture.image as HTMLCanvasElement, token.hpFrac!, tempFrac);
        instance.hpArcTexture.needsUpdate = true;
        instance.hpArcKey = hpKey;
      }
    }
    const condCount = Math.min(3, token.conditionColors?.length ?? 0);
    // Selection uses the bold white full-body silhouette outline rather than a ground ring,
    // so Active Turn always hugs tightly outside the inner condition rings.
    const ringLayout = computeTokenRingLayout3D(condCount, false);
    instance.conditionRings.forEach((ring,i)=>{
      const color=token.conditionColors?.[i];ring.visible=!!color;
      if(color)ring.material.color.set(color);
      ring.scale.setScalar(token.definition.baseDiameter);
      ring.material.opacity=token.hidden ? .45 : 1;
    });
    const placeYaw = (props.rotationDegrees ?? 0) * Math.PI / 180 - instance.root.rotation.y;
    instance.turnRingGroup.rotation.y = placeYaw;
    const turnKey = `${ringLayout.turn.inner.toFixed(4)}:${ringLayout.turn.outer.toFixed(4)}`;
    if (instance.turnRingKey !== turnKey) {
      drawTurnCompassRing(instance.turnRingTexture.image as HTMLCanvasElement, ringLayout.turn);
      instance.turnRingTexture.needsUpdate = true;
      drawTurnSpotlight(instance.turnSpotlightTexture.image as HTMLCanvasElement, ringLayout.turn.outer);
      instance.turnSpotlightTexture.needsUpdate = true;
      instance.turnRingKey = turnKey;
    }
    instance.turnRing.visible = !!token.activeTurn;
    instance.turnRingGroup.scale.setScalar(token.definition.baseDiameter);
    instance.turnRing.material.opacity = token.hidden ? 0.45 : 0.96;
    instance.turnSpotlight.visible = !!token.activeTurn;
    instance.turnSpotlight.scale.setScalar(token.definition.baseDiameter);
    instance.turnSpotlight.material.opacity = token.hidden ? 0.45 : 0.95;
    const isNowActiveTurn = !!token.activeTurn;
    if (instance.wasActiveTurn === false && isNowActiveTurn && !reducedMotion.matches) {
      instance.turnFlareStart = performance.now();
    } else if (!isNowActiveTurn) {
      instance.turnFlareStart = undefined;
      instance.turnBeam.visible = false;
    }
    instance.wasActiveTurn = isNowActiveTurn;
    const beamRadialScale = token.definition.baseDiameter * (ringLayout.turn.outer / 0.62);
    instance.turnBeamBaseRadius = beamRadialScale;
    instance.turnBeam.scale.set(beamRadialScale, token.definition.baseDiameter, beamRadialScale);
    instance.turnBeam.position.y = token.definition.baseDiameter * 1.6;
    if (instance.turnFlareStart === undefined) instance.turnBeam.visible = false;
    if (token.sharedSightOnly) {
      instance.turnRing.layers.enable(4);
      instance.turnSpotlight.layers.enable(4);
      instance.turnBeam.layers.enable(4);
    } else {
      instance.turnRing.layers.disable(4);
      instance.turnSpotlight.layers.disable(4);
      instance.turnBeam.layers.disable(4);
    }
    updateTargetRing(token, instance, (performance.now() - started) / 1000);
    applyOutline(token, instance, position, appearanceChanged);
    if(appearanceChanged){
    instance.materials.forEach((material, index) => {
      if (material instanceof MeshStandardMaterial && instance.originalColors[index]) {
        material.color.copy(instance.originalColors[index]!);
        if (token.tint && !material.userData.pewterBase) material.color.multiply(new Color(token.tint));
        if (token.shade && !material.userData.pewterBase) material.color.multiply(new Color(...token.shade));
      }
      const transparent = !!(token.hidden || token.invisible || instance.originalTransparent[index]);
      if (material.transparent !== transparent) { material.transparent = transparent; material.needsUpdate = true; }
      const targetOpacity=token.invisible?.28:token.hidden?.45:1;
      const previous=opacityFades.get(token.id);
      if(!previous)opacityFades.set(token.id,{start:performance.now(),from:targetOpacity,to:targetOpacity,value:targetOpacity});
      else if(previous.to!==targetOpacity)opacityFades.set(token.id,{start:performance.now(),from:previous.value,to:targetOpacity,value:previous.value});
      material.opacity = instance.originalOpacity[index]*opacityFades.get(token.id)!.value;
    });
    {
      if(battlefield&&!instance.mistBody)instance.mistBody=instance.measureBody();
      const casts=!!props.environmentPreview?.enabled && props.environmentPreview.shadows && !token.hidden && !token.sharedSightOnly;
      model.traverse(node=>{if(node instanceof Mesh && node.name !== 'disposition-outline'){
        const opaque=(Array.isArray(node.material)?node.material:[node.material]).every(material=>!material.transparent);
        if(node.castShadow !== (casts && opaque))renderer.shadowMap.needsUpdate=true;
        node.castShadow=casts && opaque;node.receiveShadow=casts && opaque;
      }});
    }
    }
  };
  // Warm parsed models and their textures without creating hidden token instances.
  const loadDefinition = (definition: MiniatureDefinition) => {
      if(['druk','varis','vanec'].includes(definition.id))playerAssetUrls.add(definition.url);
      if(definition.url===SPIRITUAL_WEAPON.url){
        if(!assets.has(definition.url)){
          const model=createSpiritualWeapon();
          assets.set(definition.url,Promise.resolve({scene:model,scenes:[model],animations:[],cameras:[],asset:{version:'2.0'},userData:{}} as unknown as GLTF));
        }
        return;
      }
      if (!assets.has(definition.url)) {
        sharedTextures.beginLoad();
        assets.set(definition.url, loader.loadAsync(definition.url).catch(error=>{if(!definition.fallbackUrl)throw error;console.warn('Lighter miniature unavailable; loading original',definition.id);return loader.loadAsync(definition.fallbackUrl);})
          .then(async gltf => {
            const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            gltf.scene.traverse(node => {
              if (!(node instanceof Mesh)) return;
              for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
                if (!material || typeof material !== 'object') continue;
                for (const value of Object.values(material)) {
                  if (value instanceof Texture && value.anisotropy < maxAniso) {
                    value.anisotropy = maxAniso;
                    if (sharedTextures.isShared(value)) value.version = Math.max(1, value.version) + 1;
                    else value.needsUpdate = true;
                  }
                }
              }
            });
            try {
              const prepared = await prepareMiniatureBase(gltf, definition, maxAniso);
              sharedTextures.retainAsset(prepared);
              return prepared;
            } catch (error) {
              console.warn('Miniature base texture unavailable', error);
              sharedTextures.retainAsset(gltf);
              return gltf;
            }
          }).catch(() => { failedAssets.add(definition.url); if (!disposed) invalidate(); return null; })
          .finally(() => { sharedTextures.endLoad(); }));
      }
      if (definition.fxUrl && !manifests.has(definition.fxUrl)) {
        manifests.set(definition.fxUrl, fetch(definition.fxUrl, { signal: abort.signal })
          .then(async (response) => response.ok ? await response.json() as FxManifest : null).catch(() => null));
      }
  };
  const publishPreloads=()=>{
    const urls=(props.preloadDefinitions??[]).map(d=>miniatureForPreload(d,props.graphics?.modelQuality??'high').url);
    setHostData('preloadModelCount',String(new Set(urls).size));
    setHostData('preloadReadyCount',String(new Set(urls.filter(url=>warmedAssets.has(url))).size));
    setHostData('preloadedModelUrls',JSON.stringify(urls.filter(url=>warmedAssets.has(url))));
  };
  const queuePreloads=(definitions:readonly MiniatureDefinition[])=>{
    const wanted=new Set(definitions.map(d=>d.url));
    for(const url of preloadQueue.keys())if(!wanted.has(url)){preloadQueue.delete(url);cancelLoadingTask(`preload:${url}`);}
    for(const definition of definitions)if(!warmedAssets.has(definition.url)&&!failedAssets.has(definition.url)){preloadQueue.set(definition.url,definition);startLoadingTask({id:`preload:${definition.url}`,category:'preload',weight:1.5,progress:0.12,stageCeiling:0.45});}
    publishPreloads();
    const advance=async()=>{
      preloadTimer=undefined;
      if(disposed||failed||preloadRunning||document.hidden)return;
      // Visible figures get first use of the network and decoder. Background
      // work is serial so a crowded map doesn't flood a phone with GLB decodes.
      if(loading.size){preloadTimer=setTimeout(()=>void advance(),100);return;}
      const definition=preloadQueue.values().next().value as MiniatureDefinition|undefined;
      if(!definition)return;
      preloadQueue.delete(definition.url);preloadRunning=true;backgroundAssetUrls.add(definition.url);updateLoadingTaskStage(`preload:${definition.url}`,'preload',0.38,0.9);
      try{
        loadDefinition(definition);
        const asset=await assets.get(definition.url);
        if(asset&&!disposed&&assets.has(definition.url)){
          // Download/parse alone still leaves the first texture upload for the
          // reveal frame. Upload now without adding any figure to the scene.
          const textures=new Set<Texture>();
          asset.scene.traverse(node=>{if(node instanceof Mesh)for(const material of Array.isArray(node.material)?node.material:[node.material]){
            for(const value of Object.values(material))if(value instanceof Texture)textures.add(value);
          }});
          for(const texture of textures)renderer.initTexture(texture);
          warmedAssets.add(definition.url);completeLoadingTask(`preload:${definition.url}`);
        }
      }catch(error){if(!disposed)console.warn('Miniature background preparation failed',error);}
      finally{
        preloadRunning=false;if(!warmedAssets.has(definition.url))cancelLoadingTask(`preload:${definition.url}`);
        if(!disposed){publishPreloads();evictRetiredPlayerAssets();preloadTimer=setTimeout(()=>void advance(),75);}
      }
    };
    if(!preloadRunning&&!preloadTimer&&preloadQueue.size)preloadTimer=setTimeout(()=>void advance(),150);
  };
  const raisedStudy=import.meta.env.VITE_COURTYARD_STUDY==='1'&&new URLSearchParams(location.search).get('raisedWalls')==='1'
    ?createRaisedMapStudy(scene,host,invalidate):null;
  const archArtLayer=createArchArtLayer(renderer,outlineMask.texture,host,invalidate);
  const archArtStudy=import.meta.env.VITE_ARCH_ART_STUDY==='1'&&new URLSearchParams(location.search).get('archArt')==='1'
    ?createArchArtStudy(renderer,outlineMask.texture,host,invalidate):null;
  const activatePrepared=(token:MiniatureToken)=>{
    const instance=preparedInstances.get(token.id);
    if(!instance||instance.url!==token.definition.url)return;
    preparedInstances.delete(token.id);batches.restore();
    const old=instances.get(token.id);
    if(old){
      if(preview?.id===token.id)clearPreview();
      scene.remove(old.root);
      const quality=props.graphics?.modelQuality??'high';
      const pair=miniatureLodPair(quality);
      const allowed=[pair.far,pair.near].map(level=>miniatureForLod(token.definition,level,quality).url);

      if(old.modelId===instance.modelId&&allowed.includes(old.url))preparedInstances.set(token.id,old);
      else disposeInstance(old);
    }
    instances.set(token.id,instance);instancesVersion++;place(token,instance);scene.add(instance.root);tokensDirty=true;
    setHostData('lodSwapCount',String(Number(hostDataCache.lodSwapCount??host.dataset.lodSwapCount??0)+1));
    if(battlefield)renderer.shadowMap.needsUpdate=true;
    invalidate();
  };
  const planLod=(next:Props)=>{
    updateCamera();lodVisibility.update(camera);
    const onScreenIds:string[]=[],wanted=new Map<string,MiniatureDefinition>(),levels=new Map<string,MiniatureLod>();
    let pending=false;lodTransitions.retain(next.tokens.map(t=>t.id));
    const tokens=next.tokens.map(token=>{
      const c=new Vector3(token.x,0,token.y).project(camera);
      const projectedDiameter=Math.max(...[new Vector3(token.x+token.diameter/2,0,token.y),new Vector3(token.x,0,token.y+token.diameter/2)].map(p=>{p.project(camera);return Math.hypot((p.x-c.x)*next.width,(p.y-c.y)*next.height)}));
      const diameter=Math.max(token.diameter*Math.max(0.0001,view.scale),Number.isFinite(projectedDiameter)?projectedDiameter:0);
      const instance=instances.get(token.id);
      const onScreen=!!instance&&(next.isVisibleAt?.(token.id,instance.root.position.x,instance.root.position.z)??instance.root.visible)
        &&lodVisibility.contains(instance.outlineBounds,instance.root.matrixWorld);
      if(onScreen)onScreenIds.push(token.id);
      const quality=next.graphics?.modelQuality??'high';
      const pair=miniatureLodPair(quality),near=miniatureForLod(token.definition,pair.near,quality);
      const far=miniatureForLod(token.definition,pair.far,quality);
      const minimumPixels=pair.near==='high'?near.highDetail?.minPixels:pair.near==='balanced'?near.balancedDetail?.minPixels:undefined;
      const hasNear=wantedModels.get(token.id)?.url===near.url||preparedInstances.get(token.id)?.url===near.url||instance?.url===near.url||loading.get(token.id)===near.url||lodLevels.get(token.id)===pair.near;
      const wantsPrefetch=miniatureLodShouldPrepare(diameter,quality,true,minimumPixels);
      const effectiveOnScreen=onScreen||(minimumPixels===undefined&&wantsPrefetch&&hasNear);
      const desired=near.url===far.url?pair.far:miniatureLodForPixels(diameter,quality,lodLevels.get(token.id),effectiveOnScreen,minimumPixels);
      const decision=lodTransitions.resolve(token.id,desired,near.url!==far.url&&instance?.url===near.url?pair.near:pair.far,effectiveOnScreen,performance.now(),pair.far);


      const level=decision.level;pending||=decision.pending;
      levels.set(token.id,level);
      const definition=level===pair.near?near:far;
      // Measured upgrades stay eligible only near their pixel threshold.
      // Preserve the wider reuse window for legacy catalog entries.
      const keepNear=onScreen&&(wantsPrefetch||(minimumPixels===undefined&&hasNear));
      wanted.set(token.id,near.url!==far.url&&keepNear?near:definition);
      return {...token,definition};
    });
    return {tokens,wanted,levels,onScreenIds,pending,key:JSON.stringify(tokens.map(t=>[t.id,t.definition.url,wanted.get(t.id)!.url]))};
  };
  const sync = (next: Props, forceSceneSync = false) => {
    if (disposed || failed) return;
    const nextPixelRatio = rollBackgroundBudget(Math.min(window.devicePixelRatio || 1, next.graphics?.pixelRatioCap??2),!!next.rollBackground,!!next.rollBackgroundPrepared).pixelRatio;
    const nextMapId = useStore.getState().snapshot?.map?.id;
    if (!forceSceneSync && hasRendered && syncedScene && syncedScene.tokens === next.tokens && syncedScene.preloadDefinitions === next.preloadDefinitions && syncedScene.environmentPreview === next.environmentPreview && syncedScene.floorTerrain === next.floorTerrain && syncedScene.spellImpacts === next.spellImpacts && syncedScene.spellFog === next.spellFog && syncedScene.preparedSpellImpacts === next.preparedSpellImpacts && syncedScene.spellColorOverlay === next.spellColorOverlay && syncedScene.spellMist === next.spellMist && syncedScene.personalVision === next.personalVision && syncedScene.rollBackground === next.rollBackground && syncedScene.rollBackgroundPrepared === next.rollBackgroundPrepared && syncedScene.graphics === next.graphics && syncedScene.width === next.width && syncedScene.height === next.height && syncedScene.pixelRatio === nextPixelRatio && syncedScene.mapId === nextMapId) {
      sourceProps = next;
      const targetIdsChanged = props.rayTargetIds !== next.rayTargetIds;
      const liveTilt = props.tiltDegrees, liveRotation = props.rotationDegrees;
      props = { ...next, tokens: props.tokens, tiltDegrees: next.tiltDegrees === committedTilt ? liveTilt : next.tiltDegrees, rotationDegrees: (next.rotationDegrees ?? 0) === committedRotation ? liveRotation : next.rotationDegrees };
      committedTilt = next.tiltDegrees; committedRotation = next.rotationDegrees ?? 0;
      if (next.view !== committedView) { view = next.view; committedView = next.view; }
      updateCamera(); scheduleLod();
      if (targetIdsChanged) invalidate();
      if (currentCameraKey() !== drawnCameraKey) { cancelBattlefieldFrame(frame); frame = 0; lastPaint = 0; if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; } draw(performance.now()); }
      return;
    }
    syncedScene = { tokens: next.tokens, preloadDefinitions: next.preloadDefinitions, environmentPreview: next.environmentPreview, floorTerrain: next.floorTerrain, spellImpacts: next.spellImpacts, spellFog: next.spellFog, preparedSpellImpacts: next.preparedSpellImpacts, spellColorOverlay: next.spellColorOverlay, spellMist: next.spellMist, personalVision: next.personalVision, rollBackground: next.rollBackground, rollBackgroundPrepared: next.rollBackgroundPrepared, graphics: next.graphics, width: next.width, height: next.height, pixelRatio: nextPixelRatio, mapId: nextMapId };
    tokensDirty = true;
    if (disposed || failed) return;
    batches.restore();
    sourceProps=next;
    const liveTilt=props.tiltDegrees,liveRotation=props.rotationDegrees;
    props = {...next,tiltDegrees:next.tiltDegrees===committedTilt?liveTilt:next.tiltDegrees,
      rotationDegrees:(next.rotationDegrees??0)===committedRotation?liveRotation:next.rotationDegrees};
    committedTilt=next.tiltDegrees;committedRotation=next.rotationDegrees??0;
    tokenById=new Map(next.tokens.map(t=>[t.id,t]));
    const archSnapshot=useStore.getState().snapshot;archArtLayer.sync(archSnapshot?.map,archSnapshot?.mapImages);
    const marks=next.footprints?.()??[];footprints.sync(marks);setHostData('footprintCount',String(marks.length));
    raisedStudy?.sync(useStore.getState().snapshot?.map?.id);
    spellImpacts.sync(next.spellImpacts??[],performance.now());
    // Unrelated snapshots during an imperative Konva pan must not restore the
    // last committed camera position before dragend commits the new view.
    if (next.view !== committedView) { view = next.view; committedView = next.view; }
    const pixelRatio = rollBackgroundBudget(Math.min(window.devicePixelRatio || 1, next.graphics?.pixelRatioCap??2),!!next.rollBackground,!!next.rollBackgroundPrepared).pixelRatio;
    setHostData('rollBackground',next.rollBackground?'reduced':'full');
    setHostData('backgroundFpsCap',next.rollBackground?'12':'60');
    setHostData('graphicsQuality',next.graphics?.resolved??'high');
    setHostData('modelQuality',next.graphics?.modelQuality==='high'?'original':next.graphics?.modelQuality==='balanced'?'balanced':'light');
    setHostData('renderPixelRatio',String(pixelRatio));
    setHostData('backgroundPrepared',String(!!next.rollBackgroundPrepared));
    if (next.width !== renderedWidth || next.height !== renderedHeight || pixelRatio !== renderedPixelRatio) {
      renderedWidth = next.width; renderedHeight = next.height; renderedPixelRatio = pixelRatio;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(Math.max(1, next.width), Math.max(1, next.height), false);
      renderer.getDrawingBufferSize(outlineResolution.value);
      outlineMask.setSize(outlineResolution.value.x, outlineResolution.value.y);
      highlightMask.setSize(outlineResolution.value.x, outlineResolution.value.y);
    }
    gpuMapFloor.update(next.floorTerrain, next.graphics?.maxMapTextureResolutionPx ?? 8192);
    if(next.environmentPreview){
      if(!battlefield)battlefield=createBattlefieldEnvironment(scene,renderer,key,next.environmentPreview,{texture:outlineMask.depthTexture!,resolution:outlineResolution.value},localShadows.uniforms,invalidate,ambient);
      else if(lastEnvironment!==next.environmentPreview)battlefield.update(next.environmentPreview);
      lastEnvironment=next.environmentPreview;
    } else if(battlefield){battlefield.dispose();battlefield=null;lastEnvironment=undefined;hadPreparedTransientLights=false;ambient.intensity=2;
      setHostData('environment','off');setHostData('mistVisible','false');setHostData('shadows','false');setHostData('mistWakes','0');
      setHostData('weather','none');setHostData('weatherCount','0');setHostData('lighting','off');setHostData('lightCount','0');
      setHostData('carriedLanternCount','0');setHostData('visibleTorchCount','0');setHostData('carriedLanternPositions','[]');
    }
    const plan=planLod(props);lodDecisionKey=plan.key;
    wantedModels.clear();for(const[id,definition]of plan.wanted)wantedModels.set(id,definition);
    props={...props,tokens:plan.tokens};
    for(const[id,level]of plan.levels)lodLevels.set(id,level);
    next=props;tokenById=new Map(next.tokens.map(t=>[t.id,t]));
    setHostData('modelLods',JSON.stringify(Object.fromEntries(lodLevels)));
    setHostData('lodOnScreenIds',JSON.stringify(plan.onScreenIds));
    setHostData('modelUrls',JSON.stringify(next.tokens.map(t=>t.definition.url)));
    shaderWarmup.update(camera,scene,`${renderer.shadowMap.enabled}:${key.castShadow}:${!!scene.environment}`);
    for (const [id, url] of loading) {
      if (!next.tokens.some((token) => token.id === id && (token.definition.url === url||wantedModels.get(id)?.url===url))) {loading.delete(id);cancelLoadingTask(`miniature:${id}`);cancelLoadingTask(`lod:${id}`);}
    }
    for(const[id,instance]of preparedInstances){
      const quality=next.graphics?.modelQuality??'high',pair=miniatureLodPair(quality);
      const token=tokenById.get(id),allowed=token?[miniatureForLod(token.definition,pair.far,quality).url]:[];
      if(!token||token.definition.id!==instance.modelId||![token.definition.url,wantedModels.get(id)?.url,...allowed].includes(instance.url)){

        preparedInstances.delete(id);disposeInstance(instance);instancesVersion++;
      }
    }
    for (const id of moves.keys()) {
      if (!next.tokens.some((token) => token.id === id) && !next.environmentPreview?.carriedLanterns?.some(t=>t.id===id)) moves.delete(id);
    }
    for(const id of lodLevels.keys())if(!tokenById.has(id))lodLevels.delete(id);
    for (const [id, instance] of instances) {
      const token = tokenById.get(id);
      if (!token || token.definition.id!==instance.modelId) removeInstance(id);
    }
    for (const token of next.tokens) {
      const move = moves.get(token.id);
      // Keep the release position until the authoritative snapshot acknowledges
      // or corrects it. A rejected move returns to its source after a short grace.
      if (move && Number.isFinite(move.until) && (token.x !== move.fromX || token.y !== move.fromY)) moves.delete(token.id);
      activatePrepared(token);
      const existing = instances.get(token.id);
      if (existing) place(token, existing);
      // A graphics-mode change can turn the old distant body into the new
      // close tier (Low -> Low). Prepare a missing display tier first; retaining
      // that ready close body must not prevent the new distant model loading.
      const missingDisplay=existing&&existing.url!==token.definition.url&&preparedInstances.get(token.id)?.url!==token.definition.url;
      const definition=missingDisplay?token.definition:wantedModels.get(token.id)??token.definition;
      if(existing?.url===definition.url||preparedInstances.get(token.id)?.url===definition.url)continue;
      if (failed || failedAssets.has(definition.url) || loading.get(token.id) === definition.url) continue;
      loading.set(token.id, definition.url);const taskCategory=existing?'lod':'miniature',taskId=`${taskCategory}:${token.id}`;updateLoadingTaskStage(taskId,taskCategory,0.16,0.44);
      loadDefinition(definition);
      void assets.get(definition.url)!.then(async (gltf) => {
        if (disposed || failed || !gltf) {if(loading.get(token.id)===definition.url)loading.delete(token.id);cancelLoadingTask(taskId);return;}
        const current=tokenById.get(token.id);
        const wanted=()=>tokenById.get(token.id)?.definition.url===definition.url||wantedModels.get(token.id)?.url===definition.url;
        if (!current || !wanted() || instances.get(token.id)?.url===definition.url) {if(loading.get(token.id)===definition.url)loading.delete(token.id);cancelLoadingTask(taskId);return;}updateLoadingTaskStage(taskId,taskCategory,0.48,0.76);
        const root = new Group();
        const updateTransform=createMiniatureTransform(root);
        // Animated source transforms remain intact below this base-centering group.
        const centered = new Group();
        const model = gltf.scene.clone(true);
        const isTrackHiddenByProceduralFx=(trackName:string)=>
          definition.id==='vanec'&&/^(Palm_Lightning_|Staff_Lightning_)/.test(trackName.split('.')[0]??'');
        const isTrackOnVisibleNode=(trackName:string)=>{
          if(isTrackHiddenByProceduralFx(trackName))return false;
          const nodeName=trackName.split('.')[0];
          if(!nodeName)return true;
          let node:Object3D|null|undefined=model.getObjectByName(nodeName);
          if(!node)return true;
          while(node){
            if(!node.visible)return false;
            if(node===model)break;
            node=node.parent;
          }
          return true;
        };
        const hasVisibleAnimation=gltf.animations.some(clip=>clip.tracks.some(track=>!isTrackHiddenByProceduralFx(track.name)&&isTrackOnVisibleNode(track.name)));
        if(!hasVisibleAnimation)retainMiniatureLocalTransforms(model);
        centered.matrixAutoUpdate=false;
        let measured=measurements.get(definition.url);
        if(!measured){measured={anchor:measureLanternAnchor(model,definition),baseRimY:measureBaseRimHeight(model,definition),pickHull:buildMiniaturePickHull(model,definition)};measurements.set(definition.url,measured);}
        const lanternAnchor=measured.anchor.clone(),torchLighting=createMiniatureTorchLighting(localShadows.uniforms);
        const measureBody=()=>measured!.body??(measured!.body=measureMistBody(gltf.scene,definition));
        centered.add(model); root.add(centered);
        // A ground-plane marker in the same depth buffer as the miniature:
        // body, base and weapons occlude its rear arc. It follows live drags
        // through the root group and never participates in pointer input.
        const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        const turnSpotlightCanvas = document.createElement('canvas');
        turnSpotlightCanvas.width = turnSpotlightCanvas.height = 256;
        const turnSpotlightTexture = new CanvasTexture(turnSpotlightCanvas);
        turnSpotlightTexture.colorSpace = SRGBColorSpace;
        const turnSpotlight = new Mesh(
          new PlaneGeometry(TURN_SPOTLIGHT_PLANE_SIZE, TURN_SPOTLIGHT_PLANE_SIZE),
          new MeshBasicMaterial({
            map: turnSpotlightTexture, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthTest: true, depthWrite: false, toneMapped: false,
          }),
        );
        turnSpotlight.name = 'token-turn-spotlight';
        turnSpotlight.rotation.x = -Math.PI / 2;
        turnSpotlight.position.y = 0.0022;
        turnSpotlight.renderOrder = -2;
        turnSpotlight.visible = false;
        root.add(turnSpotlight);

        const turnBeamCanvas = document.createElement('canvas');
        turnBeamCanvas.width = 256;
        turnBeamCanvas.height = 128;
        drawTurnBeamTexture(turnBeamCanvas);
        const turnBeamTexture = new CanvasTexture(turnBeamCanvas);
        turnBeamTexture.colorSpace = SRGBColorSpace;
        const turnBeam = new Mesh(
          new CylinderGeometry(0.28, 0.62, 3.2, 48, 1, true),
          new MeshBasicMaterial({
            map: turnBeamTexture, transparent: true, opacity: 0.96, blending: AdditiveBlending, side: DoubleSide, depthTest: true, depthWrite: false, toneMapped: false,
          }),
        );
        turnBeam.name = 'token-turn-beam';
        turnBeam.position.y = 1.6;
        turnBeam.renderOrder = 12;
        turnBeam.visible = false;
        root.add(turnBeam);

        const turnRingCanvas = document.createElement('canvas');
        turnRingCanvas.width = turnRingCanvas.height = 512;
        const turnRingTexture = new CanvasTexture(turnRingCanvas);
        turnRingTexture.colorSpace = SRGBColorSpace;
        turnRingTexture.anisotropy = maxAniso;
        const turnRing = new Mesh(
          new PlaneGeometry(TURN_COMPASS_PLANE_SIZE, TURN_COMPASS_PLANE_SIZE),
          new MeshBasicMaterial({
            map: turnRingTexture, transparent: true, opacity: 0.96, depthTest: true, depthWrite: false, toneMapped: false,
          }),
        );
        turnRing.name = 'token-turn-ring';
        turnRing.rotation.x = -Math.PI / 2;
        turnRing.position.y = 0.0042;
        turnRing.renderOrder = -1;
        turnRing.visible = false;
        const turnRingGroup = new Group();
        turnRingGroup.add(turnRing);
        root.add(turnRingGroup);
        const targetInnerRing = new Mesh(
          new RingGeometry(0.502, 0.548, 96),
          new MeshBasicMaterial({ color: '#e23b3b', transparent: true, opacity: 0.92, depthTest: true, depthWrite: false, toneMapped: false }),
        );
        targetInnerRing.renderOrder = -1;
        const targetOuterMaterial = new MeshBasicMaterial({
          color: '#ff8a8a', transparent: true, opacity: 0.88, depthTest: true, depthWrite: false, toneMapped: false,
        });
        const targetOuterRing = new Group();
        for (let i = 0; i < 12; i++) {
          const dash = new Mesh(new RingGeometry(0.562, 0.596, 8, 1, (i * Math.PI) / 6, Math.PI / 9), targetOuterMaterial);
          dash.renderOrder = -1;
          targetOuterRing.add(dash);
        }
        const targetRing = new Group();
        targetRing.name = 'token-target-ring';
        targetRing.rotation.x = -Math.PI / 2;
        targetRing.position.y = 0.0035;
        targetRing.visible = false;
        targetRing.add(targetInnerRing, targetOuterRing);
        root.add(targetRing);
        // Condition markers share the miniatures' depth buffer, so every
        // foreground body/base occludes them, including neighboring figures.
        const conditionRings=Array.from({length:3},(_,i)=>{
          const band=conditionRingBand3D(i);
          const ring=new Mesh(new RingGeometry(band.inner,band.outer,96),new MeshBasicMaterial({transparent:true,depthTest:true,depthWrite:false,toneMapped:false}));
          ring.name='token-condition-ring';ring.rotation.x=-Math.PI/2;
          ring.position.y=.003;ring.renderOrder=-1;root.add(ring);return ring;
        });
        // A camera-facing amber sigil above the measured head, distinct from buff rings.
        const markCanvas=document.createElement('canvas');markCanvas.width=markCanvas.height=128;
        const markContext=markCanvas.getContext('2d')!;
        markContext.strokeStyle='#ffe7a1';markContext.lineWidth=5;markContext.shadowColor='#ffa62b';markContext.shadowBlur=12;
        markContext.beginPath();markContext.moveTo(64,14);markContext.lineTo(104,55);markContext.lineTo(64,98);markContext.lineTo(24,55);markContext.closePath();markContext.fillStyle='#211407';markContext.fill();markContext.stroke();
        markContext.beginPath();markContext.ellipse(64,55,23,12,0,0,Math.PI*2);markContext.stroke();
        markContext.fillStyle='#fff5d2';markContext.beginPath();markContext.arc(64,55,6,0,Math.PI*2);markContext.fill();
        markContext.beginPath();markContext.moveTo(53,106);markContext.lineTo(64,117);markContext.lineTo(75,106);markContext.stroke();
        const hunterMark=new Sprite(new SpriteMaterial({map:new CanvasTexture(markCanvas),transparent:true,depthTest:true,depthWrite:false,toneMapped:false}));
        const headY=new Box3().setFromObject(model).max.y-definition.baseCenter[1];
        hunterMark.name='hunters-mark-sigil';hunterMark.scale.setScalar(definition.baseDiameter*.6);
        hunterMark.layers.set(MINIATURE_NAME_LAYER);hunterMark.renderOrder=10;
        hunterMark.position.set(0,headY+definition.baseDiameter*.42,0);hunterMark.visible=false;root.add(hunterMark);
        const badgeCanvas=document.createElement('canvas');badgeCanvas.width=badgeCanvas.height=128;
        const badgeTexture=new CanvasTexture(badgeCanvas);
        const badgeMesh=new Mesh(new PlaneGeometry(.44,.44),new MeshBasicMaterial({map:badgeTexture,transparent:true,depthTest:true,depthWrite:false,toneMapped:false}));
        badgeMesh.rotation.x=-Math.PI/2;badgeMesh.position.set(-.62,.004,-.18);badgeMesh.renderOrder=-1;
        badgeMesh.name='token-combat-role-ground';
        const combatBadge=new Group();combatBadge.add(badgeMesh);root.add(combatBadge);
        const hpArcCanvas=document.createElement('canvas');hpArcCanvas.width=hpArcCanvas.height=256;
        const hpArcTexture=new CanvasTexture(hpArcCanvas);
        hpArcTexture.colorSpace=SRGBColorSpace;
        hpArcTexture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
        const hpArcMesh=new Mesh(
          new PlaneGeometry(ON_BASE_HP_PLANE_SIZE,ON_BASE_HP_PLANE_SIZE),
          new MeshBasicMaterial({
            map:hpArcTexture,transparent:true,depthTest:true,depthWrite:false,toneMapped:false,
            polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,
          }),
        );
        hpArcMesh.rotation.x=-Math.PI/2;
        hpArcMesh.position.y=measured.baseRimY+0.008;
        hpArcMesh.renderOrder=3;
        hpArcMesh.name='token-base-hp-arc';
        const hpArcGroup=new Group();hpArcGroup.visible=false;hpArcGroup.add(hpArcMesh);root.add(hpArcGroup);
        const cloned = new Map<Material, Material>();
        model.traverse((node) => {
          if (!(node instanceof Mesh)) return;
          const copy = (material: Material) => {
            if (!cloned.has(material)) {
              const copy = material.clone();
              copy.userData.batchSource=material.uuid;
              // Generated color-only atlases omit metallicFactor; glTF defaults
              // that omission to 1 (solid metal), even for skin and cloth. Give
              // those atlases a diffuse response to local light. Preserve every
              // explicitly authored metal factor and metallic/roughness map.
              const sourceIndex=gltf.parser?.associations.get(material)?.materials;
              const pbr=sourceIndex===undefined?undefined:gltf.parser.json.materials?.[sourceIndex]?.pbrMetallicRoughness;
              if(copy instanceof MeshStandardMaterial && pbr && pbr.metallicFactor===undefined && !pbr.metallicRoughnessTexture)copy.metalness=0;
              torchLighting.attach(copy);
              cloned.set(material, copy);
            }
            return cloned.get(material)!;
          };
          node.material = Array.isArray(node.material) ? node.material.map(copy) : copy(node.material);
        });
        let opaqueMeshCount=0;
        let hasSkinnedOrMorph=false;
        model.traverse(node=>{
          if(!(node instanceof Mesh))return;
          if(node instanceof SkinnedMesh||(node.morphTargetInfluences?.length??0)>0)hasSkinnedOrMorph=true;
          if(node.name!=='disposition-outline'&&(Array.isArray(node.material)?node.material:[node.material]).every(m=>!m.transparent))opaqueMeshCount++;
        });
        const batchExcluded=['druk','varis','vanec',DEATH_SKULL.id,SPIRITUAL_WEAPON.id].includes(definition.id);
        const mixer = hasVisibleAnimation ? new AnimationMixer(model) : null;
        if(mixer)gltf.animations.forEach((clip) => mixer.clipAction(clip).play());
        const useDepthProxy=batchExcluded&&!mixer&&!hasSkinnedOrMorph&&opaqueMeshCount>4;
        model.traverse(node=>{
          if(node instanceof Mesh){
            node.userData.outlineWeapon=isMiniatureWeaponPart(node.name);
            if(!useDepthProxy&&(Array.isArray(node.material)?node.material:[node.material]).every(m=>!m.transparent))node.layers.enable(1);
          }
        });
        const lightning = definition.id === 'vanec' ? createVanecLightning(model) : null;
        let depthProxyKey:string|undefined,depthBodyProxy:Mesh|undefined,depthWeaponProxy:Mesh|undefined;
        let mergedGeometries:BufferGeometry[]|undefined;
        if(useDepthProxy){
          centered.position.set(...definition.baseCenter.map((value)=>-value) as [number,number,number]);
          centered.updateMatrix();
          depthProxyKey=JSON.stringify([definition.url,definition.baseCenter]);
          let proxyEntry=depthProxyGeometries.get(depthProxyKey);
          if(!proxyEntry){proxyEntry={geometries:createMiniatureDepthProxyGeometries(centered),users:0};depthProxyGeometries.set(depthProxyKey,proxyEntry);}
          proxyEntry.users++;
          if(proxyEntry.geometries.body){
            depthBodyProxy=new Mesh(proxyEntry.geometries.body,depthProxyMaterial);
            depthBodyProxy.name='miniature-depth-body-proxy';
            depthBodyProxy.layers.set(1);depthBodyProxy.castShadow=false;depthBodyProxy.receiveShadow=false;
            depthBodyProxy.raycast=()=>{};depthBodyProxy.matrixAutoUpdate=false;depthBodyProxy.updateMatrix();
            root.add(depthBodyProxy);
          }
          if(proxyEntry.geometries.weapon){
            depthWeaponProxy=new Mesh(proxyEntry.geometries.weapon,depthProxyMaterial);
            depthWeaponProxy.name='miniature-depth-weapon-proxy';
            depthWeaponProxy.layers.set(1);depthWeaponProxy.castShadow=false;depthWeaponProxy.receiveShadow=false;
            depthWeaponProxy.raycast=()=>{};depthWeaponProxy.matrixAutoUpdate=false;depthWeaponProxy.updateMatrix();
            root.add(depthWeaponProxy);
          }
          if(!definition.fxUrl){
            ({mergedGeometries}=mergeStaticHeroMeshes(model));
            model.updateMatrixWorld(true);
          }
        }
        const materials:Material[]=[];
        const seenMaterials=new Set<Material>();
        const collectLiveMaterials=(obj:Object3D)=>{
          if(obj.userData.dynamicFx)return;
          if(obj instanceof Mesh){
            for(const m of Array.isArray(obj.material)?obj.material:[obj.material]){
              if(!seenMaterials.has(m)){seenMaterials.add(m);materials.push(m);}
            }
          }
          for(const child of obj.children)collectLiveMaterials(child);
        };
        collectLiveMaterials(model);
        const outlineBounds=centeredMiniatureOutlineBounds(model,definition.baseCenter);
        const instance: Instance = {
          modelId:definition.id,
          mirrors:createMirrorImages(centered,root,renderer,()=>scene.environment,definition.baseDiameter),
          baseDiameter:definition.baseDiameter,outlineBounds,pickHull:measured.pickHull,lanternAnchor,torchLighting,
          depthProxyKey,depthBodyProxy,depthWeaponProxy,mergedGeometries,
          root, updateTransform, turnRingGroup, turnRing, turnRingTexture, turnSpotlight, turnSpotlightTexture, turnBeam, turnBeamTexture, targetRing, targetInnerRing, targetOuterRing, targetOuterMaterial, conditionRings, hunterMark, combatBadge, badgeMesh, badgeTexture, hpArcGroup, hpArcMesh, hpArcTexture, url: definition.url, materials,
          originalColors: materials.map(m => m instanceof MeshStandardMaterial ? m.color.clone() : null),
          originalOpacity: materials.map((material) => material.opacity),
          originalTransparent: materials.map((material) => material.transparent), mixer, fx: null,
          // Emissive/material flicker does not change the ground silhouette.
          shadowAnimated: hasVisibleAnimation && gltf.animations.some(clip => clip.tracks.some(track =>
            !isTrackHiddenByProceduralFx(track.name) && isTrackOnVisibleNode(track.name) &&
            /\.(position|quaternion|scale|morphTargetInfluences)(\[|$)/.test(track.name))),
          measureBody,
          mistBody:props.environmentPreview?measureBody():undefined,
          lightning,
        };
        place(current, instance);
        // The same coarse planning silhouette serves both detail tiers. Never
        // bake millions of dense triangle corners during a camera zoom.
        instance.movePreviewKey=JSON.stringify([miniatureForPreload(definition,props.graphics?.modelQuality??'high').url,definition.baseCenter]);
        let silhouette=movePreviewGeometries.get(instance.movePreviewKey);
        if(!silhouette){silhouette={geometry:createMiniatureMovePreviewGeometry(centered),users:0};movePreviewGeometries.set(instance.movePreviewKey,silhouette);}
        silhouette.users++;instance.movePreviewGeometry=silhouette.geometry;
        setHostData('previewGeometryAssets',String(movePreviewGeometries.size));
        // First-use shader linking was blocking the movement frame for hundreds
        // of milliseconds. Compile against the real lighting before drawing the
        // new body; KHR_parallel_shader_compile lets existing figures keep moving.
        try { await prepareMiniatureLighting(renderer,root,camera,scene,key); }
        catch(error) {console.warn('Miniature shader preparation failed',error);}updateLoadingTaskStage(taskId,taskCategory,0.78,0.94);
        try{if(instances.has(token.id))await warmMiniatureGpuBuffers(renderer,root,camera,scene,()=>disposed||failed||!wanted(),repaintAfterWarmup);}
        catch(error){console.warn('Miniature buffer preparation failed',error);}
        const latest=tokenById.get(token.id);
        if(disposed||failed||!latest||!wanted()||instances.get(token.id)?.url===definition.url) {if(loading.get(token.id)===definition.url)loading.delete(token.id);cancelLoadingTask(taskId);disposeInstance(instance);return;}
        loading.delete(token.id);completeLoadingTask(taskId);
        const oldPrepared=preparedInstances.get(token.id);
        if(oldPrepared)disposeInstance(oldPrepared);
        preparedInstances.set(token.id,instance);
        instancesVersion++;
        activatePrepared(latest);
        evictRetiredPlayerAssets();
        if(battlefield)renderer.shadowMap.needsUpdate=true;
        invalidate();
        scheduleLod();
        const fx = definition.fxUrl ? await manifests.get(definition.fxUrl) : null;
        if (!disposed && (instances.get(token.id) === instance||preparedInstances.get(token.id)===instance) && fx && Array.isArray(fx.keyframes) && fx.material_channels) {
          instance.fx = fx;
          applyFx(instance, 0);
          invalidate();
        }
      });
    }
    queuePreloads((next.preloadDefinitions??[]).map(d=>miniatureForPreload(d,next.graphics?.modelQuality??'high')));
    if (hasRendered && currentCameraKey() !== drawnCameraKey) { cancelBattlefieldFrame(frame); frame = 0; lastPaint = 0; if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; } draw(performance.now()); }
    evictRetiredPlayerAssets();
    invalidate();
    if(plan.pending)scheduleLod();
  };
  const contextRecovery = attachWebglContextRecovery(renderer.domElement, {
    onContextLost: () => {
      // Pause rendering without disposing the renderer so the browser can
      // restore the WebGL context instead of permanently killing 3D tokens.
      failed = true;
      setGpuFloorActive(false);
      cancelBattlefieldFrame(frame);
      frame = 0;
    },
    onContextRestored: () => {
      if (disposed) return;
      failed = false;
      try { buildRoomEnvironment(); } catch {}
      bodyMaskCache.reset();
      lastHighlightMaskKey = '';
      sharedFrameKey = '';
      battlefield?.lighting.resetContext();
      visionComposite?.resetContext();
      drawnCameraKey = '';
      if (battlefield) renderer.shadowMap.needsUpdate = true;
      sync(sourceProps, true);
      invalidate();
    },
  });
  const visibility = () => {
    if (!document.hidden && !disposed && !failed) {
      if (preloadQueue.size && !preloadRunning && !preloadTimer) {
        queuePreloads((props.preloadDefinitions ?? []).map((d) => miniatureForPreload(d, props.graphics?.modelQuality ?? 'high')));
      }
      scheduleLod();
    }
    invalidate();
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if(idleTimer)clearTimeout(idleTimer);
    batches.dispose();
    if(lodTimer)clearTimeout(lodTimer);
    if(preloadTimer)clearTimeout(preloadTimer);
    preloadQueue.clear();cancelLoadingTasksByPrefix('miniature:');cancelLoadingTasksByPrefix('lod:');cancelLoadingTasksByPrefix('preload:');
    abort.abort();
    cancelBattlefieldFrame(frame);
    contextRecovery.dispose();
    document.removeEventListener('visibilitychange', visibility);
    reducedMotion.removeEventListener('change', invalidate);
    unsubscribeStore();
    [...instances.keys()].forEach(removeInstance);
    preparedInstances.forEach(disposeInstance);preparedInstances.clear();wantedModels.clear();
    assets.forEach((promise) => { void promise.then((asset) => { if (asset) disposeAsset(asset, sharedTextures); }); });
    assets.clear(); manifests.clear(); loading.clear(); moves.clear();
    sharedTextures.dispose();
    shaderWarmup.dispose();
    raisedStudy?.dispose();
    archArtStudy?.dispose();
    archArtLayer.dispose();
    spellImpacts.dispose();spellColor.dispose();spellFogTexture?.dispose();
    footprints.dispose();
    clearPreview();previewMaterial.dispose();depthProxyMaterial.dispose();
    names.dispose();props.onRenderedNames?.(new Set());
    setGpuFloorActive(false);
    if(host.parentElement){delete host.parentElement.dataset.gpuFloorActive;delete host.parentElement.dataset.gpuVisionFull;}
    gpuMapFloor.dispose();
    sharedCanvas.remove();sharedDepth.dispose();sharedTarget.dispose();sharedQuadGeometry.dispose();sharedCompositeMaterial.dispose();visionLift?.dispose();visionComposite?.dispose();
    battlefield?.dispose();battlefield=null;
    localShadows.dispose();
    timing?.dispose();
    visionTiming?.dispose();
    silhouette.dispose();outlineMask.dispose();highlightMask.dispose(); maskMaterial.dispose();
    environment?.dispose();
    scene.environment = null;
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
    renderer.domElement.remove();
  };
  document.addEventListener('visibilitychange', visibility);
  reducedMotion.addEventListener('change', invalidate);
  let prevTargetStoreKey = '';
  const unsubscribeStore = useStore.subscribe((st) => {
    const active = st.floatingMenuTarget ?? st.combatPanelTarget;
    const key = `${st.showTargetLine ? 1 : 0}:${st.rayCast ? 1 : 0}:${st.areaCast ? 1 : 0}:${active?.attackerTokenId ?? ''}:${active?.targetTokenId ?? ''}`;
    if (key !== prevTargetStoreKey) {
      prevTargetStoreKey = key;
      invalidate();
    }
  });
  // Throttle rather than debounce: a continuous wheel/pinch gesture must not
  // postpone preparation until the user has already finished zooming. Full
  // scene sync is only needed when the display/preparation decision changes.
  const scheduleLod=()=>{if(lodTimer||document.hidden)return;lodTimer=setTimeout(()=>{
    lodTimer=undefined;if(disposed||failed||document.hidden)return;
    const plan=planLod(sourceProps);
    setHostData('lodOnScreenIds',JSON.stringify(plan.onScreenIds));
    if(plan.key!==lodDecisionKey)sync(sourceProps,true);
    if(plan.pending)scheduleLod();
  },80);};
  sync(initial);
  return {
    sync,
    headPosition(id){
      const instance=instances.get(id);
      if(disposed||!instance?.root.visible)return undefined;
      // The existing mark anchor is measured above the model, including its base scale.
      const point=instance.root.localToWorld(instance.hunterMark.position.clone()).project(camera);
      return {x:(point.x+1)*props.width/2,y:(1-point.y)*props.height/2};
    },
    screenBounds(id){
      const instance=instances.get(id);
      if(disposed||!instance?.root.visible)return undefined;
      const b=instance.outlineBounds;
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      for(const x of [b.min.x,b.max.x])for(const y of [b.min.y,b.max.y])for(const z of [b.min.z,b.max.z]){
        const p=new Vector3(x,y,z).applyMatrix4(instance.root.matrixWorld).project(camera);
        const sx=(p.x+1)*props.width/2,sy=(1-p.y)*props.height/2;
        if(!Number.isFinite(sx)||!Number.isFinite(sy))continue;
        minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,sy);maxY=Math.max(maxY,sy);
      }
      if(!Number.isFinite(minX)||!Number.isFinite(minY))return undefined;
      return {left:minX,top:minY,right:maxX,bottom:maxY};
    },
    pickTokensAt(clientX, clientY) {
      if (disposed || failed) return [];
      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return [];
      pickNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      camera.updateMatrixWorld();
      pickRaycaster.setFromCamera(pickNdc, camera);
      const tokenHits: Array<{ id: string; distance: number }> = [];
      for (const [id, instance] of instances) {
        if (!instance.root.visible) continue;
        const token = tokenById.get(id);
        if (!token || token.sharedSightOnly || token.partiallyRevealed) continue;
        pickBox.copy(instance.outlineBounds).applyMatrix4(instance.root.matrixWorld);
        if (!pickRaycaster.ray.intersectsBox(pickBox)) continue;
        pickInvMatrix.copy(instance.root.matrixWorld).invert();
        pickLocalRay.copy(pickRaycaster.ray).applyMatrix4(pickInvMatrix);
        if (!intersectPickHullLocal(pickLocalRay, instance.pickHull, pickHitPoint)) continue;
        pickHitPoint.applyMatrix4(instance.root.matrixWorld);
        tokenHits.push({ id, distance: pickHitPoint.distanceTo(pickRaycaster.ray.origin) });
      }
      tokenHits.sort((a, b) => a.distance - b.distance);
      return tokenHits.map((h) => h.id);
    },
    setGridHot(hot){if(!disposed)gpuMapFloor.setGridHot(hot);},
    setFootprints(marks){if(disposed)return;footprints.sync(marks);setHostData('footprintCount',String(marks.length));invalidate();},
    spellCast(tokenIds) {
      if (disposed || document.hidden) return;
      for (const id of tokenIds) instances.get(id)?.lightning?.cast(performance.now() / 1000);
      invalidate();
    },
    setProjection(tilt, rotation, nextView) {
      if(disposed || failed)return;
      props={...props,tiltDegrees:tilt,rotationDegrees:rotation};view=nextView;
      // The shared frame applies all camera/vision transforms before its one
      // scene paint, including an effects render queued before this gesture.
      updateCamera();invalidate();
      setHostData('tiltDegrees',String(tilt));scheduleLod();
    },
    setView(next, immediate = false) { if (disposed||failed) return; view = next; scheduleLod();updateCamera(); if (immediate && hasRendered && currentCameraKey() !== drawnCameraKey) { cancelBattlefieldFrame(frame); frame = 0; lastPaint = 0; if (idleTimer) { clearTimeout(idleTimer); idleTimer = undefined; } draw(performance.now()); } else invalidate(); },
    previewMove(id, point) {
      if(disposed)return;
      if(!point){if(preview?.id===id)clearPreview();invalidate();return;}
      const instance=instances.get(id);
      if(!instance?.movePreviewGeometry)return;
      if(preview?.id!==id){
        clearPreview();
        const root=new Group();
        root.add(new Mesh(instance.movePreviewGeometry,previewMaterial));
        preview={id,root};scene.add(root);setHostData('previewTokenId',id);
        setHostData('previewDrawCalls','1');
      }
      preview!.root.scale.copy(instance.root.scale);
      preview!.root.position.set(point.x,0,point.y);
      preview!.root.rotation.y=point.facing;
      preview!.root.visible=props.isVisibleAt?.(id,point.x,point.y)??true;
      tokensDirty=true;
      invalidate();
    },
    moveToken(id, x, y, finished, facing) {
      if (disposed) return;
      const token = tokenById.get(id)??props.environmentPreview?.carriedLanterns?.find(t=>t.id===id);
      if (!token) return;
      tokensDirty=true;
      if(finished)scheduleLod();
      if(finished && x===token.x && y===token.y && (facing===undefined || facing===token.facing)){
        moves.delete(id);invalidate();return;
      }
      moves.set(id, { x, y, facing: facing ?? facingAfterMove(token.x, token.y, x, y, token.facing),
        fromX: token.x, fromY: token.y, until: finished ? performance.now() + 1500 : Infinity });
      invalidate();
    },
    invalidate,
    dispose,
  };
}

export const MiniatureLayer = forwardRef<MiniatureLayerHandle, Props>(function MiniatureLayer(incoming, ref) {
  const {budget}=useEnvironmentQuality();
  const props={...incoming,graphics:incoming.graphics??budget};
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [state, setState] = useState({ ids: [] as string[], status: 'loading' });
  const needsScene = props.tokens.length > 0 || !!props.preloadDefinitions?.length || !!props.environmentPreview || !!props.spellImpacts?.length;
  const socket = useStore(state => state.socket);
  useEffect(() => {
    const cast = ({ tokenIds }: { tokenIds: string[] }) => engine.current?.spellCast(tokenIds);
    socket?.on('fx:spellCast', cast);
    return () => { socket?.off('fx:spellCast', cast); };
  }, [socket]);
  useImperativeHandle(ref, () => ({
    headPosition: (id) => engine.current?.headPosition(id),
    screenBounds: (id) => engine.current?.screenBounds(id),
    pickTokensAt: (clientX, clientY) => engine.current?.pickTokensAt(clientX, clientY) ?? [],
    setGridHot: (hot) => engine.current?.setGridHot(hot),
    setFootprints: (marks) => engine.current?.setFootprints(marks),
    spellCast: (tokenIds) => engine.current?.spellCast(tokenIds),
    setView: (view, immediate) => engine.current?.setView(view, immediate),
    setProjection: (tilt,rotation,view) => engine.current?.setProjection(tilt,rotation,view),
    moveToken: (id, x, y, finished, facing) => engine.current?.moveToken(id, x, y, finished, facing),
    previewMove: (id,point) => engine.current?.previewMove(id,point),
    invalidate: () => engine.current?.invalidate(),
  }), []);
  useEffect(() => {
    if (!needsScene) {
      setState({ ids: [], status: 'idle' });
      latest.current.onReady(new Set());
      return;
    }
    try {
      engine.current = createEngine(host.current!, latest.current, (ids, status) => setState({ ids, status }));
    } catch {
      host.current?.replaceChildren();
      setState({ ids: [], status: 'unavailable' });
      latest.current.onUnavailable?.();
      latest.current.onReady(new Set());
    }
    return () => { engine.current?.dispose(); engine.current = null; };
  }, [needsScene]);
  useLayoutEffect(() => { engine.current?.sync(props); }, [props]);
  return <div ref={host} className="miniature-layer" aria-hidden="true"
    data-testid="miniature-layer" data-miniature-count={state.ids.length}
    data-invisible-miniature-count={state.ids.filter(id=>props.tokens.find(t=>t.id===id)?.invisible).length}
    data-personal-miniature-count={state.ids.filter(id=>{const t=props.tokens.find(t=>t.id===id);return !t?.sharedSightOnly&&!t?.partiallyRevealed;}).length}
    data-miniature-ids={state.ids.join(',')} data-miniature-status={state.status}
    data-tilt-degrees={props.tiltDegrees} />;
});
