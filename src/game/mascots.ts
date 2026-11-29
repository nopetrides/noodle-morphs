import { createDefaultSkinFieldParams, SKIN_GENERATOR_VERSION } from './skinField';
import type { SnakePhenotype } from './types';

/**
 * Custom procedural mascot snake phenotypes rendered natively by the game's
 * Canvas2D skin engine (`renderProceduralSnake`), replacing static AI raster images.
 */

export type ShopMascotId = 'jean_pool' | 'hiss_depot';

/**
 * The Jean Pool Mascot — "Indigo Denim" custom ball python gene:
 * Stonewashed blue-jean twill weave with deep indigo seam flanks and copper-gold top-stitching.
 */
export const JEAN_POOL_MASCOT_PHENOTYPE: SnakePhenotype = {
  morphKey: 'mascot:jean_pool_denim',
  morphName: 'Blue Jean Denim',
  visualGenes: ['Blue Jean'],
  hetGenes: [],
  rarity: 'legendary',
  isUpsideDown: false,
  isCustomMorph: true,
  lineageVigor: 100,
  lineageNote: 'The Jean Pool shop mascot — woven indigo denim pattern with copper top-stitching.',
  behavior: 'curious_periscoper',
  behaviorLabel: 'Curious Periscoper',
  healthPredisposition: 'Healthy & Thriving',
  palette: {
    base: '#4C76A8',
    patternPrimary: '#1F395C',
    patternSecondary: '#7BA6D6',
    accentColor: '#E8A849',
    mottleColorA: '#2D4E7A',
    mottleColorB: '#6590C2',
    mottleStrength: 0.36,
    belly: '#DCE6F2',
    headBlush: '#89B4E2',
    outline: '#101E33',
    eyeIris: '#E5B24C',
    eyePupil: '#14110D',
    isLeucistic: false,
    isAlbino: false,
    isPiebald: false,
  },
  patternRule: {
    motif: 'banded',
    weight: 'blushed',
    modifier: 'faded',
    formula: 'Blue Jean Denim (Custom Mascot Gene)',
    glyph: '==:==:==',
    frequency: 1.05,
    variationSeed: 0.42,
    isCustomPattern: true,
  },
  skinSpec: {
    generatorVersion: SKIN_GENERATOR_VERSION,
    params: {
      ...createDefaultSkinFieldParams(),
      coverage: 0.56,
      frequency: 1.05,
      aspectRatio: 1.0,
      warpStrength: 0.1,
      dorsalBias: -0.15,
      symmetry: 0.85,
      eyeCount: 0,
      eyeStrength: 0,
      edgeSoftness: 0.14,
      blush: 0.42,
      flankFlame: 0.12,
      calicoRise: 0,
      piebaldAmount: 0,
      speckleAmount: 0.08,
      accentBandStrength: 0.95,
      scaleRelief: 0.36,
    },
    contributions: [
      {
        field: 'denim_twill',
        operation: 'blend',
        strength: 0.95,
        frequency: 1.0,
      },
    ],
  },
  tags: ['Color', 'Pattern', 'Custom'],
};

/**
 * The Hiss Depot Mascot — "Orange Apron Piebald" custom ball python gene:
 * Crisp snow-white Piebald patches framing vivid hardware-orange apron saddles and dark strap trim.
 */
export const HISS_DEPOT_MASCOT_PHENOTYPE: SnakePhenotype = {
  morphKey: 'mascot:hiss_depot_apron_pied',
  morphName: 'Orange Apron Piebald',
  visualGenes: ['Orange Apron', 'Piebald'],
  hetGenes: [],
  rarity: 'legendary',
  isUpsideDown: false,
  isCustomMorph: true,
  lineageVigor: 100,
  lineageNote: 'The Hiss Depot shop mascot — vivid hardware-orange apron saddles on snow-white Piebald.',
  behavior: 'basking_lounger',
  behaviorLabel: 'Basking Lounger',
  healthPredisposition: 'Healthy & Thriving',
  palette: {
    base: '#F26B16',
    patternPrimary: '#BF4408',
    patternSecondary: '#FFA447',
    accentColor: '#FAF5EC',
    mottleColorA: '#E85D0E',
    mottleColorB: '#FF8629',
    mottleStrength: 0.22,
    belly: '#FCF9F3',
    headBlush: '#FFA84D',
    outline: '#3A1D0D',
    eyeIris: '#E8A23C',
    eyePupil: '#14100C',
    isLeucistic: false,
    isAlbino: false,
    isPiebald: true,
  },
  patternRule: {
    motif: 'banded',
    weight: 'blushed',
    modifier: 'patched',
    formula: 'Orange Apron Piebald (Custom Mascot Gene)',
    glyph: '[]__[]__',
    frequency: 0.72,
    variationSeed: 0.27,
    isCustomPattern: true,
  },
  skinSpec: {
    generatorVersion: SKIN_GENERATOR_VERSION,
    params: {
      ...createDefaultSkinFieldParams(),
      coverage: 0.26,
      frequency: 0.72,
      aspectRatio: 1.2,
      warpStrength: 0.14,
      dorsalBias: 0.32,
      symmetry: 0.78,
      eyeCount: 0,
      eyeStrength: 0,
      edgeSoftness: 0.08,
      blush: 0.42,
      flankFlame: 0.2,
      calicoRise: 0,
      piebaldAmount: 0.54,
      speckleAmount: 0,
      accentBandStrength: 0,
      scaleRelief: 0.4,
    },
    contributions: [
      {
        field: 'stripe_tracks',
        operation: 'blend',
        strength: 0.55,
        frequency: 0.85,
      },
      {
        field: 'transverse_waves',
        operation: 'smoothUnion',
        strength: 0.35,
        frequency: 0.75,
      },
    ],
  },
  tags: ['Color', 'Pattern', 'High-White', 'Custom'],
};

export function getShopMascotPhenotype(mascot: ShopMascotId): SnakePhenotype {
  return mascot === 'jean_pool' ? JEAN_POOL_MASCOT_PHENOTYPE : HISS_DEPOT_MASCOT_PHENOTYPE;
}
