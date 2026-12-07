import { useEffect, useRef, useState } from 'react';
import { getFrameRateSnapshot, subscribeFrameRate, subscribeFrameTick } from '../game/frameClock';
import { terminateIdleSkinWorkers } from '../game/renderScheduler';
import {
  computeEffectiveCanvasDpr,
  computeTerrariumViewport,
  DEFAULT_RENDER_SETTINGS,
  getRenderQualityProfile,
  type RenderSettings,
} from '../game/renderSettings';
import { globalSkinCache } from '../game/skinCache';
import { getDerivedSnakeAnatomyMetrics } from '../game/snakeAnatomyConfig';
import { renderProceduralSnake } from '../game/snakeRenderer';
import {
  applySpineGirthScale,
  computeVigorGirthScale,
  createSpine,
  hitTestSpine,
  stepSpine,
} from '../game/spine';
import { createSubstrateWarper, type SubstrateWarper } from '../game/substrateWarp';
import {
  buildPropWarpCapsules,
  findPropByAffordance,
  type PropWarpCapsule,
  renderDynamicTerrariumProps,
  renderStaticTerrariumProps,
} from '../game/terrariumProps';
import {
  buildTerrariumLightingStyles,
  getTerrariumSettings,
  renderProceduralTerrariumWalls,
  renderProceduralWoodChips,
  subscribeTerrariumSettings,
  type TerrariumSettings,
} from '../game/terrariumTheme';
import type { GamePhase, SnakeEntity, SnakeMotionMode, SnakeSpine } from '../game/types';
import { recordTerrariumFrame } from '../platform/desktopBridge';

interface SimSnake {
  id: string;
  spine: SnakeSpine;
  targetX: number;
  targetY: number;
  retargetTimer: number;
  isResting: boolean;
  /** Target belly-roll state (0 = dorsal-up, 1 = belly-up rest nap for Spider) */
  bellyRollTarget: 0 | 1;
  /** Animated cylindrical roll progress in [0, 1] */
  bellyRoll: number;
  /** Flank side the belly rolls in from (-1 or +1) */
  bellyRollDir: -1 | 1;
  motionMode: SnakeMotionMode;
  highlightPulse: number;
  speedBase: number;
  lastGirthScale: number;
}

type ParticleKind = 'heart' | 'ripple' | 'mist' | 'mote' | 'sparkle';

interface Particle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
}

interface TerrariumCanvasProps {
  snakes: SnakeEntity[];
  selectedSnakeId: string | null;
  phase: GamePhase;
  heatLampOn: boolean;
  isOccluded: boolean;
  mistTriggerCount: number;
  renderSettings?: RenderSettings;
  onSelectSnake: (snakeId: string | null, wasPetted: boolean) => void;
  onTapSubstrate: () => void;
}

const PARTICLE_POOL_SIZE = 120;

export function TerrariumCanvas({
  snakes,
  selectedSnakeId,
  phase,
  heatLampOn,
  isOccluded,
  mistTriggerCount,
  renderSettings = DEFAULT_RENDER_SETTINGS,
  onSelectSnake,
  onTapSubstrate,
}: TerrariumCanvasProps) {
  const warpCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [terrariumSettings, setTerrariumSettingsState] = useState<TerrariumSettings>(() =>
    getTerrariumSettings()
  );
  const [terrariumReady, setTerrariumReady] = useState(false);
  const readySignaledRef = useRef(false);
  const terrariumSettingsRef = useRef<TerrariumSettings>(terrariumSettings);
  terrariumSettingsRef.current = terrariumSettings;
  const markStaticDirtyRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return subscribeTerrariumSettings(() => {
      const next = getTerrariumSettings();
      terrariumSettingsRef.current = next;
      setTerrariumSettingsState(next);
      markStaticDirtyRef.current?.();
      wakeLoopRef.current?.();
    });
  }, []);

  const snakesRef = useRef<SnakeEntity[]>(snakes);
  const selectedIdRef = useRef<string | null>(selectedSnakeId);
  const phaseRef = useRef<GamePhase>(phase);
  const heatLampRef = useRef<boolean>(heatLampOn);
  const isOccludedRef = useRef<boolean>(isOccluded);
  const renderSettingsRef = useRef<RenderSettings>(renderSettings);
  const onSelectRef = useRef(onSelectSnake);
  const onTapRef = useRef(onTapSubstrate);
  const lastMistCountRef = useRef(mistTriggerCount);
  const wakeLoopRef = useRef<(() => void) | null>(null);
  const applyQualityRef = useRef<(() => void) | null>(null);

  snakesRef.current = snakes;
  selectedIdRef.current = selectedSnakeId;
  phaseRef.current = phase;
  heatLampRef.current = heatLampOn;
  isOccludedRef.current = isOccluded;
  renderSettingsRef.current = renderSettings;
  onSelectRef.current = onSelectSnake;
  onTapRef.current = onTapSubstrate;

  const mistBurstFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (mistTriggerCount !== lastMistCountRef.current) {
      lastMistCountRef.current = mistTriggerCount;
      mistBurstFnRef.current?.();
    }
  }, [mistTriggerCount]);

  // Wake paused render loop immediately when phase, occlusion, lamp, or render settings change
  useEffect(() => {
    applyQualityRef.current?.();
    wakeLoopRef.current?.();
  }, [
    phase,
    isOccluded,
    heatLampOn,
    renderSettings.quality,
    renderSettings.backgroundMode,
    renderSettings.renderScale,
    renderSettings.foregroundFpsCap,
  ]);

  useEffect(() => {
    const warpCanvas = warpCanvasRef.current;
    const staticCanvas = staticCanvasRef.current;
    const liveCanvas = liveCanvasRef.current;
    if (!staticCanvas || !liveCanvas) return;

    const sctx = staticCanvas.getContext('2d');
    const ctx = liveCanvas.getContext('2d');
    if (!sctx || !ctx) return;

    const warper: SubstrateWarper | null = warpCanvas ? createSubstrateWarper(warpCanvas) : null;
    const substrateBuffer = warper ? document.createElement('canvas') : null;
    const substrateCtx = substrateBuffer ? substrateBuffer.getContext('2d') : null;

    let viewport = computeTerrariumViewport(
      liveCanvas.clientWidth || window.innerWidth,
      liveCanvas.clientHeight || window.innerHeight
    );
    let width = viewport.worldWidth;
    let height = viewport.worldHeight;
    let worldScale = viewport.worldScale;
    let dpr = computeEffectiveCanvasDpr(window.devicePixelRatio || 1, renderSettingsRef.current);
    let staticDirty = true;
    let lastStaticLamp = heatLampRef.current;

    const simMap = new Map<string, SimSnake>();

    const getPlayableBounds = () => {
      const s = terrariumSettingsRef.current;
      const wallInset = s.wallEnabled ? Math.max(0, s.wallThickness ?? 34) + 18 : 0;
      const minX = Math.max(36, Math.min(44, width * 0.06), wallInset);
      const topHudCss = viewport.cssWidth < 640 ? 124 : 74;
      const bottomDockCss = viewport.cssWidth < 640 ? 80 : 74;
      const minY = Math.max(74, topHudCss / worldScale, wallInset);
      const bottomPad = Math.max(74, bottomDockCss / worldScale, wallInset);
      return {
        minX,
        maxX: Math.max(minX + 80, width - minX),
        minY,
        maxY: Math.max(minY + 80, height - bottomPad),
      };
    };

    const resize = () => {
      const cssW = liveCanvas.clientWidth || window.innerWidth;
      const cssH = liveCanvas.clientHeight || window.innerHeight;
      const nextViewport = computeTerrariumViewport(cssW, cssH);
      const nextDpr = computeEffectiveCanvasDpr(
        window.devicePixelRatio || 1,
        renderSettingsRef.current
      );
      const pw = Math.round(nextViewport.cssWidth * nextDpr);
      const ph = Math.round(nextViewport.cssHeight * nextDpr);
      const worldChanged =
        Math.abs(nextViewport.worldWidth - width) > 0.5 ||
        Math.abs(nextViewport.worldHeight - height) > 0.5 ||
        Math.abs(nextViewport.worldScale - worldScale) > 0.0005;

      viewport = nextViewport;
      width = nextViewport.worldWidth;
      height = nextViewport.worldHeight;
      worldScale = nextViewport.worldScale;

      if (worldChanged || dpr !== nextDpr || staticCanvas.width !== pw || staticCanvas.height !== ph) {
        dpr = nextDpr;
        if (warpCanvas) {
          warpCanvas.width = pw;
          warpCanvas.height = ph;
        }
        if (substrateBuffer) {
          substrateBuffer.width = pw;
          substrateBuffer.height = ph;
        }
        staticCanvas.width = pw;
        staticCanvas.height = ph;
        liveCanvas.width = pw;
        liveCanvas.height = ph;
        staticDirty = true;
      }

      if (worldChanged && simMap.size > 0) {
        const bounds = getPlayableBounds();
        for (const sim of simMap.values()) {
          const head = sim.spine.points[1] ?? sim.spine.points[0];
          if (!head) continue;
          const clampedX = Math.max(bounds.minX + 20, Math.min(bounds.maxX - 20, head.x));
          const clampedY = Math.max(bounds.minY + 20, Math.min(bounds.maxY - 20, head.y));
          const shiftX = clampedX - head.x;
          const shiftY = clampedY - head.y;
          if (Math.abs(shiftX) > 0.5 || Math.abs(shiftY) > 0.5) {
            for (const p of sim.spine.points) {
              p.x += shiftX;
              p.y += shiftY;
            }
            for (const tp of sim.spine.trail) {
              tp.x += shiftX;
              tp.y += shiftY;
            }
          }
          sim.targetX = Math.max(bounds.minX, Math.min(bounds.maxX, sim.targetX));
          sim.targetY = Math.max(bounds.minY, Math.min(bounds.maxY, sim.targetY));
        }
      }
    };
    resize();
    applyQualityRef.current = () => {
      const profile = getRenderQualityProfile(renderSettingsRef.current.quality);
      globalSkinCache.setMaxBytes(profile.cacheBudgetBytes);
      resize();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(liveCanvas);

    // Allow external Dev Terrarium Editor changes to trigger an immediate static floor re-bake
    markStaticDirtyRef.current = () => {
      staticDirty = true;
    };

    // Pooled particle ring buffer (zero GC inside animation loop)
    const particles: Particle[] = Array.from({ length: PARTICLE_POOL_SIZE }, () => ({
      active: false,
      kind: 'mote',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      life: 1,
      size: 4,
      color: '#F5E4B8',
    }));
    let particleCursor = 0;

    const spawnParticle = (
      kind: ParticleKind,
      x: number,
      y: number,
      vx: number,
      vy: number,
      life: number,
      size: number,
      color: string
    ) => {
      const p = particles[particleCursor];
      particleCursor = (particleCursor + 1) % PARTICLE_POOL_SIZE;
      p.active = true;
      p.kind = kind;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.age = 0;
      p.life = life;
      p.size = size;
      p.color = color;
    };

    for (let i = 0; i < 12; i++) {
      spawnParticle(
        'mote',
        Math.random() * width,
        Math.random() * height,
        (Math.random() - 0.5) * 6,
        -3 - Math.random() * 5,
        4 + Math.random() * 6,
        1.8 + Math.random() * 2.2,
        '#F6DF9C'
      );
    }

    const getWallInset = () => {
      const s = terrariumSettingsRef.current;
      return s.wallEnabled ? Math.max(0, s.wallThickness ?? 40) : 0;
    };

    const getPropsLayout = () => {
      const s = terrariumSettingsRef.current;
      const wallInset = getWallInset();
      const bask = findPropByAffordance(s.props, 'bask', width, height, wallInset);
      const water = findPropByAffordance(s.props, 'drink', width, height, wallInset);
      const propScale = Math.max(0.72, Math.min(1, width / 760));
      return {
        baskingSlate: bask
          ? { x: bask.world.x, y: bask.world.y, rx: bask.world.rx, ry: bask.world.ry }
          : { x: width * 0.25, y: height * 0.34, rx: 108 * propScale, ry: 72 * propScale },
        waterBowl: water
          ? { x: water.world.x, y: water.world.y, rx: water.world.rx, ry: water.world.ry }
          : { x: width * 0.78, y: height * 0.68, rx: 66 * propScale, ry: 50 * propScale },
        shadeHide: {
          x: width * 0.22,
          y: height * 0.73,
        },
      };
    };

    mistBurstFnRef.current = () => {
      for (let i = 0; i < 24; i++) {
        spawnParticle(
          'mist',
          width * (0.12 + Math.random() * 0.76),
          height * (0.12 + Math.random() * 0.72),
          (Math.random() - 0.5) * 18,
          8 + Math.random() * 14,
          1.4 + Math.random() * 1.1,
          3 + Math.random() * 5,
          '#D8F0EA'
        );
      }
      const bowl = getPropsLayout().waterBowl;
      spawnParticle('ripple', bowl.x, bowl.y, 0, 0, 1.3, bowl.rx * 0.3, '#A6E1DB');
    };

    const pickTargetForSnake = (snake: SnakeEntity, sim: SimSnake) => {
      const props = getPropsLayout();
      const bounds = getPlayableBounds();
      const padX = Math.max(bounds.minX + 36, width * 0.11);
      const padYTop = Math.max(bounds.minY + 24, height * 0.14);
      const padYBottom = Math.max(height - bounds.maxY + 24, height * 0.14);
      const behavior = snake.phenotype.behavior;

      // When finishing a cruise, occasionally pause to periscope / look around for a random duration
      if (sim.motionMode === 'slither') {
        const periscopeChance =
          behavior === 'curious_periscoper'
            ? 0.48
            : behavior === 'dinnerbone_wobble'
              ? 0.38
              : behavior === 'basking_lounger'
                ? 0.24
                : 0.3;
        if (Math.random() < periscopeChance) {
          sim.motionMode = 'periscope';
          sim.isResting = false;
          sim.bellyRollTarget = 0;
          sim.retargetTimer = 4.5 + Math.random() * 6.5;
          return;
        }
      }

      sim.motionMode = 'slither';
      sim.bellyRollTarget = 0;

      if (behavior === 'basking_lounger' && heatLampRef.current && Math.random() < 0.62) {
        sim.targetX = props.baskingSlate.x + (Math.random() - 0.5) * props.baskingSlate.rx * 0.85;
        sim.targetY = props.baskingSlate.y + (Math.random() - 0.5) * props.baskingSlate.ry * 0.85;
        sim.retargetTimer = 7 + Math.random() * 6;
        sim.isResting = Math.random() < 0.45;
        if (sim.isResting) sim.motionMode = 'rest';
        return;
      }

      if (behavior === 'shade_seeker' && Math.random() < 0.6) {
        sim.targetX = props.shadeHide.x + (Math.random() - 0.5) * 140;
        sim.targetY = props.shadeHide.y + (Math.random() - 0.5) * 90;
        sim.retargetTimer = 6 + Math.random() * 6;
        sim.isResting = Math.random() < 0.35;
        if (sim.isResting) sim.motionMode = 'rest';
        return;
      }

      sim.targetX = padX + Math.random() * Math.max(80, width - padX * 2);
      sim.targetY = padYTop + Math.random() * Math.max(80, height - padYTop - padYBottom);
      sim.retargetTimer = 5.5 + Math.random() * 6;
      const restChance = behavior === 'dinnerbone_wobble' ? 0.32 : 0.18;
      sim.isResting = Math.random() < restChance;
      if (sim.isResting) {
        sim.motionMode = 'rest';
        // Intermittent Spider belly-up nap (~35% of rest cycles), smoothly rolling in from a random flank
        if (snake.phenotype.isUpsideDown && Math.random() < 0.35) {
          sim.bellyRollTarget = 1;
          sim.bellyRollDir = Math.random() < 0.5 ? -1 : 1;
        }
      }
    };

    const syncSimSnakes = () => {
      const displayed = snakesRef.current.filter((s) => s.onDisplay);
      const activeIds = new Set(displayed.map((s) => s.id));

      for (const id of simMap.keys()) {
        if (!activeIds.has(id)) {
          simMap.delete(id);
        }
      }

      displayed.forEach((snake, idx) => {
        const girthScale = computeVigorGirthScale(
          snake.phenotype.lineageVigor,
          snake.currentVigor
        );
        const existing = simMap.get(snake.id);
        if (!existing) {
          const angle = (idx / Math.max(1, displayed.length)) * Math.PI * 2 + 0.4;
          const spawnX = width * 0.5 + Math.cos(angle) * Math.min(220, width * 0.22);
          const spawnY = height * 0.5 + Math.sin(angle) * Math.min(130, height * 0.18);

          const anatomy = getDerivedSnakeAnatomyMetrics();
          const sim: SimSnake = {
            id: snake.id,
            spine: createSpine(
              spawnX,
              spawnY,
              angle + 1.2,
              anatomy.config.segmentCount,
              anatomy.terrariumSegmentLength,
              anatomy.config.terrariumBaseRadius,
              girthScale
            ),
            targetX: spawnX,
            targetY: spawnY,
            retargetTimer: 1.5 + Math.random() * 3,
            isResting: false,
            bellyRollTarget: 0,
            bellyRoll: 0,
            bellyRollDir: 1,
            motionMode: 'slither',
            highlightPulse: 0,
            speedBase: snake.phenotype.isUpsideDown ? 34 : 42 + (idx % 3) * 5,
            lastGirthScale: girthScale,
          };
          pickTargetForSnake(snake, sim);
          simMap.set(snake.id, sim);
        } else if (Math.abs(girthScale - existing.lastGirthScale) > 0.004) {
          applySpineGirthScale(existing.spine, girthScale);
          existing.lastGirthScale = girthScale;
        }
      });
    };

    syncSimSnakes();

    const screenToWorld = (clientX: number, clientY: number) => {
      const rect = liveCanvas.getBoundingClientRect();
      return {
        x: (clientX - rect.left) / worldScale,
        y: (clientY - rect.top) / worldScale,
      };
    };

    let hoveredSnakeId: string | null = null;

    const handlePointerMove = (e: PointerEvent) => {
      if (phaseRef.current !== 'playing') return;
      const pt = screenToWorld(e.clientX, e.clientY);
      const displayed = snakesRef.current.filter((s) => s.onDisplay);
      const hoverPad = Math.max(12, 12 / worldScale);
      let found: string | null = null;
      for (let i = displayed.length - 1; i >= 0; i--) {
        const sim = simMap.get(displayed[i].id);
        if (sim && hitTestSpine(sim.spine, pt.x, pt.y, hoverPad)) {
          found = displayed[i].id;
          break;
        }
      }
      hoveredSnakeId = found;
      liveCanvas.style.cursor = found ? 'pointer' : 'default';
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (phaseRef.current !== 'playing') return;
      const pt = screenToWorld(e.clientX, e.clientY);
      const displayed = snakesRef.current.filter((s) => s.onDisplay);
      const tapPad = Math.max(14, 16 / worldScale);

      for (let i = displayed.length - 1; i >= 0; i--) {
        const snake = displayed[i];
        const sim = simMap.get(snake.id);
        if (sim && hitTestSpine(sim.spine, pt.x, pt.y, tapPad)) {
          sim.highlightPulse = 1;
          sim.spine.tongueActive = 0.42;
          sim.isResting = false;
          sim.bellyRollTarget = 0;
          if (sim.motionMode === 'rest') {
            sim.motionMode = 'periscope';
            sim.retargetTimer = 4.5 + Math.random() * 3.5;
          }
          for (let h = 0; h < 5; h++) {
            spawnParticle(
              h % 2 === 0 ? 'heart' : 'sparkle',
              pt.x + (Math.random() - 0.5) * 26,
              pt.y - 6 + (Math.random() - 0.5) * 14,
              (Math.random() - 0.5) * 22,
              -28 - Math.random() * 24,
              0.95 + Math.random() * 0.45,
              6 + Math.random() * 3,
              h % 2 === 0 ? '#E89B8B' : '#F3D487'
            );
          }
          onSelectRef.current(snake.id, true);
          return;
        }
      }

      const props = getPropsLayout();
      const dxBowl = (pt.x - props.waterBowl.x) / props.waterBowl.rx;
      const dyBowl = (pt.y - props.waterBowl.y) / props.waterBowl.ry;
      const inWater = dxBowl * dxBowl + dyBowl * dyBowl <= 1;

      spawnParticle(
        'ripple',
        pt.x,
        pt.y,
        0,
        0,
        0.95,
        inWater ? 14 : 10,
        inWater ? '#A8E6DF' : '#E7CFA1'
      );

      for (const snake of displayed) {
        const sim = simMap.get(snake.id);
        if (!sim) continue;
        const distToTap = Math.hypot(sim.spine.points[0].x - pt.x, sim.spine.points[0].y - pt.y);
        if (snake.phenotype.behavior === 'curious_periscoper' || distToTap < 280) {
          sim.targetX = pt.x + (Math.random() - 0.5) * 44;
          sim.targetY = pt.y + (Math.random() - 0.5) * 44;
          sim.isResting = false;
          sim.bellyRollTarget = 0;
          if (snake.phenotype.behavior === 'curious_periscoper' && Math.random() < 0.45) {
            sim.motionMode = 'periscope';
            sim.retargetTimer = 4.5 + Math.random() * 4.0;
          } else {
            sim.motionMode = 'slither';
            sim.retargetTimer = 5.5;
          }
        }
      }

      onSelectRef.current(null, false);
      onTapRef.current();
    };

    liveCanvas.addEventListener('pointermove', handlePointerMove);
    liveCanvas.addEventListener('pointerdown', handlePointerDown);

    let propWarpCapsules: PropWarpCapsule[] = [];

    const rebuildStaticLayer = () => {
      const s = terrariumSettingsRef.current;
      const wallInset = getWallInset();
      const pxScale = dpr * worldScale;

      // 1. Pure-math procedural wood chips / cypress mulch floor
      if (warper && substrateBuffer && substrateCtx) {
        substrateCtx.save();
        substrateCtx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
        renderProceduralWoodChips(substrateCtx, width, height, s);
        substrateCtx.restore();
        warper.uploadTexture(substrateBuffer);

        // Keep staticCanvas transparent so warped wood chips show underneath rigid props & walls
        sctx.save();
        sctx.setTransform(1, 0, 0, 1, 0, 0);
        sctx.clearRect(0, 0, staticCanvas.width, staticCanvas.height);
        sctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
      } else {
        sctx.save();
        sctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
        renderProceduralWoodChips(sctx, width, height, s);
      }

      // 2. Shared-base Static Interior Props (Basking Rock, Water Feature, etc. + substrate embed crease)
      renderStaticTerrariumProps(sctx, s.props, width, height, wallInset, heatLampRef.current);
      propWarpCapsules = buildPropWarpCapsules(s.props, width, height, wallInset);

      // 3. Granite Cobble Enclosure Walls + Wall-to-Floor Fake Occlusion Shading
      renderProceduralTerrariumWalls(sctx, width, height, s);

      // 4. Lighting & edge vignette are now composited as a 1-pass GPU overlay over BOTH floor + snakes!
      sctx.restore();
      staticDirty = false;
      lastStaticLamp = heatLampRef.current;
    };

    const drawDynamicPropsLayer = (
      elapsedTotal: number,
      layer: 'under_snakes' | 'over_snakes'
    ) => {
      renderDynamicTerrariumProps(
        ctx,
        terrariumSettingsRef.current.props,
        width,
        height,
        getWallInset(),
        elapsedTotal,
        layer
      );
    };

    const drawParticles = (layer: 'under_snakes' | 'over_snakes') => {
      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        const p = particles[i];
        if (!p.active) continue;
        // Ripples (water splashes & floor taps) sit directly above the water bowl / floor and below snakes
        const isUnder = p.kind === 'ripple';
        if (layer === 'under_snakes' && !isUnder) continue;
        if (layer === 'over_snakes' && isUnder) continue;
        const t = p.age / p.life;
        const alpha = p.kind === 'mote' ? Math.sin(t * Math.PI) * 0.45 : Math.max(0, 1 - t);

        ctx.save();
        ctx.globalAlpha = alpha;

        if (p.kind === 'ripple') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size + t * 34, 0, Math.PI * 2);
          ctx.stroke();
        } else if (p.kind === 'heart') {
          ctx.fillStyle = p.color;
          ctx.translate(p.x, p.y);
          const s = p.size * (0.85 + t * 0.3);
          ctx.beginPath();
          ctx.moveTo(0, s * 0.35);
          ctx.bezierCurveTo(-s, -s * 0.4, -s * 0.55, -s * 1.1, 0, -s * 0.42);
          ctx.bezierCurveTo(s * 0.55, -s * 1.1, s, -s * 0.4, 0, s * 0.35);
          ctx.fill();
        } else if (p.kind === 'sparkle') {
          ctx.fillStyle = p.color;
          ctx.translate(p.x, p.y);
          ctx.rotate(t * 2.2);
          const s = p.size * (1 - t * 0.4);
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.lineTo(s * 0.3, -s * 0.3);
          ctx.lineTo(s, 0);
          ctx.lineTo(s * 0.3, s * 0.3);
          ctx.lineTo(0, s);
          ctx.lineTo(-s * 0.3, s * 0.3);
          ctx.lineTo(-s, 0);
          ctx.lineTo(-s * 0.3, -s * 0.3);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }
    };

    let disposed = false;
    let isContextLost = false;
    let elapsedTotal = 0;
    let waterRippleCooldown = 0;

    const recoverGpuSurfaces = () => {
      isContextLost = false;
      globalSkinCache.rehydrateAllCanvases();
      staticDirty = true;
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
    };

    const handleContextRestored = () => {
      recoverGpuSurfaces();
    };

    let prevTabHidden = getFrameRateSnapshot().isTabHidden;
    const unsubscribeFrameRate = subscribeFrameRate((snap) => {
      if (snap.isTabHidden && !prevTabHidden) {
        // Shed idle Web Worker memory while user is in another tab
        terminateIdleSkinWorkers();
      } else if (!snap.isTabHidden && prevTabHidden) {
        // Proactively verify GPU surfaces & rehydrate skins after returning from a background tab
        const sLost =
          typeof (sctx as CanvasRenderingContext2D & { isContextLost?: () => boolean }).isContextLost === 'function' &&
          (sctx as CanvasRenderingContext2D & { isContextLost: () => boolean }).isContextLost();
        const lLost =
          typeof (ctx as CanvasRenderingContext2D & { isContextLost?: () => boolean }).isContextLost === 'function' &&
          (ctx as CanvasRenderingContext2D & { isContextLost: () => boolean }).isContextLost();
        if (sLost || lLost || staticCanvas.width === 0) {
          resize();
        }
        globalSkinCache.rehydrateAllCanvases();
        staticDirty = true;
      }
      prevTabHidden = snap.isTabHidden;
    });

    staticCanvas.addEventListener('contextlost', handleContextLost);
    staticCanvas.addEventListener('contextrestored', handleContextRestored);
    liveCanvas.addEventListener('contextlost', handleContextLost);
    liveCanvas.addEventListener('contextrestored', handleContextRestored);

    function wakeLoop() {
      // Master frameClock drives ticks automatically; rebuild static layer immediately if dirty
      if (!disposed && !isContextLost && (staticDirty || lastStaticLamp !== heatLampRef.current)) {
        rebuildStaticLayer();
      }
    }
    wakeLoopRef.current = wakeLoop;

    const renderFrame = (_now: number, dtMs: number) => {
      if (disposed || isContextLost) return;

      const sLost =
        typeof (sctx as CanvasRenderingContext2D & { isContextLost?: () => boolean }).isContextLost === 'function' &&
        (sctx as CanvasRenderingContext2D & { isContextLost: () => boolean }).isContextLost();
      const lLost =
        typeof (ctx as CanvasRenderingContext2D & { isContextLost?: () => boolean }).isContextLost === 'function' &&
        (ctx as CanvasRenderingContext2D & { isContextLost: () => boolean }).isContextLost();
      if (sLost || lLost) {
        isContextLost = true;
        return;
      }

      const isPausedOrHidden = phaseRef.current === 'paused' || isOccludedRef.current;

      if (staticDirty || lastStaticLamp !== heatLampRef.current) {
        rebuildStaticLayer();
      }

      if (isPausedOrHidden) {
        return;
      }

      recordTerrariumFrame();
      const dt = Math.min(dtMs / 1000, 0.08);
      const profile = getRenderQualityProfile(renderSettingsRef.current.quality);

      syncSimSnakes();

      if (true) {
        elapsedTotal += dt;
        waterRippleCooldown = Math.max(0, waterRippleCooldown - dt);
        const props = getPropsLayout();
        const bounds = getPlayableBounds();

        const displayed = snakesRef.current.filter((s) => s.onDisplay);
        for (const snake of displayed) {
          const sim = simMap.get(snake.id);
          if (!sim) continue;

          sim.retargetTimer -= dt;
          sim.highlightPulse = Math.max(0, sim.highlightPulse - dt * 1.8);

          // Smooth cylindrical belly-roll animation (rolls onto belly ~0.95s, rolls back upright ~0.75s)
          if (sim.bellyRoll < sim.bellyRollTarget) {
            sim.bellyRoll = Math.min(sim.bellyRollTarget, sim.bellyRoll + dt * 1.05);
          } else if (sim.bellyRoll > sim.bellyRollTarget) {
            sim.bellyRoll = Math.max(sim.bellyRollTarget, sim.bellyRoll - dt * 1.35);
          }

          const head = sim.spine.points[0];
          const dist = Math.hypot(sim.targetX - head.x, sim.targetY - head.y);
          if (sim.retargetTimer <= 0 || (sim.motionMode === 'slither' && dist < 24)) {
            pickTargetForSnake(snake, sim);
          }

          stepSpine(sim.spine, {
            targetX: sim.targetX,
            targetY: sim.targetY,
            speed: sim.speedBase,
            dt,
            isResting: sim.isResting,
            isUpsideDown: snake.phenotype.isUpsideDown,
            motionMode: sim.motionMode,
            bounds,
          });

          if (waterRippleCooldown <= 0) {
            const dxB = (head.x - props.waterBowl.x) / (props.waterBowl.rx * 0.78);
            const dyB = (head.y - props.waterBowl.y) / (props.waterBowl.ry * 0.78);
            if (dxB * dxB + dyB * dyB < 0.92) {
              spawnParticle('ripple', head.x, head.y, 0, 0, 1.1, 6, '#B5EAE3');
              waterRippleCooldown = 1.4;
            }
          }
        }

        let activeMotes = 0;
        for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
          const p = particles[i];
          if (!p.active) continue;
          p.age += dt;
          if (p.age >= p.life) {
            p.active = false;
            continue;
          }
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.kind === 'mote') activeMotes++;
        }

        if (heatLampRef.current && activeMotes < profile.maxAmbientMotes && Math.random() < dt * 2.5) {
          spawnParticle(
            'mote',
            props.baskingSlate.x + (Math.random() - 0.5) * width * 0.45,
            props.baskingSlate.y + (Math.random() - 0.5) * height * 0.45,
            (Math.random() - 0.5) * 6,
            -3 - Math.random() * 4,
            5 + Math.random() * 4,
            1.6 + Math.random() * 2,
            '#F9E5A9'
          );
        }
      }

      // Only clear and draw transparent live snake layer!
      const pxScale = dpr * worldScale;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
      ctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);

      const displayed = snakesRef.current.filter((s) => s.onDisplay);

      // GPU 1-quad inverse warp: parts the baked wood-chip bed smoothly around every snake silhouette
      if (warper) {
        const activeSpines: SnakeSpine[] = [];
        for (const snake of displayed) {
          const sim = simMap.get(snake.id);
          if (sim) activeSpines.push(sim.spine);
        }
        warper.render(width, height, activeSpines, terrariumSettingsRef.current, propWarpCapsules);
      }

      // Under-snake dynamic layer: water bowl caustics/shimmer + water splash ripples
      drawDynamicPropsLayer(elapsedTotal, 'under_snakes');
      drawParticles('under_snakes');

      for (const snake of displayed) {
        const sim = simMap.get(snake.id);
        if (!sim) continue;
        const isSelected = selectedIdRef.current === snake.id;
        const isHovered = hoveredSnakeId === snake.id;
        renderProceduralSnake(ctx, sim.spine, snake.phenotype, {
          selected: isSelected,
          showShadow: profile.showShadows,
          showNameTag: phaseRef.current === 'playing' && (isSelected || isHovered),
          name: snake.name,
          highlightPulse: sim.highlightPulse,
          skinScale: profile.skinScale,
          bellyRoll: sim.bellyRoll,
          bellyRollDir: sim.bellyRollDir,
        });
      }

      // Over-snake dynamic layer: hearts/sparkles/mist + overhanging swaying foliage
      drawParticles('over_snakes');
      drawDynamicPropsLayer(elapsedTotal, 'over_snakes');
      ctx.restore();

      // Fade out the warm earthy cover veil once the first full frame (substrate + walls + props + snakes) is painted
      if (!readySignaledRef.current && !staticDirty) {
        readySignaledRef.current = true;
        window.requestAnimationFrame(() => {
          if (!disposed) setTerrariumReady(true);
        });
      }
    };

    // Draw initial frame immediately and subscribe to the single unified master rAF tick
    renderFrame(performance.now(), 16.67);
    const unsubscribeFrameTick = subscribeFrameTick(renderFrame);

    return () => {
      disposed = true;
      wakeLoopRef.current = null;
      applyQualityRef.current = null;
      markStaticDirtyRef.current = null;
      mistBurstFnRef.current = null;
      unsubscribeFrameTick();
      resizeObserver.disconnect();
      unsubscribeFrameRate();
      staticCanvas.removeEventListener('contextlost', handleContextLost);
      staticCanvas.removeEventListener('contextrestored', handleContextRestored);
      liveCanvas.removeEventListener('contextlost', handleContextLost);
      liveCanvas.removeEventListener('contextrestored', handleContextRestored);
      liveCanvas.removeEventListener('pointermove', handlePointerMove);
      liveCanvas.removeEventListener('pointerdown', handlePointerDown);
      // Release full-viewport GPU backing stores cleanly on unmount
      warper?.dispose();
      if (warpCanvas) {
        warpCanvas.width = 0;
        warpCanvas.height = 0;
      }
      if (substrateBuffer) {
        substrateBuffer.width = 0;
        substrateBuffer.height = 0;
      }
      staticCanvas.width = 0;
      staticCanvas.height = 0;
      liveCanvas.width = 0;
      liveCanvas.height = 0;
    };
  }, []);

  const lightingStyles = buildTerrariumLightingStyles(terrariumSettings, heatLampOn);

  return (
    <div className="fixed inset-0 w-full h-full">
      <canvas
        ref={warpCanvasRef}
        className="absolute inset-0 w-full h-full block pointer-events-none"
        aria-hidden="true"
      />
      <canvas
        ref={staticCanvasRef}
        className="absolute inset-0 w-full h-full block pointer-events-none"
        aria-hidden="true"
      />
      <canvas
        ref={liveCanvasRef}
        data-testid="terrarium-canvas"
        className="absolute inset-0 w-full h-full block touch-none"
        aria-label="Interactive ball python terrarium"
      />
      {/* 1-Pass GPU-Composited Ambient Shade / Night Dim / Vignette over BOTH floor + live snakes */}
      <div
        className="absolute inset-0 pointer-events-none transition-[background] duration-500"
        style={{
          background: lightingStyles.multiplyBackground,
          mixBlendMode: 'multiply',
        }}
        aria-hidden="true"
      />
      {/* 1-Pass GPU-Composited Warm Basking Lamp Glow over BOTH floor + live snakes */}
      {lightingStyles.screenBackground && (
        <div
          className="absolute inset-0 pointer-events-none transition-opacity duration-500"
          style={{
            background: lightingStyles.screenBackground,
            mixBlendMode: 'screen',
          }}
          aria-hidden="true"
        />
      )}
      {/* Smooth warm-earth fade-in veil: hides initial wood-chip / wall / skin pop-in until Frame 1 is ready */}
      <div
        className={`absolute inset-0 pointer-events-none transition-opacity duration-500 ease-out ${
          terrariumReady ? 'opacity-0' : 'opacity-100'
        }`}
        style={{
          background: 'radial-gradient(ellipse at 38% 35%, #2C2016 0%, #17110C 100%)',
        }}
        aria-hidden="true"
      />
    </div>
  );
}
