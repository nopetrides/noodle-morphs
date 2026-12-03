import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  Download,
  ExternalLink,
  FileJson,
  FlaskConical,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  ThumbsUp,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  applyAlbinoDcu,
  applyAxanthicDcu,
  applyCustomDcuFilter,
  applyPastelDcu,
} from '../game/chromatophore';
import { createWildTypeGenotype, evaluatePhenotype, motifForSkinField } from '../game/genetics';
import {
  exportModPackJson,
  getInstalledModPacks,
  installModPack,
  type ModFieldLayerSpec,
  type ModGenePack,
  type ModGrayscaleTexture,
  type ModLocusSpec,
  type ModPackSource,
  type ModPaletteSpec,
  reconcileWorkshopModPacks,
  SAMPLE_CELESTIAL_PACK,
  uninstallModPack,
  updateLocalPackWorkshopId,
} from '../game/modPacks';
import {
  createDefaultSkinFieldParams,
  registerGrayscaleMapField,
  SKIN_GENERATOR_VERSION,
  unregisterGrayscaleMapField,
} from '../game/skinField';
import { renderProceduralSnake } from '../game/snakeRenderer';
import { createSpine } from '../game/spine';
import type {
  DorsalBiasRegion,
  FieldOperation,
  Genotype,
  InheritanceMode,
  PatternMotif,
  SkinDebugStage,
  SkinFieldParams,
  SkinFieldPrimitiveId,
  SnakePhenotype,
} from '../game/types';
import { renderWorkshopPackPreviewPng } from '../game/workshopPreview';
import {
  browseSteamWorkshop,
  getPlatformCapabilities,
  openSteamWorkshopOverlay,
  publishPackToSteamWorkshop,
  subscribeSteamWorkshopItem,
  syncSteamWorkshopSubscribed,
  unsubscribeSteamWorkshopItem,
  type WorkshopCatalogItem,
  type WorkshopPublishResult,
  type WorkshopSortMode,
  type WorkshopVisibility,
} from '../platform/bridge';
import { EditableSlider } from './EditableSlider';
import { MiniSnakeCanvas } from './MiniSnakeCanvas';
import { MorphSimulatorPanel } from './MorphSimulatorPanel';

interface ModPacksModalProps {
  onClose: () => void;
  onPacksChanged?: () => void;
}

type ModModalTab = 'installed' | 'workshop' | 'import' | 'studio';

const WORKSHOP_TAG_PRESETS = ['Gene Pack', 'Custom Morphs', 'Synthesis', 'Elemental', 'Realistic'] as const;

interface StudioGeneDraft {
  id: string;
  name: string;
  superName: string;
  mode: InheritanceMode;
  baseHex: string;
  patternHex: string;
  superBaseHex: string;
  superPatternHex: string;
  accentHex: string;
  baseAccentHex: string;
  speckleColor: string;
  dcuFilter?: ModPaletteSpec['dcuFilter'];
  opacity: number;
  field: SkinFieldPrimitiveId;
  op: FieldOperation;
  strength: number;
  freq: number;
  textureKey: string | null;
  customTexture: ModGrayscaleTexture | null;
  textureLabel: string | null;
  headMotif: PatternMotif | 'auto';
  headTextureKey: string | null;
  headTexture: ModGrayscaleTexture | null;
  headTextureLabel: string | null;
  extraLayers: ModFieldLayerSpec[];
  paramOverrides: Partial<SkinFieldParams>;
}

const STUDIO_DEBUG_STAGES: Array<{ id: SkinDebugStage; label: string }> = [
  { id: 'final', label: 'Final' },
  { id: 'raw_field', label: 'Raw Field' },
  { id: 'pigment_mask', label: 'Pigment' },
  { id: 'scale_map', label: 'Scales' },
];

type NumericSkinFieldKey = Exclude<keyof SkinFieldParams, 'dorsalBiasRegion'>;

type StudioSliderDef = {
  key: NumericSkinFieldKey;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultVal: number;
};

const STUDIO_MATH_GROUPS: Array<{ title: string; sliders: StudioSliderDef[] }> = [
  {
    title: 'Shape & Field',
    sliders: [
      { key: 'coverage', label: 'Coverage', min: 0.14, max: 0.86, step: 0.02, defaultVal: 0.44 },
      { key: 'frequencyU', label: 'Horizontal Freq (U)', min: 0.35, max: 2.5, step: 0.05, defaultVal: 1.0 },
      { key: 'frequencyV', label: 'Vertical Freq (V)', min: 0.35, max: 2.5, step: 0.05, defaultVal: 1.0 },
      { key: 'aspectRatio', label: 'Aspect Ratio', min: 0.55, max: 1.9, step: 0.05, defaultVal: 1.0 },
      { key: 'warpStrength', label: 'Warp Strength', min: 0, max: 0.95, step: 0.03, defaultVal: 0.24 },
      { key: 'edgeSoftness', label: 'Edge Softness', min: 0.02, max: 0.2, step: 0.005, defaultVal: 0.065 },
      { key: 'symmetry', label: 'Symmetry', min: 0, max: 1, step: 0.02, defaultVal: 0.18 },
      { key: 'seedMobility', label: 'Seed Mobility', min: 0, max: 1, step: 0.02, defaultVal: 0.18 },
      { key: 'cellConnectivity', label: 'Cell Connectivity', min: 0, max: 1, step: 0.02, defaultVal: 0.16 },
    ],
  },
  {
    title: 'Dorsal & Structure (Freely Mixable)',
    sliders: [
      { key: 'dorsalStripe', label: 'Dorsal Stripe (Solid)', min: 0, max: 1, step: 0.02, defaultVal: 0 },
      { key: 'flankClear', label: 'Flank Clear', min: 0, max: 1, step: 0.02, defaultVal: 0 },
      { key: 'dorsalRails', label: 'Dorsal Rails (Twin Pinstripes)', min: 0, max: 1, step: 0.02, defaultVal: 0 },
      { key: 'dorsalBeading', label: 'Dorsal Beading (Split Center)', min: 0, max: 1, step: 0.02, defaultVal: 0 },
    ],
  },
  {
    title: 'Selective Peak Inversion (Emergent Eyes)',
    sliders: [
      { key: 'peakInvertThreshold', label: 'Inversion Threshold', min: 0.2, max: 1.0, step: 0.01, defaultVal: 0.86 },
      { key: 'peakInvertFeather', label: 'Feathering', min: 0.005, max: 0.35, step: 0.005, defaultVal: 0.09 },
      { key: 'peakInvertStrength', label: 'Inversion Strength', min: 0, max: 1, step: 0.02, defaultVal: 0 },
      { key: 'peakInvertValley', label: 'Valley Value', min: 0, max: 0.8, step: 0.02, defaultVal: 0 },
      { key: 'peakInvertFalloff', label: 'Falloff Strength', min: 0.2, max: 4.0, step: 0.05, defaultVal: 2.25 },
    ],
  },
  {
    title: 'Interior Bleeding & Blushing',
    sliders: [
      { key: 'blush', label: 'Blush', min: 0, max: 1, step: 0.04, defaultVal: 0.2 },
      { key: 'flankFlame', label: 'Flank Flame', min: 0, max: 1, step: 0.04, defaultVal: 0.16 },
      { key: 'darkInteriorBleed', label: 'Dark Bleed', min: 0, max: 1, step: 0.04, defaultVal: 0 },
      { key: 'darkBleedFocus', label: 'Dark Bleed Focus', min: -1, max: 1, step: 0.05, defaultVal: 0 },
      { key: 'lightInteriorBleed', label: 'Light Bleed', min: 0, max: 1, step: 0.04, defaultVal: 0 },
      { key: 'lightBleedFocus', label: 'Light Bleed Focus', min: -1, max: 1, step: 0.05, defaultVal: 0 },
    ],
  },
  {
    title: 'Surface & Accents',
    sliders: [
      { key: 'speckleAmount', label: 'Speckling', min: 0, max: 1, step: 0.04, defaultVal: 0 },
      { key: 'speckleSizeMin', label: 'Speckle Size Min', min: 0.04, max: 0.75, step: 0.02, defaultVal: 0.16 },
      { key: 'speckleSizeMax', label: 'Speckle Size Max', min: 0.04, max: 0.85, step: 0.02, defaultVal: 0.38 },
      { key: 'scaleRelief', label: 'Scale Relief', min: 0, max: 1, step: 0.04, defaultVal: 0.42 },
    ],
  },
];

const CROSS_TEST_PARTNERS: Array<{ label: string; genes: Partial<Genotype> }> = [
  { label: 'Mojave', genes: { mojave: [1, 0] } },
  { label: 'Pastel', genes: { pastel: [1, 0] } },
  { label: 'Axanthic', genes: { axanthic: [1, 1] } },
  { label: 'Albino', genes: { albino: [1, 1] } },
  { label: 'Milk Band', genes: { milksnake: [1, 0] } },
  { label: 'Clown', genes: { clown: [1, 1] } },
  { label: 'Piebald', genes: { piebald: [1, 1] } },
  { label: 'Lava', genes: { magma: [1, 0] } },
];

function mixHexSimple(hexA: string, hexB: string, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const parse = (h: string): [number, number, number] => {
    const c = h.replace('#', '');
    const n = parseInt(c.length === 3 ? c[0] + c[0] + c[1] + c[1] + c[2] + c[2] : c, 16);
    if (Number.isNaN(n)) return [140, 110, 80];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const [ar, ag, ab] = parse(hexA);
  const [br, bg, bb] = parse(hexB);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${ch(ar + (br - ar) * k)}${ch(ag + (bg - ag) * k)}${ch(ab + (bb - ab) * k)}`.toUpperCase();
}

const STUDIO_PREVIEW_MAP_ID = 'studio_live_preview_mask';
const STUDIO_HEAD_MAP_ID = 'studio_live_head_mask';

const STUDIO_HEAD_MOTIFS: Array<{ id: PatternMotif | 'auto'; label: string }> = [
  { id: 'auto', label: 'Auto (match body field)' },
  { id: 'mosaic', label: 'Speckled / Mosaic' },
  { id: 'alien_heads', label: 'Classic Ball Python' },
  { id: 'facets', label: 'Faceted Gem' },
  { id: 'veins', label: 'Mineral Veins' },
  { id: 'strata', label: 'Banded Strata' },
  { id: 'bismuth', label: 'Bismuth Hopper' },
  { id: 'magma_cracks', label: 'Magma Fissures' },
  { id: 'ripples', label: 'Water Ripples' },
  { id: 'cobblestone', label: 'Cobblestone Plates' },
  { id: 'milk_bands', label: 'Milk Band Cap' },
  { id: 'inkblot', label: 'Melanistic Crown' },
  { id: 'webbing', label: 'Spider Webbing' },
];

/**
 * Stable, zoomed-in vertical close-up of the sculpted Ball Python skull & upper neck
 * with the snout pointing straight down (90 deg), framed tightly on the head.
 */
function HeadZoomPipCanvas({
  phenotype,
  width = 116,
  height = 94,
}: {
  phenotype: SnakePhenotype;
  width?: number;
  height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const bg = ctx.createRadialGradient(width * 0.5, height * 0.48, 8, width * 0.5, height * 0.5, width * 0.78);
    bg.addColorStop(0, '#383028');
    bg.addColorStop(1, '#221C17');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(227, 206, 168, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

    // Straight vertical upper neck + sculpted head pointing down (Math.PI / 2), tightly framed on the full head
    const spine = createSpine(width * 0.5, height * 0.28, Math.PI / 2, 26, 20, 35, 1.0);
    for (let i = 0; i < spine.points.length; i++) {
      spine.points[i].x = width * 0.5;
      spine.points[i].y = height * 0.4 - i * spine.segmentLength;
      spine.points[i].angle = Math.PI / 2;
    }
    renderProceduralSnake(ctx, spine, phenotype, {
      showShadow: true,
      skinScale: 1,
      forceHighResSkin: true,
    });
    ctx.restore();
  }, [phenotype, width, height]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: `${width}px`, height: `${height}px` }}
      className="block rounded-lg"
      aria-label={`${phenotype.morphName} head close-up`}
    />
  );
}

const STUDIO_PRIMITIVES: Array<{ id: SkinFieldPrimitiveId; label: string }> = [
  { id: 'speckled_granite', label: 'Starlight / Speckled' },
  { id: 'crystal_facets', label: 'Crystal Facets' },
  { id: 'banded_agate', label: 'Banded Agate' },
  { id: 'stepped_bismuth', label: 'Stepped Bismuth' },
  { id: 'water_caustics', label: 'Water Caustics' },
  { id: 'magma_fissures', label: 'Magma Fissures' },
  { id: 'mineral_veins', label: 'Mineral Veins' },
  { id: 'angled_waves', label: 'Angled Ribbons' },
  { id: 'radial_rings', label: 'Radial Rings' },
  { id: 'radial_teardrops', label: 'Teardrops' },
  { id: 'cellular_pavers', label: 'Cellular Pavers' },
  { id: 'wind_wisps', label: 'Wind Wisps' },
  { id: 'shattered_mosaic', label: 'Shattered Mosaic' },
  { id: 'custom_map', label: 'Custom PNG Mask' },
];

const STUDIO_OPS: FieldOperation[] = [
  'blend',
  'smoothUnion',
  'union',
  'modulate',
  'subtract',
  'warp',
];

function slugify(input: string, fallback: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function downloadJsonFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createDefaultGeneDraft(index = 1): StudioGeneDraft {
  return {
    id: index === 1 ? 'prism' : `custom_gene_${index}`,
    name: index === 1 ? 'Prism' : `Gene ${index}`,
    superName: index === 1 ? 'Hyper Prism' : `Super Gene ${index}`,
    mode: 'codominant',
    baseHex: index === 1 ? '#213654' : '#3E224A',
    patternHex: index === 1 ? '#6CF0E4' : '#F4C97A',
    superBaseHex: index === 1 ? '#121B3A' : '#241033',
    superPatternHex: index === 1 ? '#FF84E8' : '#7AF5E8',
    accentHex: '#C93C2B',
    baseAccentHex: '#F7E7B8',
    speckleColor: 'primary',
    dcuFilter: undefined,
    opacity: 1,
    field: 'crystal_facets',
    op: 'blend',
    strength: 0.88,
    freq: 1.25,
    textureKey: null,
    customTexture: null,
    textureLabel: null,
    headMotif: 'auto',
    headTextureKey: null,
    headTexture: null,
    headTextureLabel: null,
    extraLayers: [],
    paramOverrides: { coverage: 0.44 },
  };
}

function locusSpecToStudioDraft(
  loc: ModLocusSpec,
  packTextures?: Record<string, ModGrayscaleTexture>
): StudioGeneDraft {
  const texKey = loc.field1x.textureKey ?? null;
  const tex = texKey && packTextures ? packTextures[texKey] ?? null : null;
  const headTexKey = loc.headTextureKey ?? null;
  const headTex = headTexKey && packTextures ? packTextures[headTexKey] ?? null : null;
  return {
    id: loc.id,
    name: loc.name,
    superName: loc.superName ?? `Super ${loc.name}`,
    mode: loc.mode,
    baseHex: loc.palette1x.base,
    patternHex: loc.palette1x.patternPrimary,
    superBaseHex: loc.palette2x?.base ?? loc.palette1x.base,
    superPatternHex: loc.palette2x?.patternPrimary ?? loc.palette1x.patternPrimary,
    accentHex: loc.palette1x.accentColor ?? '#C93C2B',
    baseAccentHex: loc.palette1x.baseAccentColor ?? '#F7E7B8',
    speckleColor: loc.palette1x.speckleColor ?? 'primary',
    dcuFilter: loc.palette1x.dcuFilter ? { ...loc.palette1x.dcuFilter } : undefined,
    opacity: loc.palette1x.bodyOpacity ?? 1,
    field: loc.field1x.field,
    op: loc.field1x.operation,
    strength: loc.field1x.strength,
    freq: loc.field1x.frequency ?? 1.2,
    textureKey: texKey,
    customTexture: tex,
    textureLabel: texKey ? `${texKey} (${tex?.width ?? 64}×${tex?.height ?? 16})` : null,
    headMotif: loc.headMotif ?? 'auto',
    headTextureKey: headTexKey,
    headTexture: headTex,
    headTextureLabel: headTexKey ? `${headTexKey} (${headTex?.width ?? 24}×${headTex?.height ?? 16})` : null,
    extraLayers: loc.field1x.extraLayers ? loc.field1x.extraLayers.map((l) => ({ ...l })) : [],
    paramOverrides: loc.field1x.paramOverrides ? { ...loc.field1x.paramOverrides } : { coverage: 0.44 },
  };
}

function getEffectivePackSource(pack: ModGenePack): ModPackSource {
  if (pack.source === 'local' || pack.source === 'imported' || pack.source === 'workshop') {
    return pack.source;
  }
  return pack.workshopId ? 'workshop' : 'imported';
}

export function ModPacksModal({ onClose, onPacksChanged }: ModPacksModalProps) {
  const capabilities = getPlatformCapabilities();
  const [tab, setTab] = useState<ModModalTab>('installed');
  const [packs, setPacks] = useState<ModGenePack[]>(() => getInstalledModPacks());
  const [simulatingPack, setSimulatingPack] = useState<ModGenePack | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Steam Workshop Browse & Sync state
  const [workshopItems, setWorkshopItems] = useState<WorkshopCatalogItem[]>([]);
  const [workshopTotal, setWorkshopTotal] = useState<number>(0);
  const [workshopSort, setWorkshopSort] = useState<WorkshopSortMode>('popular');
  const [workshopSearch, setWorkshopSearch] = useState<string>('');
  const [workshopLoading, setWorkshopLoading] = useState<boolean>(false);
  const [workshopSyncing, setWorkshopSyncing] = useState<boolean>(false);
  const [workshopBusyId, setWorkshopBusyId] = useState<string | null>(null);
  const [workshopError, setWorkshopError] = useState<string | null>(null);

  // Steam Workshop Publish sub-view state
  const [publishingPack, setPublishingPack] = useState<ModGenePack | null>(null);
  const [pubTitle, setPubTitle] = useState<string>('');
  const [pubDescription, setPubDescription] = useState<string>('');
  const [pubChangeNote, setPubChangeNote] = useState<string>('');
  const [pubVisibility, setPubVisibility] = useState<WorkshopVisibility>('public');
  const [pubTags, setPubTags] = useState<string[]>(['Gene Pack', 'Custom Morphs']);
  const [pubPreviewUrl, setPubPreviewUrl] = useState<string | null>(null);
  const [pubBusy, setPubBusy] = useState<boolean>(false);
  const [pubResult, setPubResult] = useState<WorkshopPublishResult | null>(null);

  // Import tab state
  const [importText, setImportText] = useState<string>('');
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Gene Studio creator / editor state (supports creating new local packs OR editing existing local packs)
  const [editingPackId, setEditingPackId] = useState<string | null>(null);
  const [studioPackName, setStudioPackName] = useState<string>('My Workshop Pack');
  const [studioAuthor, setStudioAuthor] = useState<string>('Local Creator');
  const [studioVersion, setStudioVersion] = useState<string>('1.0.0');
  const [studioGenes, setStudioGenes] = useState<StudioGeneDraft[]>(() => [
    createDefaultGeneDraft(1),
  ]);
  const [activeGeneIdx, setActiveGeneIdx] = useState<number>(0);
  const [studioDirty, setStudioDirty] = useState<boolean>(false);
  const [headPipDosage, setHeadPipDosage] = useState<'1x' | '2x'>('1x');
  const [studioDebugStage, setStudioDebugStage] = useState<SkinDebugStage>('final');
  const [mathTuningOpen, setMathTuningOpen] = useState<boolean>(false);
  const [crossTestOpen, setCrossTestOpen] = useState<boolean>(false);
  const textureInputRef = useRef<HTMLInputElement | null>(null);
  const headTextureInputRef = useRef<HTMLInputElement | null>(null);

  const activeGene = studioGenes[activeGeneIdx] ?? studioGenes[0];

  // Register live PNG mask preview synchronously before MiniSnakeCanvas mounts so initial
  // render never hits an unregistered map (which would poison globalSkinCache at the initial strength!).
  const livePreviewMapId = useMemo<string | null>(() => {
    if (activeGene.field !== 'custom_map' || !activeGene.customTexture) return null;
    const { width, height, data } = activeGene.customTexture;
    let hash = 2166136261 ^ width ^ (height << 8);
    const step = Math.max(1, Math.floor(data.length / 64));
    for (let i = 0; i < data.length; i += step) {
      hash = Math.imul(hash ^ Math.round(data[i] * 255), 16777619);
    }
    const mapId = `${STUDIO_PREVIEW_MAP_ID}_${(hash >>> 0).toString(36)}`;
    registerGrayscaleMapField(mapId, width, height, new Float32Array(data));
    return mapId;
  }, [activeGene.field, activeGene.customTexture]);

  useEffect(() => {
    if (!livePreviewMapId) return undefined;
    return () => {
      unregisterGrayscaleMapField(livePreviewMapId);
    };
  }, [livePreviewMapId]);

  // Register live custom head PNG mask synchronously before HeadZoomPipCanvas / MiniSnakeCanvas mounts
  const liveHeadMapId = useMemo<string | null>(() => {
    if (!activeGene.headTexture) return null;
    const { width, height, data } = activeGene.headTexture;
    let hash = 2166136261 ^ width ^ (height << 8);
    const step = Math.max(1, Math.floor(data.length / 64));
    for (let i = 0; i < data.length; i += step) {
      hash = Math.imul(hash ^ Math.round(data[i] * 255), 16777619);
    }
    const mapId = `${STUDIO_HEAD_MAP_ID}_${(hash >>> 0).toString(36)}`;
    registerGrayscaleMapField(mapId, width, height, new Float32Array(data));
    return mapId;
  }, [activeGene.headTexture]);

  useEffect(() => {
    if (!liveHeadMapId) return undefined;
    return () => {
      unregisterGrayscaleMapField(liveHeadMapId);
    };
  }, [liveHeadMapId]);

  const updateActiveGene = (patch: Partial<StudioGeneDraft>) => {
    setStudioDirty(true);
    setStudioGenes((prev) =>
      prev.map((g, idx) => (idx === activeGeneIdx ? { ...g, ...patch } : g))
    );
  };

  const resetStudioForNewPack = () => {
    setEditingPackId(null);
    setStudioPackName('My Workshop Pack');
    setStudioAuthor('Local Creator');
    setStudioVersion('1.0.0');
    setStudioGenes([createDefaultGeneDraft(1)]);
    setActiveGeneIdx(0);
    setStudioDirty(false);
    setStatusMessage(null);
  };

  const handleEditLocalPack = (pack: ModGenePack) => {
    setEditingPackId(pack.packId);
    setStudioPackName(pack.name);
    setStudioAuthor(pack.author);
    setStudioVersion(pack.version);
    const drafts =
      pack.loci.length > 0
        ? pack.loci.map((loc) => locusSpecToStudioDraft(loc, pack.textures))
        : [createDefaultGeneDraft(1)];
    setStudioGenes(drafts);
    setActiveGeneIdx(0);
    setStudioDirty(false);
    setStatusMessage(null);
    setTab('studio');
  };

  const handleAddGeneToStudio = () => {
    const nextIdx = studioGenes.length + 1;
    setStudioDirty(true);
    setStudioGenes((prev) => [...prev, createDefaultGeneDraft(nextIdx)]);
    setActiveGeneIdx(studioGenes.length);
  };

  const handleRemoveActiveGene = () => {
    if (studioGenes.length <= 1) return;
    setStudioDirty(true);
    setStudioGenes((prev) => prev.filter((_, idx) => idx !== activeGeneIdx));
    setActiveGeneIdx((prev) => Math.max(0, prev - 1));
  };

  const refreshPacks = useCallback(() => {
    setPacks(getInstalledModPacks());
    onPacksChanged?.();
  }, [onPacksChanged]);

  const sampleInstalled = packs.some((p) => p.packId === SAMPLE_CELESTIAL_PACK.packId);

  const handleInstallSample = () => {
    const { workshopId: _unusedSampleId, ...localSample } = SAMPLE_CELESTIAL_PACK;
    const res = installModPack(
      { ...localSample, author: 'Noodle Morphs', source: 'local' },
      true,
      'local'
    );
    if (res.ok) {
      refreshPacks();
      setStatusMessage({
        kind: 'ok',
        text: `Installed "${res.pack.name}" (${res.pack.loci.length} genes, ${res.pack.synthesisRecipes?.length ?? 0} synthesis recipe) as a Local · Editable pack!`,
      });
    }
  };

  const handleImportJsonString = (rawText: string) => {
    setImportErrors([]);
    setStatusMessage(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (err) {
      setImportErrors([`Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`]);
      return;
    }
    // Preserve 'workshop' if the file declares a workshopId; otherwise mark as 'imported' (read-only)
    const hasWorkshopId =
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as Record<string, unknown>).workshopId === 'string' &&
      ((parsed as Record<string, unknown>).workshopId as string).trim().length > 0;
    const res = installModPack(parsed, true, hasWorkshopId ? 'workshop' : 'imported');
    if (!res.ok) {
      setImportErrors(res.errors);
      return;
    }
    refreshPacks();
    setImportText('');
    setTab('installed');
    setStatusMessage({
      kind: 'ok',
      text: `Imported "${res.pack.name}" (${res.pack.loci.length} loci) as ${hasWorkshopId ? 'Workshop' : 'Imported'} pack.`,
    });
  };

  const handleFileRead = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setImportText(text);
      handleImportJsonString(text);
    };
    reader.readAsText(file);
  };

  const handleUploadPngMask = (file: File) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const w = 64;
      const h = 16;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h).data;
      const data: number[] = new Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const r = imgData[i * 4];
        const g = imgData[i * 4 + 1];
        const b = imgData[i * 4 + 2];
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        data[i] = Number(lum.toFixed(3));
      }
      const texKey = slugify(`${activeGene.name}_mask`, `mask_${activeGeneIdx + 1}`);
      updateActiveGene({
        textureKey: texKey,
        customTexture: { width: w, height: h, data },
        textureLabel: file.name,
        field: 'custom_map',
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setStatusMessage({ kind: 'err', text: 'Could not decode image mask.' });
    };
    img.src = objectUrl;
  };

  const handleUploadHeadPngMask = (file: File) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const w = 24;
      const h = 16;
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const ctx = off.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h).data;
      const data: number[] = new Array(w * h);
      for (let i = 0; i < w * h; i++) {
        const r = imgData[i * 4];
        const g = imgData[i * 4 + 1];
        const b = imgData[i * 4 + 2];
        const a = imgData[i * 4 + 3] / 255;
        const lum = ((0.299 * r + 0.587 * g + 0.114 * b) / 255) * a;
        data[i] = Number(lum.toFixed(3));
      }
      const headTexKey = slugify(`${activeGene.name}_head`, `head_${activeGeneIdx + 1}`);
      updateActiveGene({
        headTextureKey: headTexKey,
        headTexture: { width: w, height: h, data },
        headTextureLabel: file.name,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setStatusMessage({ kind: 'err', text: 'Could not decode head mask image.' });
    };
    img.src = objectUrl;
  };

  const studioPackDraft = useMemo<ModGenePack>(() => {
    const packId = editingPackId ?? slugify(studioPackName, 'custom_pack');
    const textures: Record<string, ModGrayscaleTexture> = {};
    const usedIds = new Set<string>();

    const loci: ModLocusSpec[] = studioGenes.map((g, idx) => {
      let baseSlug = editingPackId ? g.id : slugify(g.name, `custom_gene_${idx + 1}`);
      if (!baseSlug || baseSlug.length < 2) baseSlug = `custom_gene_${idx + 1}`;
      let locusId = baseSlug;
      let suffix = 2;
      while (usedIds.has(locusId)) {
        locusId = `${baseSlug}_${suffix++}`;
      }
      usedIds.add(locusId);

      const useCustomTex = g.field === 'custom_map' && g.customTexture !== null;
      const effectiveField: SkinFieldPrimitiveId = useCustomTex
        ? 'custom_map'
        : g.field === 'custom_map'
          ? 'crystal_facets'
          : g.field;
      const texKey = useCustomTex
        ? slugify(g.textureKey ?? `${locusId}_mask`, `mask_${idx + 1}`)
        : undefined;
      if (useCustomTex && texKey && g.customTexture) {
        textures[texKey] = g.customTexture;
      }
      const headTexKey = g.headTexture
        ? slugify(g.headTextureKey ?? `${locusId}_head`, `head_${idx + 1}`)
        : undefined;
      if (headTexKey && g.headTexture) {
        textures[headTexKey] = g.headTexture;
      }

      const displayName = g.name.trim() || `Gene ${idx + 1}`;
      return {
        id: locusId,
        name: displayName,
        ...(g.mode === 'codominant' && g.superName.trim()
          ? { superName: g.superName.trim() }
          : {}),
        ...(g.headMotif !== 'auto' ? { headMotif: g.headMotif } : {}),
        ...(headTexKey ? { headTextureKey: headTexKey } : {}),
        mode: g.mode,
        shortCode: displayName.slice(0, 3).toUpperCase(),
        description: `Locally designed ${g.mode} morph.`,
        visualEffect: `${displayName} pattern (${effectiveField.replace('_', ' ')}).`,
        rarityWeight: g.mode === 'recessive' ? 2.8 : 2.2,
        tags: ['Color', 'Pattern', 'Custom'],
        palette1x: {
          base: g.baseHex,
          patternPrimary: g.patternHex,
          ...((g.paramOverrides.patternSplitThreshold ?? 0) > 0.005 || g.speckleColor === 'accent'
            ? { accentColor: g.accentHex }
            : {}),
          ...((g.paramOverrides.baseSplitThreshold ?? 0) > 0.005 || g.speckleColor === 'baseAccent'
            ? { baseAccentColor: g.baseAccentHex }
            : {}),
          ...(g.speckleColor && g.speckleColor !== 'primary' ? { speckleColor: g.speckleColor } : {}),
          ...(g.dcuFilter ? { dcuFilter: { ...g.dcuFilter } } : {}),
          bodyOpacity: g.opacity,
          pigmentWeight: 0.82,
        },
        ...(g.mode === 'codominant'
          ? {
            palette2x: {
              base: g.superBaseHex,
              patternPrimary: g.superPatternHex,
              ...((g.paramOverrides.patternSplitThreshold ?? 0) > 0.005 || g.speckleColor === 'accent'
                ? { accentColor: g.accentHex }
                : {}),
              ...((g.paramOverrides.baseSplitThreshold ?? 0) > 0.005 || g.speckleColor === 'baseAccent'
                ? { baseAccentColor: g.baseAccentHex }
                : {}),
              ...(g.speckleColor && g.speckleColor !== 'primary' ? { speckleColor: g.speckleColor } : {}),
              ...(g.dcuFilter ? { dcuFilter: { ...g.dcuFilter } } : {}),
              bodyOpacity: g.opacity,
              pigmentWeight: 0.92,
            },
          }
          : {}),
        field1x: {
          field: effectiveField,
          operation: g.op,
          strength: g.strength,
          frequency: g.freq,
          ...(texKey ? { textureKey: texKey } : {}),
          paramOverrides: { coverage: 0.44, ...g.paramOverrides },
          ...(g.extraLayers.length > 0 ? { extraLayers: g.extraLayers.map((l) => ({ ...l })) } : {}),
        },
        ...(g.mode === 'codominant'
          ? {
            field2x: {
              field: effectiveField,
              operation: g.op,
              strength: Math.min(1.15, Number((g.strength + 0.14).toFixed(2))),
              frequency: Number((g.freq * 1.12).toFixed(2)),
              ...(texKey ? { textureKey: texKey } : {}),
              paramOverrides: {
                ...g.paramOverrides,
                coverage: Math.min(0.86, Number(((g.paramOverrides.coverage ?? 0.44) + 0.1).toFixed(2))),
                blush: Math.max(0.5, g.paramOverrides.blush ?? 0.2),
              },
              ...(g.extraLayers.length > 0
                ? { extraLayers: g.extraLayers.map((l) => ({ ...l })) }
                : {}),
            },
          }
          : {}),
      };
    });

    // Preserve any existing synthesis recipes when editing a local pack
    const existingPack = editingPackId ? packs.find((p) => p.packId === editingPackId) : undefined;
    const preservedRecipes = existingPack?.synthesisRecipes?.filter(
      (r) => loci.some((l) => l.id === r.result)
    );

    return {
      schemaVersion: 1,
      packId,
      name: studioPackName.trim() || 'My Workshop Pack',
      author: studioAuthor.trim() || 'Local Creator',
      version: studioVersion.trim() || '1.0.0',
      description: `Created in Noodle Morphs Gene Studio (${loci.map((l) => l.name).join(', ')}).`,
      source: 'local',
      ...(Object.keys(textures).length > 0 ? { textures } : {}),
      loci,
      ...(preservedRecipes && preservedRecipes.length > 0
        ? { synthesisRecipes: preservedRecipes }
        : {}),
    };
  }, [editingPackId, studioPackName, studioAuthor, studioVersion, studioGenes, packs]);

  const wildTypePreview = useMemo(
    () => evaluatePhenotype(createWildTypeGenotype(), 0.42),
    []
  );

  // Live 1× and 2× Super preview phenotypes for the active gene in Gene Studio
  const studioPreview1x = useMemo<SnakePhenotype>(() => {
    const loc = studioPackDraft.loci[activeGeneIdx] ?? studioPackDraft.loci[0];
    const params = {
      ...createDefaultSkinFieldParams(),
      coverage: 0.44,
      ...(loc.field1x.paramOverrides ?? {}),
      frequency: activeGene.freq,
    };
    const pal = loc.palette1x;
    const applyDcu = (hex: string) => (pal.dcuFilter ? applyCustomDcuFilter(hex, pal.dcuFilter) : hex);
    const resolvedBase = applyDcu(pal.base);
    const resolvedPrim = applyDcu(pal.patternPrimary);
    const resolvedAccent = pal.accentColor ? applyDcu(pal.accentColor) : undefined;
    const resolvedBaseAccent = pal.baseAccentColor ? applyDcu(pal.baseAccentColor) : undefined;
    const usesLiveMap = livePreviewMapId !== null;
    const effectiveField = usesLiveMap
      ? 'custom_map'
      : loc.field1x.field === 'custom_map'
        ? 'crystal_facets'
        : loc.field1x.field;
    const mappedMotif = motifForSkinField(effectiveField);
    const resolvedHeadMotif = activeGene.headMotif === 'auto' ? mappedMotif.motif : activeGene.headMotif;
    const extraContribs = (loc.field1x.extraLayers ?? []).map((layer) => ({
      field: layer.field,
      operation: layer.operation,
      strength: layer.strength,
      ...(layer.frequency !== undefined ? { frequency: layer.frequency } : {}),
    }));
    return {
      morphKey: `preview-${loc.id}-1x`,
      morphName: loc.name,
      visualGenes: [loc.name],
      hetGenes: [],
      rarity: 'uncommon',
      isUpsideDown: false,
      isCustomMorph: true,
      lineageVigor: 100,
      lineageNote: 'Gene Studio preview',
      behavior: 'calm_wanderer',
      behaviorLabel: 'Studio Preview',
      healthPredisposition: 'Studio preview',
      palette: {
        base: resolvedBase,
        patternPrimary: resolvedPrim,
        patternSecondary: resolvedPrim,
        ...(resolvedAccent ? { accentColor: resolvedAccent } : {}),
        ...(resolvedBaseAccent ? { baseAccentColor: resolvedBaseAccent } : {}),
        ...(pal.speckleColor ? { speckleColor: pal.speckleColor } : {}),
        belly: '#F4EFE4',
        outline: '#1B1510',
        eyeIris: resolvedPrim,
        eyePupil: '#120E0B',
        headBlush: resolvedBase,
        isLeucistic: false,
        isAlbino: false,
        isPiebald: false,
        ...(pal.bodyOpacity !== undefined && pal.bodyOpacity < 0.99
          ? { bodyOpacity: pal.bodyOpacity }
          : {}),
      },
      patternRule: {
        motif: resolvedHeadMotif,
        weight: 'medium',
        modifier: mappedMotif.modifier,
        formula: `(${loc.field1x.field.replace('_', ' ')})`,
        glyph: '◆◇◆',
        frequency: activeGene.freq,
        variationSeed: 0.42,
        isCustomPattern: true,
      },
      skinSpec: {
        generatorVersion: SKIN_GENERATOR_VERSION,
        params,
        contributions: [
          {
            field: effectiveField,
            operation: loc.field1x.operation,
            strength: loc.field1x.strength,
            frequency: loc.field1x.frequency,
          },
          ...extraContribs,
        ],
        ...(livePreviewMapId ? { customMapId: livePreviewMapId } : {}),
        ...(liveHeadMapId ? { headMapId: liveHeadMapId } : {}),
      },
      tags: ['Custom'],
    };
  }, [studioPackDraft, activeGeneIdx, activeGene, livePreviewMapId, liveHeadMapId]);

  const studioPreview2x = useMemo<SnakePhenotype>(() => {
    const loc = studioPackDraft.loci[activeGeneIdx] ?? studioPackDraft.loci[0];
    const pal = loc.palette2x ?? loc.palette1x;
    const applyDcu2 = (hex: string) => (pal.dcuFilter ? applyCustomDcuFilter(hex, pal.dcuFilter) : hex);
    const resolvedBase2 = applyDcu2(pal.base);
    const resolvedPrim2 = applyDcu2(pal.patternPrimary);
    const resolvedAccent2 = pal.accentColor ? applyDcu2(pal.accentColor) : undefined;
    const resolvedBaseAccent2 = pal.baseAccentColor ? applyDcu2(pal.baseAccentColor) : undefined;
    const fld = loc.field2x ?? loc.field1x;
    const params = {
      ...createDefaultSkinFieldParams(),
      coverage: 0.54,
      blush: 0.5,
      ...(fld.paramOverrides ?? {}),
      frequency: fld.frequency ?? activeGene.freq,
    };
    const usesLiveMap = livePreviewMapId !== null;
    const extraContribs = (fld.extraLayers ?? []).map((layer) => ({
      field: layer.field,
      operation: layer.operation,
      strength: layer.strength,
      ...(layer.frequency !== undefined ? { frequency: layer.frequency } : {}),
    }));
    return {
      ...studioPreview1x,
      morphKey: `preview-${loc.id}-2x`,
      morphName: loc.superName ?? `Super ${loc.name}`,
      palette: {
        base: resolvedBase2,
        patternPrimary: resolvedPrim2,
        patternSecondary: resolvedPrim2,
        ...(resolvedAccent2 ? { accentColor: resolvedAccent2 } : {}),
        ...(resolvedBaseAccent2 ? { baseAccentColor: resolvedBaseAccent2 } : {}),
        ...(pal.speckleColor ? { speckleColor: pal.speckleColor } : {}),
        belly: '#F4EFE4',
        outline: '#1B1510',
        eyeIris: resolvedPrim2,
        eyePupil: '#120E0B',
        headBlush: resolvedBase2,
        isLeucistic: false,
        isAlbino: false,
        isPiebald: false,
        ...(pal.bodyOpacity !== undefined && pal.bodyOpacity < 0.99
          ? { bodyOpacity: pal.bodyOpacity }
          : {}),
      },
      skinSpec: {
        generatorVersion: SKIN_GENERATOR_VERSION,
        params,
        contributions: [
          {
            field: usesLiveMap
              ? 'custom_map'
              : fld.field === 'custom_map'
                ? 'crystal_facets'
                : fld.field,
            operation: fld.operation,
            strength: fld.strength,
            frequency: fld.frequency,
          },
          ...extraContribs,
        ],
        ...(livePreviewMapId ? { customMapId: livePreviewMapId } : {}),
        ...(liveHeadMapId ? { headMapId: liveHeadMapId } : {}),
      },
    };
  }, [studioPackDraft, activeGeneIdx, activeGene, studioPreview1x, livePreviewMapId, liveHeadMapId]);

  // Live Cross-Test Strip previews: composes the active draft gene with iconic core morphs (only computed when open!)
  const crossTestPreviews = useMemo<Array<{ label: string; phenotype: SnakePhenotype }>>(() => {
    if (!crossTestOpen) return [];
    const draftSpec = studioPreview1x.skinSpec!;
    const draftPal = studioPreview1x.palette;
    const po = activeGene.paramOverrides;
    return CROSS_TEST_PARTNERS.map((partner) => {
      const geno: Genotype = { ...createWildTypeGenotype(), ...partner.genes };
      const basePheno = evaluatePhenotype(geno, 0.42);
      const baseSpec = basePheno.skinSpec!;
      const mergedParams: SkinFieldParams = {
        ...baseSpec.params,
        ...(po.coverage !== undefined ? { coverage: baseSpec.params.coverage * 0.35 + po.coverage * 0.65 } : {}),
        ...(po.aspectRatio !== undefined ? { aspectRatio: baseSpec.params.aspectRatio * 0.35 + po.aspectRatio * 0.65 } : {}),
        ...(po.edgeSoftness !== undefined ? { edgeSoftness: baseSpec.params.edgeSoftness * 0.3 + po.edgeSoftness * 0.7 } : {}),
        ...(po.dorsalBias !== undefined && Math.abs(po.dorsalBias) > Math.abs(baseSpec.params.dorsalBias)
          ? { dorsalBias: po.dorsalBias }
          : {}),
        ...(po.dorsalBiasRegion ? { dorsalBiasRegion: po.dorsalBiasRegion } : {}),
        ...(po.symmetry !== undefined ? { symmetry: Math.max(baseSpec.params.symmetry, po.symmetry) } : {}),
        ...(po.warpStrength !== undefined ? { warpStrength: Math.max(baseSpec.params.warpStrength, po.warpStrength) } : {}),
        ...(po.blush !== undefined ? { blush: Math.max(baseSpec.params.blush, po.blush) } : {}),
        ...(po.flankFlame !== undefined ? { flankFlame: Math.max(baseSpec.params.flankFlame, po.flankFlame) } : {}),
        ...(po.speckleAmount !== undefined ? { speckleAmount: Math.max(baseSpec.params.speckleAmount, po.speckleAmount) } : {}),
        ...(po.peakInvertThreshold !== undefined ? { peakInvertThreshold: po.peakInvertThreshold } : {}),
        ...(po.peakInvertFeather !== undefined ? { peakInvertFeather: po.peakInvertFeather } : {}),
        ...(po.peakInvertStrength !== undefined
          ? { peakInvertStrength: Math.max(baseSpec.params.peakInvertStrength, po.peakInvertStrength) }
          : {}),
        ...(po.peakInvertValley !== undefined ? { peakInvertValley: po.peakInvertValley } : {}),
        ...(po.peakInvertFalloff !== undefined ? { peakInvertFalloff: po.peakInvertFalloff } : {}),
        ...(po.accentBandStrength !== undefined
          ? { accentBandStrength: Math.max(baseSpec.params.accentBandStrength, po.accentBandStrength) }
          : {}),
        ...(po.darkInteriorBleed !== undefined
          ? { darkInteriorBleed: Math.max(baseSpec.params.darkInteriorBleed, po.darkInteriorBleed) }
          : {}),
        ...(po.darkBleedFocus !== undefined ? { darkBleedFocus: po.darkBleedFocus } : {}),
        ...(po.lightInteriorBleed !== undefined
          ? { lightInteriorBleed: Math.max(baseSpec.params.lightInteriorBleed, po.lightInteriorBleed) }
          : {}),
        ...(po.lightBleedFocus !== undefined ? { lightBleedFocus: po.lightBleedFocus } : {}),
        ...(po.scaleRelief !== undefined ? { scaleRelief: Math.max(baseSpec.params.scaleRelief, po.scaleRelief) } : {}),
      };
      const isAlbinoPartner = Boolean(partner.genes.albino);
      const isAxanthicPartner = Boolean(partner.genes.axanthic);
      const isPastelPartner = Boolean(partner.genes.pastel);
      const isFilterPartner = isAlbinoPartner || isAxanthicPartner || isPastelPartner;
      let mergedBase = isFilterPartner
        ? draftPal.base
        : mixHexSimple(basePheno.palette.base, draftPal.base, 0.72);
      let mergedPrimary = isFilterPartner
        ? draftPal.patternPrimary
        : mixHexSimple(basePheno.palette.patternPrimary, draftPal.patternPrimary, 0.68);
      let mergedSecondary = isFilterPartner
        ? draftPal.patternSecondary
        : mixHexSimple(basePheno.palette.patternSecondary, draftPal.patternSecondary, 0.68);
      let mergedHead = isFilterPartner
        ? draftPal.headBlush
        : mixHexSimple(basePheno.palette.headBlush, draftPal.headBlush, 0.68);
      let mergedAccent = basePheno.palette.accentColor ?? draftPal.accentColor;

      if (isPastelPartner) {
        mergedBase = applyPastelDcu(mergedBase, { isSuper: false, role: 'base', isClassicBase: false });
        mergedPrimary = applyPastelDcu(mergedPrimary, { isSuper: false, role: 'primary', isClassicBase: false });
        mergedSecondary = applyPastelDcu(mergedSecondary, { isSuper: false, role: 'secondary', isClassicBase: false });
        mergedHead = applyPastelDcu(mergedHead, { isSuper: false, role: 'head', isClassicBase: false });
        if (mergedAccent) {
          mergedAccent = applyPastelDcu(mergedAccent, { isSuper: false, role: 'accent', isClassicBase: false });
        }
      }
      if (isAxanthicPartner) {
        mergedBase = applyAxanthicDcu(mergedBase);
        mergedPrimary = applyAxanthicDcu(mergedPrimary);
        mergedSecondary = applyAxanthicDcu(mergedSecondary);
        mergedHead = applyAxanthicDcu(mergedHead);
        if (mergedAccent) mergedAccent = applyAxanthicDcu(mergedAccent);
      }
      if (isAlbinoPartner) {
        mergedBase = applyAlbinoDcu(mergedBase);
        mergedPrimary = applyAlbinoDcu(mergedPrimary, { isPatternChannel: true });
        mergedSecondary = applyAlbinoDcu(mergedSecondary);
        mergedHead = applyAlbinoDcu(mergedHead);
        if (mergedAccent) mergedAccent = applyAlbinoDcu(mergedAccent);
      }
      const mergedPalette = {
        ...basePheno.palette,
        base: mergedBase,
        patternPrimary: mergedPrimary,
        patternSecondary: mergedSecondary,
        headBlush: mergedHead,
        ...(mergedAccent ? { accentColor: mergedAccent } : {}),
        ...(draftPal.bodyOpacity !== undefined && draftPal.bodyOpacity < 0.99
          ? { bodyOpacity: draftPal.bodyOpacity }
          : {}),
      };
      return {
        label: `× ${partner.label}`,
        phenotype: {
          ...basePheno,
          morphKey: `cross-${partner.label.toLowerCase()}-${studioPreview1x.morphKey}`,
          morphName: `${studioPreview1x.morphName} ${partner.label}`,
          isCustomMorph: true,
          palette: mergedPalette,
          patternRule: {
            ...studioPreview1x.patternRule,
            motif:
              basePheno.patternRule.motif === 'magma_cracks'
                ? 'magma_cracks'
                : studioPreview1x.patternRule.motif,
          },
          skinSpec: {
            generatorVersion: SKIN_GENERATOR_VERSION,
            params: mergedParams,
            contributions: [...baseSpec.contributions, ...draftSpec.contributions],
            ...(draftSpec.customMapId ? { customMapId: draftSpec.customMapId } : {}),
            ...(draftSpec.headMapId ? { headMapId: draftSpec.headMapId } : {}),
          },
        },
      };
    });
  }, [crossTestOpen, studioPreview1x, activeGene.paramOverrides]);

  const handleSaveStudioPack = (openSimulatorAfter = false) => {
    const wasEditing = editingPackId !== null;
    const existingPack = editingPackId ? packs.find((p) => p.packId === editingPackId) : null;
    const draftWithWorkshopId: ModGenePack = existingPack?.workshopId
      ? { ...studioPackDraft, workshopId: existingPack.workshopId }
      : studioPackDraft;
    const res = installModPack(draftWithWorkshopId, true, 'local');
    if (!res.ok) {
      setStatusMessage({ kind: 'err', text: res.errors.join(' ') });
      return;
    }
    refreshPacks();
    setEditingPackId(res.pack.packId);
    setStudioDirty(false);
    if (openSimulatorAfter) {
      setSimulatingPack(res.pack);
      return;
    }
    setTab('installed');
    setStatusMessage({
      kind: 'ok',
      text: wasEditing
        ? `Updated local pack "${res.pack.name}" (${res.pack.loci.length} ${res.pack.loci.length === 1 ? 'gene' : 'genes'}). Live snakes refreshed.`
        : `Created local pack "${res.pack.name}"! Enable it in New Game or publish it to Steam Workshop from Installed.`,
    });
  };

  const loadWorkshopCatalog = useCallback(
    async (sortOverride?: WorkshopSortMode, searchOverride?: string) => {
      if (!capabilities.workshop) return;
      setWorkshopLoading(true);
      setWorkshopError(null);
      try {
        const res = await browseSteamWorkshop({
          page: 1,
          sort: sortOverride ?? workshopSort,
          searchText: searchOverride ?? workshopSearch,
        });
        if (!res.ok) {
          setWorkshopError(res.error || 'Could not load Steam Workshop catalog.');
          setWorkshopItems([]);
          setWorkshopTotal(0);
        } else {
          setWorkshopItems(res.items);
          setWorkshopTotal(res.totalResults);
        }
      } catch (err) {
        setWorkshopError(err instanceof Error ? err.message : String(err));
      } finally {
        setWorkshopLoading(false);
      }
    },
    [capabilities.workshop, workshopSort, workshopSearch]
  );

  const handleSyncWorkshop = useCallback(async () => {
    if (!capabilities.workshop) return;
    setWorkshopSyncing(true);
    setStatusMessage(null);
    try {
      const res = await syncSteamWorkshopSubscribed();
      if (!res.ok) {
        setStatusMessage({
          kind: 'err',
          text: res.error || 'Failed to sync subscribed Steam Workshop packs.',
        });
        return;
      }
      const summary = reconcileWorkshopModPacks(res.items, true);
      refreshPacks();
      const parts: string[] = [];
      parts.push(`Synced ${summary.loaded} Workshop ${summary.loaded === 1 ? 'pack' : 'packs'}`);
      if (summary.downloading > 0) parts.push(`${summary.downloading} downloading in Steam`);
      if (summary.removed > 0) parts.push(`${summary.removed} unsubscribed removed`);
      if (summary.errors.length > 0) parts.push(`${summary.errors.length} failed validation`);
      setStatusMessage({
        kind: summary.errors.length > 0 ? 'err' : 'ok',
        text: `${parts.join(' · ')}.`,
      });
    } finally {
      setWorkshopSyncing(false);
    }
  }, [capabilities.workshop]);

  useEffect(() => {
    if (tab === 'workshop' && capabilities.workshop) {
      void loadWorkshopCatalog();
    }
  }, [tab, capabilities.workshop, loadWorkshopCatalog]);

  const handleToggleWorkshopSubscription = async (item: WorkshopCatalogItem) => {
    setWorkshopBusyId(item.workshopId);
    setStatusMessage(null);
    try {
      const res = item.isSubscribed
        ? await unsubscribeSteamWorkshopItem(item.workshopId)
        : await subscribeSteamWorkshopItem(item.workshopId);
      if (!res.ok) {
        setStatusMessage({ kind: 'err', text: res.error || 'Steam Workshop action failed.' });
        return;
      }
      setWorkshopItems((prev) =>
        prev.map((w) =>
          w.workshopId === item.workshopId ? { ...w, isSubscribed: !item.isSubscribed } : w
        )
      );
      // Immediately reconcile subscribed packs (and kick off download if newly subscribed)
      const syncRes = await syncSteamWorkshopSubscribed();
      if (syncRes.ok) {
        const summary = reconcileWorkshopModPacks(syncRes.items, true);
        refreshPacks();
        setStatusMessage({
          kind: 'ok',
          text: item.isSubscribed
            ? `Unsubscribed from "${item.title}".`
            : summary.downloading > 0
              ? `Subscribed to "${item.title}"! Steam is downloading it now — click Sync Subscribed once finished.`
              : `Subscribed and installed "${item.title}"!`,
        });
      }
    } finally {
      setWorkshopBusyId(null);
    }
  };

  const handleUninstallOrUnsubscribe = async (pack: ModGenePack) => {
    const source = getEffectivePackSource(pack);
    const hasRealSteamId = Boolean(pack.workshopId && /^\d+$/.test(pack.workshopId));
    if (source === 'workshop' && hasRealSteamId && capabilities.workshop) {
      const res = await unsubscribeSteamWorkshopItem(pack.workshopId!);
      if (!res.ok) {
        setStatusMessage({ kind: 'err', text: res.error || 'Could not unsubscribe on Steam.' });
        return;
      }
    }
    uninstallModPack(pack.packId, true);
    if (editingPackId === pack.packId) {
      resetStudioForNewPack();
    }
    refreshPacks();
    setStatusMessage({
      kind: 'ok',
      text:
        source === 'workshop'
          ? `Unsubscribed and removed Workshop pack "${pack.name}".`
          : `Removed "${pack.name}". Existing saves safely ignore missing mod genes.`,
    });
  };

  const openPublishPanel = (pack: ModGenePack) => {
    setPublishingPack(pack);
    setPubTitle(pack.name);
    setPubDescription(
      pack.description ||
      `Custom Noodle Morphs Gene Pack with ${pack.loci.length} ${pack.loci.length === 1 ? 'gene' : 'genes'}.`
    );
    setPubChangeNote(pack.workshopId ? `Updated to v${pack.version}` : 'Initial Steam Workshop release');
    setPubVisibility('public');
    const defaultTags = ['Gene Pack', 'Custom Morphs'];
    if (pack.synthesisRecipes && pack.synthesisRecipes.length > 0) {
      defaultTags.push('Synthesis');
    }
    setPubTags(defaultTags);
    setPubResult(null);
    setPubPreviewUrl(renderWorkshopPackPreviewPng(pack));
  };

  const handlePublishToWorkshop = async () => {
    if (!publishingPack) return;
    setPubBusy(true);
    setPubResult(null);
    try {
      const cleanExportPack: ModGenePack = {
        ...publishingPack,
        name: pubTitle.trim() || publishingPack.name,
        description: pubDescription.trim() || publishingPack.description,
      };
      const res = await publishPackToSteamWorkshop({
        existingWorkshopId: publishingPack.workshopId,
        title: pubTitle.trim(),
        description: pubDescription.trim(),
        changeNote: pubChangeNote.trim(),
        tags: pubTags,
        visibility: pubVisibility,
        packJson: exportModPackJson(cleanExportPack),
        previewPngDataUrl: pubPreviewUrl ?? undefined,
      });
      setPubResult(res);
      if (res.ok && res.workshopId) {
        const updated = updateLocalPackWorkshopId(publishingPack.packId, res.workshopId, true);
        if (updated) setPublishingPack(updated);
        refreshPacks();
      }
    } finally {
      setPubBusy(false);
    }
  };

  if (publishingPack) {
    const isUpdate = Boolean(publishingPack.workshopId);
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workshop-publish-title"
        data-testid="workshop-publish-modal"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0A08]/88 backdrop-blur-[2px]"
      >
        <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#1D1814] border border-[#56B8B0]/45 shadow-2xl shadow-black/80 text-[#F5EFE4] overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#D8BC87]/20 bg-[#231D17]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                disabled={pubBusy}
                onClick={() => setPublishingPack(null)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2E2720] hover:bg-[#3A3128] disabled:opacity-50 text-xs font-medium text-[#E6DAC8] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Packs</span>
              </button>
              <div className="min-w-0">
                <h2
                  id="workshop-publish-title"
                  className="font-display text-lg font-semibold text-[#F7F1E5] flex items-center gap-2 truncate"
                >
                  <CloudUpload className="w-4 h-4 text-[#7AE0D4] shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {isUpdate ? 'Update Steam Workshop Item' : 'Publish to Steam Workshop'}
                  </span>
                </h2>
                <p className="text-[11px] text-[#B3A490]">
                  Uploads sandboxed <code>pack.json</code> + auto-rendered 512×512 preview thumbnail.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={pubBusy}
              aria-label="Close publish panel"
              onClick={() => setPublishingPack(null)}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#C93B3B] hover:bg-[#E04B4B] active:bg-[#A82E2E] disabled:opacity-45 text-white border-2 border-[#FFD2CC] shadow-md cursor-pointer transition-colors shrink-0"
            >
              <X className="w-5 h-5 stroke-[2.75]" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-4 items-start">
              <div className="space-y-2">
                <div className="aspect-square rounded-xl overflow-hidden border border-[#D8BC87]/30 bg-[#14110E] flex items-center justify-center">
                  {pubPreviewUrl ? (
                    <img
                      src={pubPreviewUrl}
                      alt={`${publishingPack.name} Workshop preview`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="w-8 h-8 text-[#7A6E5E]" aria-hidden="true" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPubPreviewUrl(renderWorkshopPackPreviewPng(publishingPack))}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2A231C] hover:bg-[#362D24] border border-[#D8BC87]/25 text-[11px] text-[#DFD3C2] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Re-render Preview</span>
                </button>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="pub-title" className="text-xs font-medium text-[#D8BC87]">
                    Workshop Title
                  </label>
                  <input
                    id="pub-title"
                    type="text"
                    maxLength={128}
                    value={pubTitle}
                    onChange={(e) => setPubTitle(e.target.value)}
                    className="w-full rounded-lg bg-[#14110E] border border-[#D8BC87]/25 px-3 py-1.5 text-xs text-[#F7F1E5] focus:outline-none focus:border-[#56B8B0]"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="pub-desc" className="text-xs font-medium text-[#D8BC87]">
                    Description
                  </label>
                  <textarea
                    id="pub-desc"
                    rows={3}
                    maxLength={4000}
                    value={pubDescription}
                    onChange={(e) => setPubDescription(e.target.value)}
                    className="w-full rounded-lg bg-[#14110E] border border-[#D8BC87]/25 px-3 py-1.5 text-xs text-[#F7F1E5] focus:outline-none focus:border-[#56B8B0]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="pub-visibility" className="text-xs font-medium text-[#D8BC87]">
                      Visibility
                    </label>
                    <select
                      id="pub-visibility"
                      value={pubVisibility}
                      onChange={(e) => setPubVisibility(e.target.value as WorkshopVisibility)}
                      className="w-full rounded-lg bg-[#14110E] border border-[#D8BC87]/25 px-2.5 py-1.5 text-xs text-[#F7F1E5] focus:outline-none focus:border-[#56B8B0]"
                    >
                      <option value="public">Public (Everyone)</option>
                      <option value="friends">Friends Only</option>
                      <option value="unlisted">Unlisted (Link Only)</option>
                      <option value="private">Private (Only You)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="pub-changenote" className="text-xs font-medium text-[#D8BC87]">
                      Change Note
                    </label>
                    <input
                      id="pub-changenote"
                      type="text"
                      maxLength={250}
                      value={pubChangeNote}
                      onChange={(e) => setPubChangeNote(e.target.value)}
                      className="w-full rounded-lg bg-[#14110E] border border-[#D8BC87]/25 px-3 py-1.5 text-xs text-[#F7F1E5] focus:outline-none focus:border-[#56B8B0]"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[#D8BC87]">Workshop Tags</div>
                  <div className="flex flex-wrap gap-1.5">
                    {WORKSHOP_TAG_PRESETS.map((tag) => {
                      const active = pubTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setPubTags((prev) =>
                              prev.includes(tag)
                                ? prev.length > 1
                                  ? prev.filter((t) => t !== tag)
                                  : prev
                                : [...prev, tag]
                            )
                          }
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${active
                            ? 'bg-[#1F3A3D] border-[#56B8B0]/60 text-[#A6ECE3]'
                            : 'bg-[#25201A] border-[#D8BC87]/20 text-[#A89A87] hover:text-[#EFE5D6]'
                            }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {pubResult && (
              <div
                className={`rounded-xl p-3.5 border text-xs space-y-2 ${pubResult.ok
                  ? 'bg-[#192D2A] border-[#56B8B0]/50 text-[#C8F5EF]'
                  : 'bg-[#331D1A] border-[#D97762]/50 text-[#F6B4A6]'
                  }`}
              >
                {pubResult.ok ? (
                  <>
                    <div className="font-semibold flex items-center gap-1.5">
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        {isUpdate ? 'Updated on Steam Workshop!' : 'Published to Steam Workshop!'}{' '}
                        <code className="font-mono-code text-[11px]">#{pubResult.workshopId}</code>
                      </span>
                    </div>
                    {pubResult.needsToAcceptAgreement && (
                      <p className="text-[11px] text-[#F7DFA4]">
                        Steam requires accepting the Steam Workshop Legal Agreement before your item
                        becomes publicly visible.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          void openSteamWorkshopOverlay({ workshopId: pubResult.workshopId })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#56B8B0] hover:bg-[#6CCAC2] text-[#102022] text-xs font-semibold cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>View in Steam Overlay</span>
                      </button>
                      {pubResult.needsToAcceptAgreement && (
                        <button
                          type="button"
                          onClick={() => void openSteamWorkshopOverlay({ legalAgreement: true })}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D9A754] hover:bg-[#E7BA6E] text-[#1C140A] text-xs font-semibold cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Accept Steam Agreement</span>
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{pubResult.error || 'Workshop upload failed.'}</span>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#D8BC87]/15">
              <div className="text-[11px] text-[#9E8F7B]">
                {publishingPack.workshopId
                  ? `Linked Workshop ID: #${publishingPack.workshopId}`
                  : 'Creates a new Steam Workshop item under your Steam account.'}
              </div>
              <button
                type="button"
                disabled={pubBusy || pubTitle.trim().length < 2}
                data-testid="confirm-workshop-publish-btn"
                onClick={() => void handlePublishToWorkshop()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#56B8B0] hover:bg-[#6CCAC2] disabled:opacity-50 text-xs font-semibold text-[#102022] cursor-pointer"
              >
                {pubBusy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    <span>Uploading…</span>
                  </>
                ) : (
                  <>
                    <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isUpdate ? 'Push Workshop Update' : 'Publish to Steam Workshop'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (simulatingPack) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pack-simulator-title"
        data-testid="pack-simulator-modal"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0A08]/88 backdrop-blur-[2px]"
        onClick={(e) => {
          if (e.target === e.currentTarget) setSimulatingPack(null);
        }}
      >
        <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl bg-[#1D1814] border border-[#56B8B0]/45 shadow-2xl shadow-black/80 text-[#F5EFE4] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#D8BC87]/20 bg-[#231D17]">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                data-testid="pack-sim-back-btn"
                onClick={() => setSimulatingPack(null)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2E2720] hover:bg-[#3A3128] text-xs font-medium text-[#E6DAC8] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Packs</span>
              </button>
              <div className="min-w-0">
                <h2
                  id="pack-simulator-title"
                  className="font-display text-lg font-semibold text-[#F7F1E5] flex items-center gap-2 truncate"
                >
                  <FlaskConical className="w-4 h-4 text-[#7AE0D4] shrink-0" aria-hidden="true" />
                  <span className="truncate">Pack Simulator · {simulatingPack.name}</span>
                </h2>
                <p className="text-[11px] text-[#B3A490]">
                  Preview genes in this pack alone, or toggle &ldquo;Include all installed genes&rdquo; to test combos.
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close pack simulator"
              onClick={onClose}
              className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#C93B3B] hover:bg-[#E04B4B] active:bg-[#A82E2E] text-white border-2 border-[#FFD2CC] shadow-md cursor-pointer transition-colors shrink-0"
            >
              <X className="w-5 h-5 stroke-[2.75]" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5">
            <MorphSimulatorPanel focusPackId={simulatingPack.packId} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mod-packs-title"
      data-testid="mod-packs-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0D0A08]/85 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const hasUnsavedWork =
          studioDirty || (tab === 'import' && importText.trim().length > 0);
        if (hasUnsavedWork) return;
        onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-[#1D1814] border border-[#56B8B0]/40 shadow-2xl shadow-black/80 text-[#F5EFE4] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#D8BC87]/20 bg-[#231D17]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Package className="w-5 h-5 text-[#7AE0D4] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2 id="mod-packs-title" className="font-display text-xl font-semibold text-[#F7F1E5]">
                Gene Packs &amp; Workshop Studio
              </h2>
              <p className="text-xs text-[#B3A490]">
                Locally authored packs are editable in Gene Studio; imported &amp; Workshop packs stay read-only.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close gene packs manager"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-[#C93B3B] hover:bg-[#E04B4B] active:bg-[#A82E2E] text-white border-2 border-[#FFD2CC] shadow-md cursor-pointer transition-colors shrink-0"
          >
            <X className="w-5 h-5 stroke-[2.75]" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-[#D8BC87]/15 bg-[#191511] flex-wrap">
          {(
            [
              { id: 'installed' as const, label: `Installed (${packs.length})`, icon: Package },
              ...(capabilities.isDesktop
                ? [{ id: 'workshop' as const, label: 'Steam Workshop', icon: Globe }]
                : []),
              { id: 'import' as const, label: 'Import JSON', icon: Upload },
              {
                id: 'studio' as const,
                label: studioDirty
                  ? 'Gene Studio • Unsaved'
                  : editingPackId
                    ? 'Gene Studio (Editing)'
                    : 'Gene Studio',
                icon: Wand2,
              },
            ]
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                data-testid={`mod-tab-${t.id}`}
                onClick={() => {
                  setTab(t.id);
                  setStatusMessage(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${tab === t.id
                  ? 'bg-[#56B8B0] text-[#102022]'
                  : 'bg-[#26201A] text-[#C8BAA5] hover:text-[#F7F1E5]'
                  }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Status Toast */}
        {statusMessage && (
          <div
            className={`mx-5 mt-3 px-3.5 py-2 rounded-lg text-xs flex items-center gap-2 border ${statusMessage.kind === 'ok'
              ? 'bg-[#1B2F2C] border-[#56B8B0]/45 text-[#BCEFE9]'
              : 'bg-[#331D1A] border-[#D97762]/45 text-[#F6B4A6]'
              }`}
          >
            {statusMessage.kind === 'ok' ? (
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'installed' && (
            <>
              {/* Web-only Quick-Start Sample Pack Banner (Desktop uses real Steam Workshop tab) */}
              {!capabilities.isDesktop && (
                <div className="rounded-xl bg-[#1B282A] border border-[#56B8B0]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-semibold text-[#9EE8DE] flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Sample Gene Pack: Celestial Morphs</span>
                    </div>
                    <p className="text-[11px] text-[#B8D2CF] leading-relaxed">
                      Includes <strong>Starlight</strong> (2× Supernova), <strong>Aurora</strong> (2× Solar Flare), and{' '}
                      <strong>Nebula</strong> (synthesized via Starlight × Aurora with a bundled grayscale UV texture).
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      data-testid="download-sample-pack-btn"
                      onClick={() =>
                        downloadJsonFile(
                          'celestial-morphs-pack.json',
                          exportModPackJson(SAMPLE_CELESTIAL_PACK)
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#24373A] hover:bg-[#2E464A] border border-[#56B8B0]/35 text-[11px] font-medium text-[#D5F6F2] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>JSON</span>
                    </button>
                    <button
                      type="button"
                      data-testid="install-sample-pack-btn"
                      disabled={sampleInstalled}
                      onClick={handleInstallSample}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#56B8B0] hover:bg-[#6CCAC2] disabled:opacity-45 text-xs font-semibold text-[#102022] cursor-pointer"
                    >
                      {sampleInstalled ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Installed</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Install Sample</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {packs.length === 0 ? (
                <div className="rounded-xl bg-[#241E18] border border-[#D8BC87]/18 p-8 text-center space-y-2">
                  <p className="text-sm text-[#DFD3C2] font-medium">No Gene Packs installed yet.</p>
                  <p className="text-xs text-[#9E8F7B]">
                    {capabilities.isDesktop
                      ? 'Browse Steam Workshop, import a .json pack, or design your own editable pack in Gene Studio.'
                      : 'Install the sample pack above, import a .json pack, or design your own editable pack in Gene Studio.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {packs.map((pack) => {
                    const source = getEffectivePackSource(pack);
                    const isLocal = source === 'local';
                    return (
                      <article
                        key={pack.packId}
                        data-testid={`installed-pack-${pack.packId}`}
                        className={`rounded-xl bg-[#241E18] border p-4 space-y-2.5 ${isLocal ? 'border-[#D9A754]/40' : 'border-[#D8BC87]/22'
                          }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-display text-base font-semibold text-[#F7F1E5]">
                                {pack.name}
                              </h3>
                              <span className="font-mono-code text-[10px] px-1.5 py-0.5 rounded bg-[#2F2720] text-[#D8BC87]">
                                v{pack.version}
                              </span>
                              {source === 'local' ? (
                                <span
                                  data-testid={`pack-source-${pack.packId}`}
                                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#3A2E1A] text-[#F1CD82] border border-[#D9A754]/45"
                                >
                                  Local · Editable
                                </span>
                              ) : source === 'workshop' ? (
                                <span
                                  data-testid={`pack-source-${pack.packId}`}
                                  className="font-mono-code text-[10px] px-1.5 py-0.5 rounded bg-[#1E363A] text-[#9EE8DE] border border-[#56B8B0]/35"
                                >
                                  Workshop{pack.workshopId ? ` · ${pack.workshopId}` : ''}
                                </span>
                              ) : (
                                <span
                                  data-testid={`pack-source-${pack.packId}`}
                                  className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#2A2622] text-[#C8BAA5] border border-[#D8BC87]/25"
                                >
                                  Imported
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#A89A87] mt-0.5">
                              by {pack.author} · ID: <code className="text-[#C8BAA5]">{pack.packId}</code>
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              data-testid={`simulate-pack-${pack.packId}`}
                              onClick={() => setSimulatingPack(pack)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1D3234] hover:bg-[#254043] border border-[#56B8B0]/45 text-[11px] font-semibold text-[#A6ECE3] cursor-pointer"
                            >
                              <FlaskConical className="w-3 h-3" aria-hidden="true" />
                              <span>Simulator</span>
                            </button>
                            {isLocal && (
                              <button
                                type="button"
                                data-testid={`edit-pack-${pack.packId}`}
                                onClick={() => handleEditLocalPack(pack)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#3A2E1A] hover:bg-[#4C3B21] border border-[#D9A754]/45 text-[11px] font-semibold text-[#F5D692] cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                            )}
                            {isLocal && capabilities.workshop && (
                              <button
                                type="button"
                                data-testid={`publish-pack-${pack.packId}`}
                                onClick={() => openPublishPanel(pack)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1F3A3D] hover:bg-[#294B4F] border border-[#56B8B0]/50 text-[11px] font-semibold text-[#A6ECE3] cursor-pointer"
                              >
                                <CloudUpload className="w-3 h-3" aria-hidden="true" />
                                <span>{pack.workshopId ? 'Update Workshop' : 'Publish'}</span>
                              </button>
                            )}
                            {source === 'workshop' && pack.workshopId && capabilities.workshop && (
                              <button
                                type="button"
                                onClick={() =>
                                  void openSteamWorkshopOverlay({ workshopId: pack.workshopId })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#23333A] hover:bg-[#2C4048] border border-[#56B8B0]/35 text-[11px] text-[#BEEFF0] cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                <span>Steam</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                downloadJsonFile(`${pack.packId}.json`, exportModPackJson(pack))
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2E2720] hover:bg-[#3A3128] text-[11px] text-[#E6DAC8] cursor-pointer"
                            >
                              <Download className="w-3 h-3" aria-hidden="true" />
                              <span>Export</span>
                            </button>
                            <button
                              type="button"
                              data-testid={`uninstall-pack-${pack.packId}`}
                              onClick={() => void handleUninstallOrUnsubscribe(pack)}
                              className="p-1.5 rounded-lg text-[#C98977] hover:text-[#F5B4A3] hover:bg-[#35221C] cursor-pointer"
                              title={
                                source === 'workshop'
                                  ? `Unsubscribe ${pack.name}`
                                  : `Remove ${pack.name}`
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-[#C8BAA5]">{pack.description}</p>

                        {/* Gene Chips */}
                        <div className="flex flex-wrap gap-1.5">
                          {pack.loci.map((l) => (
                            <span
                              key={l.id}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#1A1511] border border-[#D8BC87]/20 text-[11px] text-[#EFE5D6]"
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0"
                                style={{
                                  background: `linear-gradient(135deg, ${l.palette1x.base} 50%, ${l.palette1x.patternPrimary} 50%)`,
                                }}
                              />
                              <span>{l.name}</span>
                              <span className="text-[10px] text-[#9E8F7B] capitalize">{l.mode}</span>
                              {l.isSynthesisOnly && (
                                <span className="text-[9px] text-[#E9C16E]">✦ synth</span>
                              )}
                            </span>
                          ))}
                        </div>

                        {pack.synthesisRecipes && pack.synthesisRecipes.length > 0 && (
                          <div className="text-[11px] text-[#B3A490] pt-1 border-t border-[#D8BC87]/12">
                            Synthesis:{' '}
                            {pack.synthesisRecipes
                              .map(
                                (r) =>
                                  `${r.ingredientA.locus} + ${r.ingredientB.locus} → ${r.name}`
                              )
                              .join(' · ')}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === 'workshop' && (
            <div className="space-y-4">
              {!capabilities.workshop ? (
                <div className="rounded-xl bg-[#241E18] border border-[#D8BC87]/25 p-6 text-center space-y-2">
                  <Globe className="w-7 h-7 text-[#9E8F7B] mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-[#EFE5D6]">
                    Steam Client Not Connected
                  </p>
                  <p className="text-xs text-[#A89A87] max-w-md mx-auto">
                    Launch Noodle Morphs while signed into Steam to browse, subscribe, sync, and
                    publish Community Gene Packs on Steam Workshop. You can still design, import,
                    and export JSON packs offline.
                  </p>
                </div>
              ) : (
                <>
                  {/* Top Workshop Sync & Overlay Action Bar */}
                  <div className="rounded-xl bg-[#1A292C] border border-[#56B8B0]/35 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-[#A6ECE3] flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Steam Workshop Community Gene Packs</span>
                      </div>
                      <p className="text-[11px] text-[#B8D2CF]">
                        Subscribed packs are validated safely (zero executable code) and load
                        automatically on launch.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={workshopSyncing}
                        data-testid="workshop-sync-btn"
                        onClick={() => void handleSyncWorkshop()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#56B8B0] hover:bg-[#6CCAC2] disabled:opacity-50 text-xs font-semibold text-[#102022] cursor-pointer"
                      >
                        {workshopSyncing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>Sync Subscribed</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void openSteamWorkshopOverlay()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#24373A] hover:bg-[#2E464A] border border-[#56B8B0]/35 text-[11px] font-medium text-[#D5F6F2] cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Open in Steam</span>
                      </button>
                    </div>
                  </div>

                  {/* Search & Sort Controls */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void loadWorkshopCatalog(workshopSort, workshopSearch);
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <div className="relative flex-1 min-w-[200px]">
                      <Search
                        className="w-3.5 h-3.5 text-[#9E8F7B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={workshopSearch}
                        onChange={(e) => setWorkshopSearch(e.target.value)}
                        placeholder="Search community gene packs…"
                        className="w-full rounded-lg bg-[#14110E] border border-[#D8BC87]/25 pl-8 pr-3 py-1.5 text-xs text-[#F7F1E5] placeholder:text-[#75685A] focus:outline-none focus:border-[#56B8B0]"
                      />
                    </div>
                    <select
                      aria-label="Sort Steam Workshop packs"
                      value={workshopSort}
                      onChange={(e) => {
                        const nextSort = e.target.value as WorkshopSortMode;
                        setWorkshopSort(nextSort);
                        void loadWorkshopCatalog(nextSort, workshopSearch);
                      }}
                      className="rounded-lg bg-[#14110E] border border-[#D8BC87]/25 px-2.5 py-1.5 text-xs text-[#F7F1E5] focus:outline-none focus:border-[#56B8B0]"
                    >
                      <option value="popular">Most Popular</option>
                      <option value="trend">Trending</option>
                      <option value="recent">Most Recent</option>
                      <option value="subscribed">Most Subscribed</option>
                    </select>
                    <button
                      type="submit"
                      disabled={workshopLoading}
                      className="px-3 py-1.5 rounded-lg bg-[#2D261F] hover:bg-[#3A3128] border border-[#D8BC87]/25 text-xs font-medium text-[#EFE5D6] cursor-pointer"
                    >
                      Search
                    </button>
                  </form>

                  {workshopError && (
                    <div className="rounded-xl bg-[#331D1A] border border-[#D97762]/45 p-3 text-xs text-[#F6B4A6] flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{workshopError}</span>
                    </div>
                  )}

                  {workshopLoading ? (
                    <div className="rounded-xl bg-[#241E18] border border-[#D8BC87]/18 p-10 text-center text-xs text-[#B3A490] flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[#7AE0D4]" aria-hidden="true" />
                      <span>Loading Steam Workshop catalog…</span>
                    </div>
                  ) : workshopItems.length === 0 ? (
                    <div className="rounded-xl bg-[#241E18] border border-[#D8BC87]/18 p-8 text-center space-y-2">
                      <p className="text-sm text-[#DFD3C2] font-medium">
                        No Workshop Gene Packs found yet.
                      </p>
                      <p className="text-xs text-[#9E8F7B]">
                        Be the first to share a creation! Design a pack in{' '}
                        <strong>Gene Studio</strong> and click <strong>Publish</strong> from the
                        Installed tab.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="text-[11px] text-[#9E8F7B]">
                        Showing {workshopItems.length} of {workshopTotal} Workshop{' '}
                        {workshopTotal === 1 ? 'pack' : 'packs'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {workshopItems.map((item) => {
                          const busy = workshopBusyId === item.workshopId;
                          return (
                            <article
                              key={item.workshopId}
                              className="rounded-xl bg-[#241E18] border border-[#D8BC87]/22 overflow-hidden flex flex-col"
                            >
                              {item.previewUrl && (
                                <div className="h-32 bg-[#14110E] border-b border-[#D8BC87]/15 overflow-hidden">
                                  <img
                                    src={item.previewUrl}
                                    alt={item.title}
                                    className="w-full h-full object-cover"
                                    loading="lazy"
                                  />
                                </div>
                              )}
                              <div className="p-3.5 flex-1 flex flex-col gap-2">
                                <div className="flex items-start justify-between gap-2">
                                  <h3 className="font-display text-sm font-semibold text-[#F7F1E5] leading-snug">
                                    {item.title}
                                  </h3>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void openSteamWorkshopOverlay({
                                        workshopId: item.workshopId,
                                      })
                                    }
                                    title="Open in Steam Overlay"
                                    className="p-1 rounded text-[#A89A87] hover:text-[#9EE8DE] cursor-pointer shrink-0"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                                <p className="text-[11px] text-[#B8AA97] line-clamp-2 flex-1">
                                  {item.description || 'Community Ball Python Gene Pack.'}
                                </p>
                                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#D8BC87]/12">
                                  <div className="flex items-center gap-3 text-[11px] text-[#9E8F7B]">
                                    <span className="inline-flex items-center gap-1">
                                      <ThumbsUp className="w-3 h-3" aria-hidden="true" />
                                      {item.upvotes}
                                    </span>
                                    <span className="inline-flex items-center gap-1">
                                      <Users className="w-3 h-3" aria-hidden="true" />
                                      {item.subscriptions}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleToggleWorkshopSubscription(item)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50 ${item.isSubscribed
                                      ? 'bg-[#253B38] hover:bg-[#3A2320] text-[#9EE8DE] hover:text-[#F5B4A3] border border-[#56B8B0]/45'
                                      : 'bg-[#56B8B0] hover:bg-[#6CCAC2] text-[#102022]'
                                      }`}
                                  >
                                    {busy ? (
                                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                                    ) : item.isSubscribed ? (
                                      <Check className="w-3 h-3" aria-hidden="true" />
                                    ) : (
                                      <Plus className="w-3 h-3" aria-hidden="true" />
                                    )}
                                    <span>{item.isSubscribed ? 'Subscribed' : 'Subscribe'}</span>
                                  </button>
                                </div>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'import' && (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleFileRead(file);
                }}
                className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${dragOver
                  ? 'border-[#56B8B0] bg-[#1C2E30]'
                  : 'border-[#D8BC87]/25 bg-[#231D17]'
                  }`}
              >
                <FileJson className="w-7 h-7 text-[#7AE0D4] mx-auto mb-2" aria-hidden="true" />
                <p className="text-xs sm:text-sm text-[#EFE5D6] font-medium">
                  Drop a Noodle Morphs Gene Pack <code>.json</code> file here
                </p>
                <p className="text-[11px] text-[#9E8F7B] mt-0.5 mb-3">
                  Schema-validated &amp; sandboxed (no JavaScript executed). Imported packs are marked read-only.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleFileRead(file);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#2F2720] hover:bg-[#3A3128] border border-[#D8BC87]/25 text-xs font-medium text-[#F5EFE4] cursor-pointer"
                >
                  Choose .json File
                </button>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="mod-json-paste" className="text-xs font-medium text-[#C8BAA5]">
                  Or paste Gene Pack JSON directly
                </label>
                <textarea
                  id="mod-json-paste"
                  data-testid="mod-json-textarea"
                  rows={8}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder='{"schemaVersion": 1, "packId": "my_pack", ...}'
                  className="w-full rounded-xl bg-[#14110E] border border-[#D8BC87]/25 p-3 font-mono-code text-[11px] text-[#EFE5D6] placeholder:text-[#6F6254] focus:outline-none focus:border-[#56B8B0]"
                />
              </div>

              {importErrors.length > 0 && (
                <div className="rounded-xl bg-[#331D1A] border border-[#D97762]/45 p-3 space-y-1">
                  <div className="text-xs font-semibold text-[#F6B4A6]">Validation Errors</div>
                  <ul className="list-disc pl-4 text-[11px] text-[#F2C7BE] space-y-0.5">
                    {importErrors.map((err, idx) => (
                      <li key={idx}>{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="mod-validate-import-btn"
                  disabled={importText.trim().length === 0}
                  onClick={() => handleImportJsonString(importText)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#56B8B0] hover:bg-[#6CCAC2] disabled:opacity-40 text-xs font-semibold text-[#102022] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Validate &amp; Install Pack</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'studio' && (
            <div className="space-y-4">
              {/* Editing Mode Banner */}
              {editingPackId && (
                <div className="rounded-xl bg-[#2E2417] border border-[#D9A754]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="text-[#F5DFB0]">
                    Editing local pack <code className="text-[#F7F1E5] font-semibold">{editingPackId}</code> — saving updates this pack in place.
                  </div>
                  <button
                    type="button"
                    onClick={resetStudioForNewPack}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#3D3122] hover:bg-[#4D3E2B] text-[11px] font-medium text-[#F5EFE4] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Start New Pack</span>
                  </button>
                </div>
              )}

              {/* Pack-Level Gene Selector Tabs (supports multi-gene local packs!) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {studioGenes.map((g, idx) => (
                    <button
                      key={`${g.id}-${idx}`}
                      type="button"
                      onClick={() => setActiveGeneIdx(idx)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer border transition-colors ${idx === activeGeneIdx
                        ? 'bg-[#33291E] border-[#D9A754]/65 text-[#F7F1E5]'
                        : 'bg-[#231D17] border-[#D8BC87]/18 text-[#B3A490] hover:text-[#F5EFE4]'
                        }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{
                          background: `linear-gradient(135deg, ${g.baseHex} 50%, ${g.patternHex} 50%)`,
                        }}
                      />
                      <span>{g.name.trim() || `Gene ${idx + 1}`}</span>
                    </button>
                  ))}
                  {studioGenes.length < 12 && (
                    <button
                      type="button"
                      data-testid="studio-add-gene-btn"
                      onClick={handleAddGeneToStudio}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1F2D2F] hover:bg-[#283B3E] border border-[#56B8B0]/35 text-xs font-medium text-[#BCEFE9] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      <span>Add Gene</span>
                    </button>
                  )}
                </div>

                {studioGenes.length > 1 && (
                  <button
                    type="button"
                    onClick={handleRemoveActiveGene}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[#E09B88] hover:bg-[#35221C] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Remove Gene</span>
                  </button>
                )}
              </div>

              {/* Stage Inspector Toggle (Final / Raw Field / Pigment / Scales) */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-[#B3A490] inline-flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#7AE0D4]" aria-hidden="true" />
                  <span>Preview Stage</span>
                </span>
                <div className="inline-flex rounded-lg bg-[#16120F] border border-[#D8BC87]/18 p-0.5 gap-0.5">
                  {STUDIO_DEBUG_STAGES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStudioDebugStage(st.id)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                        studioDebugStage === st.id
                          ? 'bg-[#56B8B0] text-[#102022] font-semibold'
                          : 'text-[#B3A490] hover:text-[#F5EFE4]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live 1x, 2x, and Stable Head Close-Up Preview */}
              <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_144px] gap-3">
                <div className="rounded-xl bg-[#241E18] border border-[#D8BC87]/22 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs gap-1">
                    <span className="font-semibold text-[#F7F1E5] truncate">
                      {activeGene.mode === 'recessive'
                        ? `Classic Normal (Het ${studioPreview1x.morphName})`
                        : studioPreview1x.morphName}
                    </span>
                    <span className="font-mono-code text-[10px] text-[#B3A490] shrink-0">
                      {activeGene.mode === 'recessive' ? 'Het 1×' : '1× Visual'}
                    </span>
                  </div>
                  <div className="flex justify-center">
                    <MiniSnakeCanvas
                      phenotype={activeGene.mode === 'recessive' ? wildTypePreview : studioPreview1x}
                      width={230}
                      height={94}
                      animate={false}
                      lazy={false}
                      debugStage={studioDebugStage}
                      enableMagnifier
                    />
                  </div>
                </div>

                <div className="rounded-xl bg-[#241E18] border border-[#D8BC87]/22 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs gap-1">
                    <span className="font-semibold text-[#F7F1E5] truncate">
                      {activeGene.mode === 'codominant'
                        ? studioPreview2x.morphName
                        : activeGene.mode === 'recessive'
                          ? studioPreview1x.morphName
                          : `${studioPreview1x.morphName} (Homozygous)`}
                    </span>
                    <span className="font-mono-code text-[10px] text-[#E4BE74] shrink-0">
                      {activeGene.mode === 'codominant'
                        ? 'Super 2×'
                        : activeGene.mode === 'recessive'
                          ? 'Visual 2×'
                          : '2×'}
                    </span>
                  </div>
                  <div className="flex justify-center">
                    <MiniSnakeCanvas
                      phenotype={activeGene.mode === 'codominant' ? studioPreview2x : studioPreview1x}
                      width={230}
                      height={94}
                      animate={false}
                      lazy={false}
                      debugStage={studioDebugStage}
                      enableMagnifier
                    />
                  </div>
                </div>

                {/* Stable Head Pattern Close-Up */}
                <div className="rounded-xl bg-[#241E18] border border-[#56B8B0]/35 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs gap-1">
                    <span className="font-semibold text-[#9EE8DE]">Head</span>
                    {activeGene.mode === 'codominant' && (
                      <div className="inline-flex rounded bg-[#18130F] p-0.5 text-[9px] font-mono-code">
                        <button
                          type="button"
                          onClick={() => setHeadPipDosage('1x')}
                          className={`px-1.5 py-0.5 rounded cursor-pointer ${headPipDosage === '1x'
                            ? 'bg-[#56B8B0] text-[#102022] font-semibold'
                            : 'text-[#B3A490]'
                            }`}
                        >
                          1×
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeadPipDosage('2x')}
                          className={`px-1.5 py-0.5 rounded cursor-pointer ${headPipDosage === '2x'
                            ? 'bg-[#D9A754] text-[#1C1610] font-semibold'
                            : 'text-[#B3A490]'
                            }`}
                        >
                          2×
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-center">
                    <HeadZoomPipCanvas
                      phenotype={
                        activeGene.mode === 'codominant' && headPipDosage === '2x'
                          ? studioPreview2x
                          : studioPreview1x
                      }
                      width={116}
                      height={94}
                    />
                  </div>
                </div>
              </div>

              {/* Pack & Gene Metadata Controls */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Pack Name</span>
                  <input
                    type="text"
                    value={studioPackName}
                    onChange={(e) => {
                      setStudioDirty(true);
                      setStudioPackName(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Author</span>
                  <input
                    type="text"
                    value={studioAuthor}
                    onChange={(e) => {
                      setStudioDirty(true);
                      setStudioAuthor(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Version</span>
                  <input
                    type="text"
                    value={studioVersion}
                    onChange={(e) => {
                      setStudioDirty(true);
                      setStudioVersion(e.target.value);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Gene Name</span>
                  <input
                    type="text"
                    data-testid="studio-gene-name"
                    value={activeGene.name}
                    onChange={(e) => updateActiveGene({ name: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Inheritance Mode</span>
                  <select
                    value={activeGene.mode}
                    onChange={(e) =>
                      updateActiveGene({ mode: e.target.value as InheritanceMode })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                  >
                    <option value="codominant">Codominant (1× + Super 2×)</option>
                    <option value="dominant">Dominant (1× Visual)</option>
                    <option value="recessive">Recessive (Het 1× / Vis 2×)</option>
                  </select>
                </label>
                {activeGene.mode === 'codominant' && (
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-[#B3A490]">Super (2×) Name</span>
                    <input
                      type="text"
                      value={activeGene.superName}
                      onChange={(e) => updateActiveGene({ superName: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                    />
                  </label>
                )}
              </div>

              {/* Distinct 1× Visual vs. 2× Super Color Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[#201B16] border border-[#56B8B0]/30 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#8BE3DA]">
                      <span className="px-1.5 py-0.5 rounded bg-[#1B3332] border border-[#56B8B0]/35">1×</span>
                      <span>Single-Copy Colors</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center gap-2 p-2 rounded-lg bg-[#16120E] border border-[#D8BC87]/18">
                      <input
                        type="color"
                        value={activeGene.baseHex}
                        onChange={(e) => updateActiveGene({ baseHex: e.target.value })}
                        className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#E6DAC8] truncate">1× Base</div>
                        <div className="font-mono-code text-[9px] text-[#9E8F7B]">{activeGene.baseHex}</div>
                      </div>
                    </label>
                    <label className="flex items-center gap-2 p-2 rounded-lg bg-[#16120E] border border-[#D8BC87]/18">
                      <input
                        type="color"
                        value={activeGene.patternHex}
                        onChange={(e) => updateActiveGene({ patternHex: e.target.value })}
                        className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#E6DAC8] truncate">1× Pattern</div>
                        <div className="font-mono-code text-[9px] text-[#9E8F7B]">{activeGene.patternHex}</div>
                      </div>
                    </label>
                  </div>
                </div>

                {activeGene.mode === 'codominant' && (
                  <div className="rounded-xl bg-[#211A28] border border-[#A97FE8]/40 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#DEC2FF]">
                        <span className="px-1.5 py-0.5 rounded bg-[#362449] border border-[#A97FE8]/45">✦ 2× SUPER</span>
                        <span>Super Form Colors</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex items-center gap-2 p-2 rounded-lg bg-[#17121C] border border-[#A97FE8]/25">
                        <input
                          type="color"
                          value={activeGene.superBaseHex}
                          onChange={(e) => updateActiveGene({ superBaseHex: e.target.value })}
                          className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] text-[#EFE6FA] truncate">2× Base</div>
                          <div className="font-mono-code text-[9px] text-[#B6A1CC]">{activeGene.superBaseHex}</div>
                        </div>
                      </label>
                      <label className="flex items-center gap-2 p-2 rounded-lg bg-[#17121C] border border-[#A97FE8]/25">
                        <input
                          type="color"
                          value={activeGene.superPatternHex}
                          onChange={(e) => updateActiveGene({ superPatternHex: e.target.value })}
                          className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] text-[#EFE6FA] truncate">2× Pattern</div>
                          <div className="font-mono-code text-[9px] text-[#B6A1CC]">{activeGene.superPatternHex}</div>
                        </div>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Multi-Color Field Splits (Up to 4 Colors) */}
              <div className="rounded-xl bg-[#1A1511] border border-[#D8BC87]/18 p-3 space-y-2.5 text-xs">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E8F7B]">
                  Multi-Color Field Splits (Up to 4 Colors)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                  <EditableSlider
                    label="Pattern Split (0 = off, 0.5 = half)"
                    value={activeGene.paramOverrides.patternSplitThreshold ?? 0.0}
                    min={0.0}
                    max={1.0}
                    step={0.02}
                    compact
                    onChange={(next) =>
                      updateActiveGene({
                        paramOverrides: { ...activeGene.paramOverrides, patternSplitThreshold: next },
                      })
                    }
                  />
                  <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[#14110E] border border-[#D8BC87]/18">
                    <input
                      type="color"
                      value={activeGene.accentHex}
                      onChange={(e) => updateActiveGene({ accentHex: e.target.value })}
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#E6DAC8] truncate">3rd Color (Pattern Core)</div>
                      <div className="font-mono-code text-[9px] text-[#9E8F7B]">{activeGene.accentHex}</div>
                    </div>
                  </label>

                  <EditableSlider
                    label="Base Split (0 = off, 0.5 = half)"
                    value={activeGene.paramOverrides.baseSplitThreshold ?? 0.0}
                    min={0.0}
                    max={1.0}
                    step={0.02}
                    compact
                    onChange={(next) =>
                      updateActiveGene({
                        paramOverrides: { ...activeGene.paramOverrides, baseSplitThreshold: next },
                      })
                    }
                  />
                  <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[#14110E] border border-[#D8BC87]/18">
                    <input
                      type="color"
                      value={activeGene.baseAccentHex}
                      onChange={(e) => updateActiveGene({ baseAccentHex: e.target.value })}
                      className="w-7 h-7 rounded cursor-pointer bg-transparent border-0 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#E6DAC8] truncate">4th Color (Base Core)</div>
                      <div className="font-mono-code text-[9px] text-[#9E8F7B]">{activeGene.baseAccentHex}</div>
                    </div>
                  </label>
                </div>
              </div>

              {/* Dermal Chromatophore (DCU) Color Handlers */}
              <div className="rounded-xl bg-[#1A1511] border border-[#D8BC87]/18 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9E8F7B]">
                    Dermal Chromatophore (DCU) Handlers
                  </span>
                  {activeGene.dcuFilter && (
                    <button
                      type="button"
                      onClick={() => updateActiveGene({ dcuFilter: undefined })}
                      className="text-[10px] text-[#E0A490] hover:text-[#F8C8B8] cursor-pointer"
                    >
                      Reset DCU
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <EditableSlider
                    label="Melanin (black, brown) Scale"
                    value={activeGene.dcuFilter?.melaninScale ?? 1.0}
                    min={0}
                    max={2.0}
                    step={0.05}
                    compact
                    onChange={(next) =>
                      updateActiveGene({
                        dcuFilter: { ...(activeGene.dcuFilter ?? {}), melaninScale: next },
                      })
                    }
                  />
                  <EditableSlider
                    label="Xanthophore (yellow, gold) Scale"
                    value={activeGene.dcuFilter?.xanthoScale ?? 1.0}
                    min={0}
                    max={2.0}
                    step={0.05}
                    compact
                    onChange={(next) =>
                      updateActiveGene({
                        dcuFilter: { ...(activeGene.dcuFilter ?? {}), xanthoScale: next },
                      })
                    }
                  />
                  <EditableSlider
                    label="Erythrophore (red, orange) Scale"
                    value={activeGene.dcuFilter?.erythroScale ?? 1.0}
                    min={0}
                    max={2.0}
                    step={0.05}
                    compact
                    onChange={(next) =>
                      updateActiveGene({
                        dcuFilter: { ...(activeGene.dcuFilter ?? {}), erythroScale: next },
                      })
                    }
                  />
                  <EditableSlider
                    label="Iridophore (blue, cyan, violet) Scale"
                    value={activeGene.dcuFilter?.iridoScale ?? 1.0}
                    min={0}
                    max={2.0}
                    step={0.05}
                    compact
                    onChange={(next) =>
                      updateActiveGene({
                        dcuFilter: { ...(activeGene.dcuFilter ?? {}), iridoScale: next },
                      })
                    }
                  />
                  <EditableSlider
                    label="Leucophore (white, brightness) Lift"
                    value={activeGene.dcuFilter?.leucoLift ?? 0.0}
                    min={-0.5}
                    max={0.6}
                    step={0.02}
                    compact
                    onChange={(next) =>
                      updateActiveGene({
                        dcuFilter: { ...(activeGene.dcuFilter ?? {}), leucoLift: next },
                      })
                    }
                  />
                </div>
              </div>

              {/* Field Primitive, Op, & Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Pattern Field Primitive</span>
                  <select
                    value={activeGene.field}
                    onChange={(e) =>
                      updateActiveGene({ field: e.target.value as SkinFieldPrimitiveId })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                  >
                    {STUDIO_PRIMITIVES.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Blend Operator</span>
                  <select
                    value={activeGene.op}
                    onChange={(e) =>
                      updateActiveGene({ op: e.target.value as FieldOperation })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[#F5EFE4]"
                  >
                    {STUDIO_OPS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#B3A490]">Field Strength</span>
                    <span className="font-mono-code text-[#DFC086]">{activeGene.strength.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.1}
                    step={0.05}
                    value={activeGene.strength}
                    onChange={(e) => updateActiveGene({ strength: parseFloat(e.target.value) })}
                    className="w-full accent-[#56B8B0]"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#B3A490]">Body Opacity</span>
                    <span className="font-mono-code text-[#DFC086]">{activeGene.opacity.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1}
                    step={0.02}
                    value={activeGene.opacity}
                    onChange={(e) => updateActiveGene({ opacity: parseFloat(e.target.value) })}
                    className="w-full accent-[#56B8B0]"
                  />
                </label>
                <label className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[#B3A490]">Pattern Frequency</span>
                    <span className="font-mono-code text-[#DFC086]">{activeGene.freq.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.6}
                    max={2.2}
                    step={0.05}
                    value={activeGene.freq}
                    onChange={(e) => updateActiveGene({ freq: parseFloat(e.target.value) })}
                    className="w-full accent-[#56B8B0]"
                  />
                </label>

                <div className="flex items-end">
                  <input
                    ref={textureInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleUploadPngMask(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => textureInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#26201A] hover:bg-[#322A22] border border-[#D8BC87]/25 text-xs text-[#E6DAC8] cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#7AE0D4]" aria-hidden="true" />
                    <span className="truncate">
                      {activeGene.textureLabel
                        ? `Body Mask: ${activeGene.textureLabel}`
                        : 'Optional Body Mask PNG (64×16)'}
                    </span>
                  </button>
                </div>

                {/* Head Pattern Motif & Optional Head Mask PNG */}
                <label className="space-y-1">
                  <span className="text-[#B3A490]">Head Pattern Style</span>
                  <select
                    value={activeGene.headMotif}
                    onChange={(e) =>
                      updateActiveGene({ headMotif: e.target.value as PatternMotif | 'auto' })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#56B8B0]/35 text-[#F5EFE4]"
                  >
                    {STUDIO_HEAD_MOTIFS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex items-end gap-1.5">
                  <input
                    ref={headTextureInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleUploadHeadPngMask(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => headTextureInputRef.current?.click()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#26201A] hover:bg-[#322A22] border border-[#56B8B0]/35 text-xs text-[#E6DAC8] cursor-pointer min-w-0"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#7AE0D4] shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {activeGene.headTextureLabel
                        ? `Head Mask: ${activeGene.headTextureLabel}`
                        : 'Optional Head Mask PNG (24×16)'}
                    </span>
                  </button>
                  {activeGene.headTexture && (
                    <button
                      type="button"
                      title="Clear custom head mask"
                      onClick={() =>
                        updateActiveGene({
                          headTextureKey: null,
                          headTexture: null,
                          headTextureLabel: null,
                        })
                      }
                      className="px-2 py-1.5 rounded-lg bg-[#331D1A] hover:bg-[#462622] border border-[#D97762]/45 text-[11px] text-[#F6B4A6] cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Math & Field Tuning Sliders (Continuous SkinFieldParams — matches Dev Gene Editor) */}
              <div className="rounded-xl bg-[#1A1511] border border-[#D8BC87]/18 overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setMathTuningOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-[#221C16] hover:bg-[#2A221B] text-xs font-semibold text-[#E8D5B0] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#D9A754]" aria-hidden="true" />
                    <span>Math &amp; Field Tuning (Shape, Dorsal, Peak Inversion, Bleeding, Speckling)</span>
                  </span>
                  {mathTuningOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#B3A490]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#B3A490]" aria-hidden="true" />
                  )}
                </button>
                {mathTuningOpen && (
                  <div className="p-3 space-y-3">
                    {STUDIO_MATH_GROUPS.map((group) => (
                      <div
                        key={group.title}
                        className="rounded-lg bg-[#16120E] border border-[#D8BC87]/14 p-2.5 space-y-2"
                      >
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9E8F7B]">
                          {group.title}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {group.sliders.map((s) => {
                            const val = activeGene.paramOverrides[s.key] ?? s.defaultVal;
                            return (
                              <EditableSlider
                                key={s.key}
                                label={s.label}
                                value={val}
                                min={s.min}
                                max={s.max}
                                step={s.step}
                                decimals={
                                  s.key === 'peakInvertFeather' || s.key === 'edgeSoftness' ? 3 : undefined
                                }
                                compact
                                accentClass="accent-[#D9A754]"
                                onChange={(next) =>
                                  updateActiveGene({
                                    paramOverrides: {
                                      ...activeGene.paramOverrides,
                                      [s.key]: next,
                                    },
                                  })
                                }
                              />
                            );
                          })}
                        </div>
                        {group.title.startsWith('Dorsal') && (
                          <div className="pt-1">
                            <label className="inline-flex items-center gap-2 text-[11px] text-[#B3A490]">
                              <span>Dorsal Region</span>
                              <select
                                value={activeGene.paramOverrides.dorsalBiasRegion ?? 'all'}
                                onChange={(e) =>
                                  updateActiveGene({
                                    paramOverrides: {
                                      ...activeGene.paramOverrides,
                                      dorsalBiasRegion: e.target.value as DorsalBiasRegion,
                                    },
                                  })
                                }
                                className="px-2 py-1 rounded bg-[#14110E] border border-[#D8BC87]/25 text-[11px] text-[#F5EFE4]"
                              >
                                <option value="all">All Spine</option>
                                <option value="head">Head / Neck</option>
                                <option value="central">Central Body</option>
                                <option value="tail">Tail</option>
                              </select>
                            </label>
                          </div>
                        )}
                        {group.title.startsWith('Surface') && (() => {
                          const rawSc = activeGene.speckleColor || 'primary';
                          const isCustomHex = rawSc.startsWith('#');
                          const selectVal = isCustomHex ? 'custom' : rawSc;
                          return (
                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              <label className="flex-1 min-w-[180px] space-y-1">
                                <span className="text-[11px] text-[#B3A490]">Speckle Color</span>
                                <select
                                  value={selectVal}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateActiveGene({
                                      speckleColor: val === 'custom' ? (isCustomHex ? rawSc : '#1C1513') : val,
                                    });
                                  }}
                                  className="w-full px-2 py-1 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 text-[11px] text-[#F5EFE4]"
                                >
                                  <option value="primary">Pattern Color</option>
                                  <option value="base">Base Color</option>
                                  <option value="secondary">Secondary / Blush</option>
                                  <option value="accent">3rd Color (Pattern Core)</option>
                                  <option value="baseAccent">4th Color (Base Core)</option>
                                  <option value="outline">Outline</option>
                                  <option value="custom">Custom Color...</option>
                                </select>
                              </label>
                              {isCustomHex && (
                                <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#14110E] border border-[#D8BC87]/25 mt-4">
                                  <input
                                    type="color"
                                    value={rawSc}
                                    onChange={(e) => updateActiveGene({ speckleColor: e.target.value })}
                                    className="w-6 h-6 rounded cursor-pointer bg-transparent border-0 shrink-0"
                                  />
                                  <span className="font-mono-code text-[10px] text-[#E6DAC8]">{rawSc}</span>
                                </label>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    ))}
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => updateActiveGene({ paramOverrides: { coverage: 0.44 } })}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#2B241D] hover:bg-[#382F26] text-[10px] text-[#D8CEBE] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Reset Math Defaults</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Optional: Extra Composable Math Field Layers (Stack up to 3 math layers per gene) */}
              <div className="rounded-xl bg-[#1A1511] border border-[#D8BC87]/18 p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#E8D5B0]">
                    <Layers className="w-3.5 h-3.5 text-[#7AE0D4]" aria-hidden="true" />
                    <span>Optional · Composable Math Layers ({1 + activeGene.extraLayers.length}/3)</span>
                  </span>
                  {activeGene.extraLayers.length < 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveGene({
                          extraLayers: [
                            ...activeGene.extraLayers,
                            {
                              field: 'water_caustics',
                              operation: 'modulate',
                              strength: 0.45,
                              frequency: 1.0,
                            },
                          ],
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#24373A] hover:bg-[#2E464A] border border-[#56B8B0]/35 text-[11px] text-[#BCEFE9] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      <span>Add Math Layer</span>
                    </button>
                  )}
                </div>

                {activeGene.extraLayers.length === 0 ? (
                  <p className="text-[11px] text-[#9E8F7B]">
                    Stack a 2nd or 3rd pure-math field (e.g. <code>modulate</code> with waves or <code>warp</code> with caustics) to build complex patterns that mix cleanly with every gene.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {activeGene.extraLayers.map((layer, lIdx) => {
                      const updateLayer = (patch: Partial<ModFieldLayerSpec>) => {
                        const next = activeGene.extraLayers.map((item, i) =>
                          i === lIdx ? { ...item, ...patch } : item
                        );
                        updateActiveGene({ extraLayers: next });
                      };
                      return (
                        <div
                          key={lIdx}
                          className="rounded-lg bg-[#241E18] border border-[#D8BC87]/18 p-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-code text-[10px] text-[#7AE0D4]">
                              Layer {lIdx + 2}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateActiveGene({
                                  extraLayers: activeGene.extraLayers.filter((_, i) => i !== lIdx),
                                })
                              }
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] text-[#E09B88] hover:bg-[#35221C] cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              <span>Remove</span>
                            </button>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <select
                              value={layer.field}
                              onChange={(e) =>
                                updateLayer({ field: e.target.value as SkinFieldPrimitiveId })
                              }
                              className="px-2 py-1 rounded bg-[#14110E] border border-[#D8BC87]/25 text-[11px] text-[#F5EFE4]"
                            >
                              {STUDIO_PRIMITIVES.filter((p) => p.id !== 'custom_map').map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.label}
                                </option>
                              ))}
                            </select>
                            <select
                              value={layer.operation}
                              onChange={(e) =>
                                updateLayer({ operation: e.target.value as FieldOperation })
                              }
                              className="px-2 py-1 rounded bg-[#14110E] border border-[#D8BC87]/25 text-[11px] text-[#F5EFE4]"
                            >
                              {STUDIO_OPS.map((op) => (
                                <option key={op} value={op}>
                                  {op}
                                </option>
                              ))}
                            </select>
                            <label className="space-y-0.5">
                              <div className="flex justify-between text-[10px]">
                                <span className="text-[#B3A490]">Str</span>
                                <span className="font-mono-code text-[#DFC086]">
                                  {layer.strength.toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.05}
                                max={1.2}
                                step={0.05}
                                value={layer.strength}
                                onChange={(e) => updateLayer({ strength: parseFloat(e.target.value) })}
                                className="w-full accent-[#56B8B0]"
                              />
                            </label>
                            <label className="space-y-0.5">
                              <div className="flex justify-between text-[10px]">
                                <span className="text-[#B3A490]">Freq</span>
                                <span className="font-mono-code text-[#DFC086]">
                                  {(layer.frequency ?? 1).toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.5}
                                max={2.4}
                                step={0.05}
                                value={layer.frequency ?? 1}
                                onChange={(e) => updateLayer({ frequency: parseFloat(e.target.value) })}
                                className="w-full accent-[#56B8B0]"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Live Cross-Test Strip (Preview your draft gene crossed with 7 core morphs) */}
              <div className="rounded-xl bg-[#1A1511] border border-[#56B8B0]/25 overflow-hidden text-xs">
                <button
                  type="button"
                  onClick={() => setCrossTestOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-[#1B2627] hover:bg-[#223132] text-xs font-semibold text-[#9EE8DE] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <FlaskConical className="w-3.5 h-3.5 text-[#7AE0D4]" aria-hidden="true" />
                    <span>Live Cross-Test Strip (Mojave, Pastel, Axanthic, Albino, Milk Band, Clown, Piebald, Lava)</span>
                  </span>
                  {crossTestOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#9EE8DE]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#9EE8DE]" aria-hidden="true" />
                  )}
                </button>
                {crossTestOpen && (
                  <div className="p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {crossTestPreviews.map((item) => (
                      <div
                        key={item.label}
                        className="rounded-lg bg-[#241E18] border border-[#D8BC87]/18 p-2 space-y-1 flex flex-col items-center"
                      >
                        <span className="text-[10px] font-semibold text-[#E8D5B0] truncate w-full text-center">
                          {item.label}
                        </span>
                        <MiniSnakeCanvas
                          phenotype={item.phenotype}
                          width={148}
                          height={58}
                          animate={false}
                          lazy={false}
                          debugStage={studioDebugStage}
                          enableMagnifier
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#D8BC87]/15">
                <button
                  type="button"
                  onClick={() =>
                    downloadJsonFile(
                      `${studioPackDraft.packId}.json`,
                      exportModPackJson(studioPackDraft)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2B241D] hover:bg-[#382F26] text-xs font-medium text-[#E6DAC8] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Export Workshop JSON</span>
                </button>
                <button
                  type="button"
                  data-testid="studio-save-simulate-btn"
                  onClick={() => handleSaveStudioPack(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D3234] hover:bg-[#254043] border border-[#56B8B0]/45 text-xs font-semibold text-[#A6ECE3] cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save &amp; Simulate</span>
                </button>
                <button
                  type="button"
                  data-testid="studio-install-pack-btn"
                  onClick={() => handleSaveStudioPack(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#56B8B0] hover:bg-[#6CCAC2] text-xs font-semibold text-[#102022] cursor-pointer"
                >
                  {editingPackId ? (
                    <>
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Save Changes</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Install Pack Locally</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
