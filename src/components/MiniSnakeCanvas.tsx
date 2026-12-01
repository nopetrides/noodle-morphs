import { useEffect, useRef, useState } from 'react';
import { subscribeFrameTick } from '../game/frameClock';
import { resolveSkinSpecForPhenotype } from '../game/genetics';
import {
  createSeededPreviewSpine,
  createSeededWanderOrbit,
  getSharedStaticPreviewSpine,
  requestSkinAsync,
  scheduleCanvasPaint,
} from '../game/renderScheduler';
import type { CachedSkinEntry } from '../game/skinCache';
import { renderProceduralSnake } from '../game/snakeRenderer';
import { stepSpine } from '../game/spine';
import type {
  SkinDebugStage,
  SkinPhenotypeSpec,
  SnakePhenotype,
  SnakeSpine,
} from '../game/types';

// Single-active-zoom global coordinator: guarantees only one preview box renders at zoomed
// high-resolution scale at any time (clicking Zoom on a second card un-zooms the previous one).
let activeZoomInstanceId: number | null = null;
let nextZoomInstanceId = 1;
const zoomSubscribers = new Set<() => void>();

function setGlobalActiveZoom(id: number | null): void {
  if (activeZoomInstanceId === id) return;
  activeZoomInstanceId = id;
  for (const listener of zoomSubscribers) listener();
}

interface MiniSnakeCanvasProps {
  phenotype: SnakePhenotype;
  width?: number;
  height?: number;
  animate?: boolean;
  /**
   * When true, immediately renders a lightweight placeholder and lazily synthesizes
   * the procedural skin off-thread once near the viewport, painting progressively under
   * a frame budget. Defaults to `!animate` so live animated previews & egg reveals stay instant.
   */
  lazy?: boolean;
  debugStage?: SkinDebugStage;
  skinSpecOverride?: SkinPhenotypeSpec;
  seedOverride?: number;
  className?: string;
  /**
   * When true, shows a corner Zoom toggle (default OFF) that smoothly re-renders the entire
   * preview box at high-resolution vector/procedural scale (~2.5x), freezes snake movement,
   * and pans the camera view smoothly with cursor position. Only one card may be zoomed at a time.
   */
  enableMagnifier?: boolean;
  /** Procedural render zoom factor when active (default 2.5) */
  magnifierZoom?: number;
}

function drawCardBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const bgGrad = ctx.createRadialGradient(
    width * 0.35,
    height * 0.25,
    8,
    width * 0.5,
    height * 0.5,
    width * 0.72
  );
  bgGrad.addColorStop(0, '#383028');
  bgGrad.addColorStop(1, '#221C17');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(227, 206, 168, 0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);
}

/**
 * Draws an ultra-lightweight (<0.1ms) tinted placeholder silhouette matching the snake's
 * exact seeded spine pose so cards show immediate placeholders with zero visual jump on fill.
 */
function drawSnakePlaceholder(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  phenotype: SnakePhenotype,
  spine: SnakeSpine,
  dpr: number
): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  drawCardBackdrop(ctx, width, height);

  const pts = spine.points;
  if (pts.length >= 2) {
    const lineW = Math.max(4, spine.baseRadius * 1.55);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }

    ctx.lineWidth = lineW;
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = phenotype.palette.base || '#8C7456';
    ctx.stroke();

    // Subtle dorsal shimmer highlight
    ctx.lineWidth = Math.max(1.5, lineW * 0.34);
    ctx.globalAlpha = 0.2;
    ctx.strokeStyle = phenotype.palette.patternPrimary || '#D9A754';
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export function MiniSnakeCanvas({
  phenotype,
  width = 240,
  height = 116,
  animate = true,
  lazy,
  debugStage = 'final',
  skinSpecOverride,
  seedOverride,
  className = '',
  enableMagnifier = false,
  magnifierZoom = 2.5,
}: MiniSnakeCanvasProps) {
  const instanceIdRef = useRef<number>(0);
  if (instanceIdRef.current === 0) {
    instanceIdRef.current = nextZoomInstanceId++;
  }
  const [isZoomed, setIsZoomed] = useState(false);
  const [panNorm, setPanNorm] = useState<{ x: number; y: number }>({ x: 0.5, y: 0.5 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);

  // Subscribe to single-active-zoom global coordinator (default OFF; only one card zoomed at a time)
  useEffect(() => {
    if (!enableMagnifier) return undefined;
    const sync = () => {
      setIsZoomed(activeZoomInstanceId === instanceIdRef.current);
    };
    zoomSubscribers.add(sync);
    return () => {
      zoomSubscribers.delete(sync);
      if (activeZoomInstanceId === instanceIdRef.current) {
        setGlobalActiveZoom(null);
      }
    };
  }, [enableMagnifier]);

  // While zoomed, bypass lazy worker path so the zoomed box renders immediately at crisp vector/high-res scale
  const effectiveLazy = isZoomed ? false : (lazy ?? !animate);
  const poseSeed = seedOverride ?? phenotype.patternRule.variationSeed;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phenoRef = useRef(phenotype);
  const debugStageRef = useRef<SkinDebugStage>(debugStage);
  const specOverrideRef = useRef<SkinPhenotypeSpec | undefined>(skinSpecOverride);
  const seedOverrideRef = useRef<number | undefined>(seedOverride);
  const isZoomedRef = useRef(isZoomed);
  const panNormRef = useRef(panNorm);
  const zoomFactorRef = useRef(magnifierZoom);
  const drawRef = useRef<(() => void) | null>(null);

  phenoRef.current = phenotype;
  debugStageRef.current = debugStage;
  specOverrideRef.current = skinSpecOverride;
  seedOverrideRef.current = seedOverride;
  isZoomedRef.current = isZoomed;
  panNormRef.current = panNorm;
  zoomFactorRef.current = magnifierZoom;

  // Immediate redraw for non-lazy (animated / egg-reveal / simulator / zoomed) canvases when props or pan change
  useEffect(() => {
    if (!effectiveLazy) {
      drawRef.current?.();
    }
  }, [effectiveLazy, phenotype, debugStage, skinSpecOverride, seedOverride, isZoomed, panNorm, magnifierZoom]);

  // Lazy progressive path for static cards (Collection, Morphdex, Jean Pool, Save Slots)
  useEffect(() => {
    if (!effectiveLazy) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, enableMagnifier ? 2 : 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.dataset.renderState = 'placeholder';

    const spine = getSharedStaticPreviewSpine(width, height, phenotype.isUpsideDown, poseSeed);

    // Frame 0: paint lightweight placeholder matching the snake's exact seeded pose
    drawSnakePlaceholder(ctx, width, height, phenotype, spine, dpr);

    let disposed = false;
    let started = false;
    let cancelScheduledPaint: (() => void) | null = null;
    let observer: IntersectionObserver | null = null;

    const renderWithSkin = (skin: CachedSkinEntry) => {
      if (disposed) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      drawCardBackdrop(ctx, width, height);

      renderProceduralSnake(ctx, spine, phenotype, {
        showShadow: true,
        selected: false,
        debugStage,
        skinSpecOverride,
        seedOverride,
        cachedSkinOverride: skin,
      });

      ctx.restore();
      canvas.dataset.renderState = 'ready';
    };

    const kickOffLazyRender = () => {
      if (disposed || started) return;
      started = true;
      observer?.disconnect();
      observer = null;

      const spec = skinSpecOverride ?? resolveSkinSpecForPhenotype(phenotype);
      const texW = spine.baseRadius >= 11 ? 256 : 192;
      const texH = spine.baseRadius >= 11 ? 64 : 48;

      requestSkinAsync(spec, phenotype.palette, poseSeed, texW, texH, debugStage, 'high')
        .then((skin) => {
          if (disposed) return;
          cancelScheduledPaint = scheduleCanvasPaint(() => {
            renderWithSkin(skin);
          });
        })
        .catch(() => {
          // Graceful fallback if worker unexpectedly rejects
          if (disposed) return;
          cancelScheduledPaint = scheduleCanvasPaint(() => {
            if (disposed) return;
            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);
            drawCardBackdrop(ctx, width, height);
            renderProceduralSnake(ctx, spine, phenotype, {
              showShadow: true,
              selected: false,
              debugStage,
              skinSpecOverride,
              seedOverride,
            });
            ctx.restore();
            canvas.dataset.renderState = 'ready';
          });
        });
    };

    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              kickOffLazyRender();
              break;
            }
          }
        },
        { rootMargin: '240px 0px', threshold: 0.01 }
      );
      observer.observe(canvas);
    } else {
      kickOffLazyRender();
    }

    return () => {
      disposed = true;
      observer?.disconnect();
      cancelScheduledPaint?.();
      // Immediately release GPU canvas backing store when card unmounts (prevents VRAM spikes across large drawers)
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [effectiveLazy, width, height, phenotype, poseSeed, debugStage, skinSpecOverride, seedOverride]);

  // Synchronous / zero-delay path for animated previews, Breeding parents, Simulator, & Egg Reveals
  useEffect(() => {
    if (effectiveLazy) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, enableMagnifier ? 2 : 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const initialSeed = seedOverrideRef.current ?? phenoRef.current.patternRule.variationSeed;
    let spine: SnakeSpine;
    let stepPreview: ((dt: number) => void) | null = null;

    if (!animate) {
      spine = getSharedStaticPreviewSpine(
        width,
        height,
        phenoRef.current.isUpsideDown,
        initialSeed
      );
    } else {
      // Start directly in the snake's unique seeded pose (zero 45-step warm-up delay!)
      spine = createSeededPreviewSpine(
        width,
        height,
        initialSeed,
        phenoRef.current.isUpsideDown
      );

      // Seed a unique precessing wander orbit so sibling snakes explore distinct paths & tempos
      const orbit = createSeededWanderOrbit(width, height, initialSeed, spine.heading);
      let elapsed = 0;
      stepPreview = (dt: number) => {
        elapsed += dt;
        const { targetX, targetY, speed } = orbit.sample(elapsed);
        stepSpine(spine, {
          targetX,
          targetY,
          speed,
          dt,
          isUpsideDown: phenoRef.current.isUpsideDown,
          bounds: {
            minX: 8,
            maxX: width - 8,
            minY: 8,
            maxY: height - 8,
          },
        });
      };

      // Pre-simulate enough gentle physics steps (~0.8ms total) to flush the ENTIRE 20-segment
      // body & ground trail cleanly onto the live stepSpine trajectory (zero startup junction!)
      const totalBodyLen = spine.segmentLength * (spine.points.length + 2);
      const warmupSteps = Math.max(180, Math.min(300, Math.ceil((totalBodyLen / 28) * 60)));
      for (let i = 0; i < warmupSteps; i++) {
        stepPreview(1 / 60);
      }
    }

    const draw = () => {
      const zoomed = isZoomedRef.current;
      const z = zoomed ? zoomFactorRef.current : 1;
      const pan = panNormRef.current;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      drawCardBackdrop(ctx, width, height);

      if (zoomed && z > 1.01) {
        const viewW = width / z;
        const viewH = height / z;
        const originX = pan.x * (width - viewW);
        const originY = pan.y * (height - viewH);
        ctx.scale(z, z);
        ctx.translate(-originX, -originY);
      }

      renderProceduralSnake(ctx, spine, phenoRef.current, {
        showShadow: true,
        selected: false,
        debugStage: debugStageRef.current,
        skinSpecOverride: specOverrideRef.current,
        seedOverride: seedOverrideRef.current,
        forceHighResSkin: zoomed,
      });

      ctx.restore();
      canvas.dataset.renderState = 'ready';
    };

    drawRef.current = draw;
    draw();

    if (!animate || !stepPreview) {
      return () => {
        drawRef.current = null;
        canvas.width = 0;
        canvas.height = 0;
      };
    }

    let accumMs = 0;

    // Route animated preview through the single master rAF tick (capped at 20 FPS, synced to frameClock)
    // Freezes snake pose while zoomed so the player can inspect details smoothly with cursor pan.
    const unsubscribeTick = subscribeFrameTick((_now, dtMs) => {
      if (isZoomedRef.current) return;
      accumMs += dtMs;
      if (accumMs < 48) return;
      const dt = Math.min(accumMs / 1000, 0.05);
      accumMs = 0;
      stepPreview!(dt);
      draw();
    });

    return () => {
      drawRef.current = null;
      unsubscribeTick();
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [effectiveLazy, width, height, animate, enableMagnifier]);

  if (!enableMagnifier) {
    return (
      <canvas
        ref={canvasRef}
        style={{ width: `${width}px`, height: `${height}px` }}
        className={`block rounded-lg ${className}`}
        aria-label={`${phenotype.morphName} procedural preview`}
      />
    );
  }

  return (
    <div
      className={`relative inline-block select-none rounded-lg ${
        isZoomed ? 'ring-2 ring-[#E7C684]/85 shadow-lg shadow-black/50' : ''
      }`}
      style={{ width: `${width}px`, height: `${height}px`, touchAction: isZoomed ? 'none' : undefined }}
      onPointerDown={(e) => {
        if (!isZoomed) return;
        if ((e.target as HTMLElement)?.closest('button')) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragStartRef.current = {
          pointerId: e.pointerId,
          clientX: e.clientX,
          clientY: e.clientY,
          startPanX: panNormRef.current.x,
          startPanY: panNormRef.current.y,
        };
        setIsDragging(true);
      }}
      onPointerMove={(e) => {
        const drag = dragStartRef.current;
        if (!isZoomed || !drag || drag.pointerId !== e.pointerId) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const dx = (e.clientX - drag.clientX) / Math.max(1, rect.width);
        const dy = (e.clientY - drag.clientY) / Math.max(1, rect.height);
        const nx = Math.max(0, Math.min(1, drag.startPanX - dx));
        const ny = Math.max(0, Math.min(1, drag.startPanY - dy));
        setPanNorm({ x: nx, y: ny });
      }}
      onPointerUp={(e) => {
        if (dragStartRef.current?.pointerId === e.pointerId) {
          dragStartRef.current = null;
          setIsDragging(false);
        }
      }}
      onPointerCancel={(e) => {
        if (dragStartRef.current?.pointerId === e.pointerId) {
          dragStartRef.current = null;
          setIsDragging(false);
        }
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: `${width}px`, height: `${height}px` }}
        className={`block rounded-lg ${isZoomed ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''} ${className}`}
        aria-label={`${phenotype.morphName} procedural preview`}
      />
      <button
        type="button"
        title={isZoomed ? 'Exit zoomed view' : `Zoom in ${magnifierZoom.toFixed(1)}× (click and drag to pan)`}
        onClick={(e) => {
          e.stopPropagation();
          if (isZoomed) {
            dragStartRef.current = null;
            setIsDragging(false);
            setGlobalActiveZoom(null);
          } else {
            setPanNorm({ x: 0.5, y: 0.5 });
            setGlobalActiveZoom(instanceIdRef.current);
          }
        }}
        className={`absolute top-1 right-1 z-20 px-1.5 py-0.5 rounded text-[9px] font-mono-code border cursor-pointer transition-colors ${
          isZoomed
            ? 'bg-[#D9A754] border-[#FFF0C8] text-[#1A140E] font-bold shadow'
            : 'bg-[#1D1814]/80 border-[#D8BC87]/35 text-[#D8C5A0] hover:bg-[#2A221B] hover:text-[#F7F1E5]'
        }`}
      >
        {isZoomed ? `${magnifierZoom.toFixed(1)}× · Off` : 'Zoom'}
      </button>
    </div>
  );
}
