import { useEffect, useRef } from 'react';
import { getShopMascotPhenotype, type ShopMascotId } from '../game/mascots';
import { getSnakeAnatomyConfig } from '../game/snakeAnatomyConfig';
import { renderProceduralSnake } from '../game/snakeRenderer';
import { getBallPythonRadius, normalizeAngle } from '../game/spine';
import type { SnakeSpine, SpinePoint } from '../game/types';

interface ShopMascotCanvasProps {
  mascot: ShopMascotId;
  size?: number;
  className?: string;
}

/**
 * Builds a clean, centered circular portrait coil spine that fills a square badge nicely
 * with the ball python's head & expressive eyes prominently angled forward.
 */
export function buildPortraitCoilSpine(
  cx: number,
  cy: number,
  radius: number,
  mirror = false
): SnakeSpine {
  const segCount = getSnakeAnatomyConfig().segmentCount;
  const baseRadius = radius * 0.25;
  const rawPts: Array<{ x: number; y: number }> = [];
  const flip = mirror ? -1 : 1;

  // Smooth C/S portrait coil sweeping around the lower-outer arc up to the centered head
  for (let i = 0; i < segCount; i++) {
    const t = i / (segCount - 1);
    const theta = -0.35 + t * Math.PI * 1.62;
    const r = radius * (0.28 + 0.44 * Math.sin(Math.min(1, t * 1.18) * Math.PI * 0.56));
    const x = cx + flip * Math.cos(theta) * r - flip * radius * 0.04;
    const y = cy + Math.sin(theta) * r * 0.9 - radius * 0.02;
    rawPts.push({ x, y });
  }

  // Resample evenly along arc length so rigid skull & UV skin spacing are perfectly uniform
  const cum: number[] = [0];
  for (let i = 1; i < rawPts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].y - rawPts[i - 1].y));
  }
  const totalLen = Math.max(1, cum[cum.length - 1]);
  const segmentLength = totalLen / (segCount - 1);

  const sampled: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < segCount; i++) {
    const target = i * segmentLength;
    let j = 1;
    while (j < cum.length - 1 && cum[j] < target) j++;
    const segD = Math.max(1e-5, cum[j] - cum[j - 1]);
    const frac = Math.max(0, Math.min(1, (target - cum[j - 1]) / segD));
    sampled.push({
      x: rawPts[j - 1].x + (rawPts[j].x - rawPts[j - 1].x) * frac,
      y: rawPts[j - 1].y + (rawPts[j].y - rawPts[j - 1].y) * frac,
    });
  }

  const points: SpinePoint[] = sampled.map((pt, i) => {
    const t = i / (segCount - 1);
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(segCount - 1, i + 1)];
    const angle = normalizeAngle(Math.atan2(prev.y - next.y, prev.x - next.x));
    return {
      x: pt.x,
      y: pt.y,
      angle,
      radius: getBallPythonRadius(t, baseRadius),
    };
  });

  // Lock snout (node 0) rigidly ahead of cranium pivot (node 1)
  if (points.length >= 2) {
    points[0].angle = points[1].angle;
    points[0].x = points[1].x + Math.cos(points[1].angle) * segmentLength;
    points[0].y = points[1].y + Math.sin(points[1].angle) * segmentLength;
  }

  // Center the silhouette's exact visual bounding box (including body radii and V3 head snout reach) on (cx, cy)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const pad = i === 0 ? Math.max(p.radius, baseRadius * 1.4) : p.radius;
    minX = Math.min(minX, p.x - pad);
    maxX = Math.max(maxX, p.x + pad);
    minY = Math.min(minY, p.y - pad);
    maxY = Math.max(maxY, p.y + pad);
  }
  const shiftX = cx - (minX + maxX) * 0.5;
  const shiftY = cy - (minY + maxY) * 0.5;
  for (const p of points) {
    p.x += shiftX;
    p.y += shiftY;
  }

  return {
    points,
    trail: points.slice(1).map((p) => ({ x: p.x, y: p.y })),
    segmentLength,
    baseRadius,
    maxTurnAngle: 0.46,
    heading: points[1]?.angle ?? 0,
    slitherPhase: 0,
    tongueTimer: 5,
    tongueActive: 0,
    wobblePhase: 0,
  };
}

export function ShopMascotCanvas({
  mascot,
  size = 96,
  className = '',
}: ShopMascotCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size * 0.5;
    const cy = size * 0.5;
    const bgGrad = ctx.createRadialGradient(
      size * 0.32,
      size * 0.25,
      size * 0.08,
      cx,
      cy,
      size * 0.62
    );

    if (mascot === 'jean_pool') {
      bgGrad.addColorStop(0, '#2B425E');
      bgGrad.addColorStop(1, '#141D29');
    } else {
      bgGrad.addColorStop(0, '#442A1B');
      bgGrad.addColorStop(1, '#1B130E');
    }

    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle thematic inner stitch ring
    ctx.save();
    ctx.strokeStyle =
      mascot === 'jean_pool' ? 'rgba(232, 168, 73, 0.38)' : 'rgba(241, 106, 24, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const phenotype = getShopMascotPhenotype(mascot);
    const spine = buildPortraitCoilSpine(cx, cy, size * 0.48, mascot === 'hiss_depot');
    renderProceduralSnake(ctx, spine, phenotype, {
      showShadow: true,
      showNameTag: false,
      skinScale: 1,
    });

    ctx.restore();
  }, [mascot, size]);

  const ariaLabel =
    mascot === 'jean_pool'
      ? 'The Jean Pool mascot — procedural Blue Jean Denim ball python'
      : 'The Hiss Depot mascot — procedural Orange Apron Piebald ball python';

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={ariaLabel}
      style={{ width: size, height: size }}
      className={`block ${className}`}
    />
  );
}
