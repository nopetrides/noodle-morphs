/**
 * Single configurable source of truth for Ball Python body proportions and
 * length-dependent simulation/rendering metrics.
 *
 * Changing `lengthToWidthRatio`, `segmentCount`, or `terrariumBaseRadius`
 * automatically rescales terrarium spines, collection/breeding previews,
 * longitudinal pattern & scale density, skin texture widths, slither wave
 * frequency, compact S-coil cycles, and periscope neck anchors.
 */

export interface SnakeAnatomyConfig {
  /** Target total body arc-length divided by maximum mid-body diameter (2 * baseRadius). */
  lengthToWidthRatio: number;
  /** Unified spine segment count shared by terrarium, collection cards, and breeding previews. */
  segmentCount: number;
  /** Reference mid-body base radius in 1280x720 virtual terrarium units. */
  terrariumBaseRadius: number;
}

export interface DerivedSnakeAnatomyMetrics {
  config: SnakeAnatomyConfig;
  /** Reference terrarium segment spacing that produces exact `lengthToWidthRatio`. */
  terrariumSegmentLength: number;
  /** Longitudinal pattern frequency multiplier calibrated to `lengthToWidthRatio`. */
  longitudinalPatternDensity: number;
  /** Overlapping dorsal scale row count along the spine. */
  dorsalScaleRows: number;
  /** Longitudinal speckle noise frequency. */
  speckleFrequencyU: number;
  /** Longitudinal flank-flame noise frequency. */
  flameNoiseFrequencyU: number;
  /** Longitudinal denim top-stitch dash frequency. */
  denimDashFrequencyU: number;
  /** Longitudinal denim pocket-arc repeat frequency. */
  denimPocketFrequencyU: number;
  /** Longitudinal calico spray-grain noise frequency. */
  calicoSprayGrainU: number;
  /** High-resolution skin texture width (px) for terrarium and large previews. */
  highResSkinWidth: number;
  /** Compact skin texture width (px) for collection cards and thumbnails. */
  miniSkinWidth: number;
  /** Slither phase rate per unit speed so open-S waves stay proportional to body length. */
  slitherPhaseRate: number;
  /** Planted shoulder node index for periscoping (nodes >= index stay stationary). */
  periscopeAnchorIndex: number;
  /** Maximum preview card base radius (px). */
  previewMaxBaseRadius: number;
  /** Preview card height-to-radius scaling factor. */
  previewHeightRadiusFactor: number;
  /** Preview card width-to-radius scaling factor. */
  previewWidthRadiusFactor: number;
}

export const DEFAULT_SNAKE_ANATOMY_CONFIG: Readonly<SnakeAnatomyConfig> = Object.freeze({
  lengthToWidthRatio: 9.0,
  segmentCount: 26,
  terrariumBaseRadius: 15.0,
});

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

let activeConfig: SnakeAnatomyConfig = { ...DEFAULT_SNAKE_ANATOMY_CONFIG };
let cachedMetrics: DerivedSnakeAnatomyMetrics | null = null;

export function computeDerivedSnakeAnatomyMetrics(
  cfg: SnakeAnatomyConfig
): DerivedSnakeAnatomyMetrics {
  const ratio = cfg.lengthToWidthRatio;
  const segCount = cfg.segmentCount;
  const baseRad = cfg.terrariumBaseRadius;

  return {
    config: { ...cfg },
    terrariumSegmentLength: (ratio * 2 * baseRad) / Math.max(1, segCount - 1),
    longitudinalPatternDensity: clampNum(ratio / 8.3333, 0.8, 2.0),
    dorsalScaleRows: Math.max(32, Math.round(ratio * 5.3333)),
    speckleFrequencyU: Math.max(36, Math.round(ratio * 5.78)),
    flameNoiseFrequencyU: Math.max(10, Math.round(ratio * 1.67)),
    denimDashFrequencyU: Math.max(48, Math.round(ratio * 7.78)),
    denimPocketFrequencyU: Number((ratio * 0.622).toFixed(2)),
    calicoSprayGrainU: Math.max(54, Math.round(ratio * 8.67)),
    highResSkinWidth: clampNum(Math.round((ratio * 32) / 16) * 16, 224, 384),
    miniSkinWidth: clampNum(Math.round((ratio * 23) / 16) * 16, 160, 256),
    slitherPhaseRate: clampNum(0.306 / ratio, 0.018, 0.052),
    periscopeAnchorIndex: clampNum(Math.floor(segCount * 0.31), 5, Math.max(5, segCount - 6)),
    previewMaxBaseRadius: clampNum(12.2 - ratio * 0.289, 7.2, 10.5),
    previewHeightRadiusFactor: clampNum(0.118 - ratio * 0.00289, 0.072, 0.1),
    previewWidthRadiusFactor: clampNum(0.059 - ratio * 0.00144, 0.034, 0.052),
  };
}

export function getSnakeAnatomyConfig(): Readonly<SnakeAnatomyConfig> {
  return activeConfig;
}

export function getDerivedSnakeAnatomyMetrics(): DerivedSnakeAnatomyMetrics {
  if (!cachedMetrics) {
    cachedMetrics = computeDerivedSnakeAnatomyMetrics(activeConfig);
  }
  return cachedMetrics;
}

export function setSnakeAnatomyConfig(
  partial: Partial<SnakeAnatomyConfig>
): Readonly<SnakeAnatomyConfig> {
  activeConfig = {
    lengthToWidthRatio:
      typeof partial.lengthToWidthRatio === 'number' && Number.isFinite(partial.lengthToWidthRatio)
        ? clampNum(partial.lengthToWidthRatio, 6.0, 18.0)
        : activeConfig.lengthToWidthRatio,
    segmentCount:
      typeof partial.segmentCount === 'number' && Number.isFinite(partial.segmentCount)
        ? Math.round(clampNum(partial.segmentCount, 16, 48))
        : activeConfig.segmentCount,
    terrariumBaseRadius:
      typeof partial.terrariumBaseRadius === 'number' && Number.isFinite(partial.terrariumBaseRadius)
        ? clampNum(partial.terrariumBaseRadius, 10.0, 22.0)
        : activeConfig.terrariumBaseRadius,
  };
  cachedMetrics = null;
  return activeConfig;
}

export function resetSnakeAnatomyConfig(): Readonly<SnakeAnatomyConfig> {
  activeConfig = { ...DEFAULT_SNAKE_ANATOMY_CONFIG };
  cachedMetrics = null;
  return activeConfig;
}
