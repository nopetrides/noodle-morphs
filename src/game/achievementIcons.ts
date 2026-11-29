import type { AchievementId } from './achievements';
import { createWildTypeGenotype, evaluatePhenotype } from './genetics';
import { HISS_DEPOT_MASCOT_PHENOTYPE, JEAN_POOL_MASCOT_PHENOTYPE } from './mascots';
import { getSnakeAnatomyConfig } from './snakeAnatomyConfig';
import { renderProceduralSnake } from './snakeRenderer';
import { getBallPythonRadius, normalizeAngle } from './spine';
import type { Genotype, SnakePhenotype, SnakeSpine, SpinePoint } from './types';

function makePhenotype(
  alleles: Partial<Genotype>,
  seed = 0.42
): SnakePhenotype {
  const genotype: Genotype = {
    ...createWildTypeGenotype(),
    ...alleles,
  };
  return evaluatePhenotype(genotype, seed);
}

function buildArcSpine(
  rawPts: Array<{ x: number; y: number }>,
  baseRadius: number,
  segCount = getSnakeAnatomyConfig().segmentCount
): SnakeSpine {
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

  if (points.length >= 2) {
    points[0].angle = points[1].angle;
    points[0].x = points[1].x + Math.cos(points[1].angle) * segmentLength;
    points[0].y = points[1].y + Math.sin(points[1].angle) * segmentLength;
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

function buildCoilSpine(
  cx: number,
  cy: number,
  radius: number,
  baseRadius: number,
  startAngle = -0.35,
  sweep = Math.PI * 1.68,
  mirror = false
): SnakeSpine {
  const flip = mirror ? -1 : 1;
  const rawPts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 36; i++) {
    const t = i / 35;
    const theta = startAngle + t * sweep;
    const r = radius * (0.26 + 0.56 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.58));
    rawPts.push({
      x: cx + flip * Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r * 0.92,
    });
  }
  const spine = buildArcSpine(rawPts, baseRadius, getSnakeAnatomyConfig().segmentCount);
  // Center the visual silhouette bounding box (including body radii and V3 snout reach) cleanly on (cx, cy)
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < spine.points.length; i++) {
    const p = spine.points[i];
    const pad = i === 0 ? Math.max(p.radius, baseRadius * 1.4) : p.radius;
    minX = Math.min(minX, p.x - pad);
    maxX = Math.max(maxX, p.x + pad);
    minY = Math.min(minY, p.y - pad);
    maxY = Math.max(maxY, p.y + pad);
  }
  const shiftX = cx - (minX + maxX) * 0.5;
  const shiftY = cy - (minY + maxY) * 0.5;
  for (const p of spine.points) {
    p.x += shiftX;
    p.y += shiftY;
  }
  for (const tp of spine.trail) {
    tp.x += shiftX;
    tp.y += shiftY;
  }
  return spine;
}

function buildWaveRibbonSpine(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  amp: number,
  baseRadius: number,
  phase = 0
): SnakeSpine {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const rawPts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 32; i++) {
    const t = i / 31;
    const wave = Math.sin(t * Math.PI * 2 + phase) * amp * Math.sin(t * Math.PI);
    rawPts.push({
      x: x0 + dx * t + nx * wave,
      y: y0 + dy * t + ny * wave,
    });
  }
  return buildArcSpine(rawPts, baseRadius, 22);
}

function drawBadgeBackdrop(
  ctx: CanvasRenderingContext2D,
  size: number,
  innerColor: string,
  outerColor: string,
  borderColor: string,
  accentGlow?: string
): void {
  const grad = ctx.createRadialGradient(
    size * 0.38,
    size * 0.3,
    size * 0.06,
    size * 0.5,
    size * 0.5,
    size * 0.72
  );
  grad.addColorStop(0, innerColor);
  grad.addColorStop(1, outerColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  if (accentGlow) {
    const glow = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.04,
      size * 0.5,
      size * 0.5,
      size * 0.44
    );
    glow.addColorStop(0, accentGlow);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
  }

  // Subtle botanical corner framing & double rim
  ctx.save();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = Math.max(2, size * 0.018);
  const pad = size * 0.032;
  ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);

  ctx.globalAlpha = 0.38;
  ctx.lineWidth = Math.max(1, size * 0.006);
  const pad2 = size * 0.062;
  ctx.strokeRect(pad2, pad2, size - pad2 * 2, size - pad2 * 2);
  ctx.restore();
}

function drawEgg(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  cracked = false
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  // Soft ground shadow
  ctx.fillStyle = 'rgba(10, 7, 4, 0.42)';
  ctx.beginPath();
  ctx.ellipse(rx * 0.14, ry * 0.18, rx * 1.02, ry * 0.96, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm leathery ball python egg shell
  const grad = ctx.createRadialGradient(-rx * 0.3, -ry * 0.32, rx * 0.1, 0, 0, ry * 1.15);
  grad.addColorStop(0, '#FFFBF2');
  grad.addColorStop(0.55, '#EFE3CC');
  grad.addColorStop(1, '#BFA988');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(60, 44, 28, 0.72)';
  ctx.lineWidth = Math.max(1.5, rx * 0.08);
  ctx.stroke();

  if (cracked) {
    ctx.strokeStyle = '#533A22';
    ctx.lineWidth = Math.max(1.8, rx * 0.085);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-rx * 0.52, -ry * 0.1);
    ctx.lineTo(-rx * 0.18, ry * 0.08);
    ctx.lineTo(rx * 0.04, -ry * 0.16);
    ctx.lineTo(rx * 0.34, ry * 0.06);
    ctx.lineTo(rx * 0.58, -ry * 0.05);
    ctx.stroke();
  }

  ctx.restore();
}

function drawPips(
  ctx: CanvasRenderingContext2D,
  cx: number,
  y: number,
  count: number,
  color: string,
  r: number
): void {
  const spacing = r * 3.1;
  const startX = cx - ((count - 1) * spacing) / 2;
  ctx.save();
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const px = startX + i * spacing;
    ctx.beginPath();
    ctx.moveTo(px, y - r);
    ctx.lineTo(px + r * 0.85, y);
    ctx.lineTo(px, y + r);
    ctx.lineTo(px - r * 0.85, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Renders an authentic 100% game-engine 256×256 Steam Achievement icon onto `ctx`.
 */
export function renderAchievementIcon(
  ctx: CanvasRenderingContext2D,
  id: AchievementId,
  size = 256
): void {
  ctx.save();
  ctx.clearRect(0, 0, size, size);

  switch (id) {
    case 'ACH_FIRST_CLUTCH': {
      drawBadgeBackdrop(ctx, size, '#463726', '#1E1710', '#D9A858', 'rgba(246, 206, 120, 0.24)');
      // Baby normal snake curling around a warm clutch of 3 eggs
      const spine = buildCoilSpine(size * 0.5, size * 0.53, size * 0.43, size * 0.072, -0.55, Math.PI * 1.48);
      renderProceduralSnake(ctx, spine, makePhenotype({}, 0.31), { showShadow: true });
      drawEgg(ctx, size * 0.41, size * 0.56, size * 0.112, size * 0.142, -0.26, false);
      drawEgg(ctx, size * 0.63, size * 0.57, size * 0.112, size * 0.142, 0.24, false);
      drawEgg(ctx, size * 0.52, size * 0.49, size * 0.122, size * 0.156, 0.04, true);
      break;
    }

    case 'ACH_RECESSIVE_PROVE': {
      drawBadgeBackdrop(ctx, size, '#4C3346', '#1D131D', '#E8BA5A', 'rgba(255, 220, 120, 0.22)');
      const albino = makePhenotype({ albino: [1, 1] }, 0.42);
      const spine = buildCoilSpine(size * 0.5, size * 0.5, size * 0.44, size * 0.088, -0.35, Math.PI * 1.68);
      renderProceduralSnake(ctx, spine, albino, { showShadow: true });
      break;
    }

    case 'ACH_FIRST_SUPER': {
      drawBadgeBackdrop(ctx, size, '#4A3C22', '#1B160D', '#F2CA68', 'rgba(255, 219, 108, 0.24)');
      const superPastel = makePhenotype({ pastel: [1, 1] }, 0.52);
      const spine = buildCoilSpine(size * 0.5, size * 0.53, size * 0.43, size * 0.088, -0.35, Math.PI * 1.66, true);
      renderProceduralSnake(ctx, spine, superPastel, { showShadow: true });
      drawPips(ctx, size * 0.5, size * 0.125, 2, '#F4D078', size * 0.032);
      break;
    }

    case 'ACH_BEL_COMPLEX': {
      drawBadgeBackdrop(ctx, size, '#233B57', '#0F1A29', '#88C8F2', 'rgba(130, 206, 255, 0.28)');
      const bel = makePhenotype({ mojave: [1, 1] }, 0.42);
      const spine = buildCoilSpine(size * 0.5, size * 0.5, size * 0.44, size * 0.09, -0.3, Math.PI * 1.68);
      renderProceduralSnake(ctx, spine, bel, { showShadow: true });
      break;
    }

    case 'ACH_DESIGNER_TRIO': {
      drawBadgeBackdrop(ctx, size, '#27423B', '#111D1B', '#DFB668', 'rgba(232, 198, 120, 0.22)');
      const trio = makePhenotype({ pastel: [1, 0], banana: [1, 0], piebald: [1, 1] }, 0.38);
      const spine = buildCoilSpine(size * 0.5, size * 0.53, size * 0.43, size * 0.088, -0.35, Math.PI * 1.68);
      renderProceduralSnake(ctx, spine, trio, { showShadow: true });
      drawPips(ctx, size * 0.5, size * 0.125, 3, '#F2CE7A', size * 0.028);
      break;
    }

    case 'ACH_FIRST_SYNTHESIS': {
      drawBadgeBackdrop(ctx, size, '#4A251B', '#1B0E0B', '#F07D3A', 'rgba(255, 126, 46, 0.3)');
      const magma = makePhenotype({ magma: [1, 1] }, 0.44);
      const spine = buildCoilSpine(size * 0.5, size * 0.5, size * 0.44, size * 0.088, -0.32, Math.PI * 1.66, true);
      renderProceduralSnake(ctx, spine, magma, { showShadow: true });
      // Subtle ember motes
      ctx.fillStyle = '#FFB85C';
      for (const [ex, ey, er] of [
        [0.2, 0.24, 3.2],
        [0.82, 0.26, 2.6],
        [0.78, 0.8, 3.0],
        [0.22, 0.78, 2.4],
      ]) {
        ctx.beginPath();
        ctx.arc(size * ex, size * ey, er, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'ACH_APEX_GEM': {
      drawBadgeBackdrop(ctx, size, '#2E234A', '#120D1F', '#A5E3EE', 'rgba(148, 232, 245, 0.26)');
      // Subtle crystalline diamond facet frame behind snake
      ctx.save();
      ctx.strokeStyle = 'rgba(182, 240, 250, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, size * 0.11);
      ctx.lineTo(size * 0.89, size * 0.5);
      ctx.lineTo(size * 0.5, size * 0.89);
      ctx.lineTo(size * 0.11, size * 0.5);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();

      const bismuth = makePhenotype({ bismuth: [1, 1] }, 0.42);
      const spine = buildCoilSpine(size * 0.5, size * 0.5, size * 0.44, size * 0.088, -0.35, Math.PI * 1.68);
      renderProceduralSnake(ctx, spine, bismuth, { showShadow: true });
      break;
    }

    case 'ACH_REAL_COLLECTOR': {
      drawBadgeBackdrop(ctx, size, '#324229', '#161D13', '#C9B174', 'rgba(218, 198, 134, 0.18)');
      const clown = makePhenotype({ clown: [1, 1] }, 0.45);
      const pied = makePhenotype({ piebald: [1, 1] }, 0.34);
      const enchi = makePhenotype({ enchi: [1, 1] }, 0.55);
      renderProceduralSnake(
        ctx,
        buildWaveRibbonSpine(size * 0.82, size * 0.26, size * 0.18, size * 0.26, size * 0.055, size * 0.064, 0.2),
        clown,
        { showShadow: true }
      );
      renderProceduralSnake(
        ctx,
        buildWaveRibbonSpine(size * 0.18, size * 0.51, size * 0.82, size * 0.51, size * 0.058, size * 0.068, 1.4),
        pied,
        { showShadow: true }
      );
      renderProceduralSnake(
        ctx,
        buildWaveRibbonSpine(size * 0.82, size * 0.76, size * 0.18, size * 0.76, size * 0.055, size * 0.064, 2.4),
        enchi,
        { showShadow: true }
      );
      break;
    }

    case 'ACH_ELEMENTAL_MASTER': {
      drawBadgeBackdrop(ctx, size, '#1F3142', '#0E151E', '#6FD3CA', 'rgba(104, 212, 202, 0.22)');
      const tidal = makePhenotype({ tidal: [1, 1] }, 0.42);
      const magma = makePhenotype({ magma: [1, 1] }, 0.33);
      const emerald = makePhenotype({ emerald: [1, 1] }, 0.5);
      renderProceduralSnake(
        ctx,
        buildWaveRibbonSpine(size * 0.82, size * 0.26, size * 0.18, size * 0.26, size * 0.055, size * 0.064, 0.4),
        tidal,
        { showShadow: true }
      );
      renderProceduralSnake(
        ctx,
        buildWaveRibbonSpine(size * 0.18, size * 0.51, size * 0.82, size * 0.51, size * 0.058, size * 0.068, 1.8),
        magma,
        { showShadow: true }
      );
      renderProceduralSnake(
        ctx,
        buildWaveRibbonSpine(size * 0.82, size * 0.76, size * 0.18, size * 0.76, size * 0.055, size * 0.064, 2.8),
        emerald,
        { showShadow: true }
      );
      break;
    }

    case 'ACH_FULL_VIVARIUM': {
      drawBadgeBackdrop(ctx, size, '#463527', '#1F1711', '#9BC586', 'rgba(246, 204, 122, 0.18)');
      // Mini basking slate + stoneware water bowl
      ctx.save();
      ctx.fillStyle = '#5C564E';
      ctx.beginPath();
      ctx.ellipse(size * 0.31, size * 0.33, size * 0.16, size * 0.105, -0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(20,16,12,0.7)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#7D6C5A';
      ctx.beginPath();
      ctx.ellipse(size * 0.72, size * 0.69, size * 0.135, size * 0.105, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4B918A';
      ctx.beginPath();
      ctx.ellipse(size * 0.72, size * 0.69, size * 0.1, size * 0.075, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const crowd: Array<{ pheno: SnakePhenotype; x0: number; y0: number; x1: number; y1: number; p: number }> = [
        { pheno: makePhenotype({}, 0.2), x0: 0.16, y0: 0.25, x1: 0.56, y1: 0.2, p: 0.3 },
        { pheno: makePhenotype({ albino: [1, 1] }, 0.3), x0: 0.84, y0: 0.24, x1: 0.48, y1: 0.39, p: 1.2 },
        { pheno: makePhenotype({ mojave: [1, 1] }, 0.4), x0: 0.2, y0: 0.55, x1: 0.64, y1: 0.48, p: 2.1 },
        { pheno: makePhenotype({ banana: [1, 0] }, 0.5), x0: 0.82, y0: 0.52, x1: 0.42, y1: 0.67, p: 0.8 },
        { pheno: makePhenotype({ pastel: [1, 1] }, 0.6), x0: 0.16, y0: 0.78, x1: 0.56, y1: 0.82, p: 1.9 },
        { pheno: makePhenotype({ piebald: [1, 1] }, 0.25), x0: 0.84, y0: 0.8, x1: 0.52, y1: 0.72, p: 2.8 },
      ];
      for (const s of crowd) {
        renderProceduralSnake(
          ctx,
          buildWaveRibbonSpine(size * s.x0, size * s.y0, size * s.x1, size * s.y1, size * 0.042, size * 0.044, s.p),
          s.pheno,
          { showShadow: true }
        );
      }
      break;
    }

    case 'ACH_FIRST_SALE': {
      drawBadgeBackdrop(ctx, size, '#293F5B', '#121B27', '#E6B85C', 'rgba(232, 184, 92, 0.2)');
      // Blue Jean Denim mascot snake coiled beside a minted vivarium gold coin
      const spine = buildCoilSpine(size * 0.47, size * 0.5, size * 0.43, size * 0.084, -0.35, Math.PI * 1.62);
      renderProceduralSnake(ctx, spine, JEAN_POOL_MASCOT_PHENOTYPE, { showShadow: true });

      // Warm brass coin badge in bottom-right
      const cx = size * 0.74;
      const cy = size * 0.74;
      const cr = size * 0.145;
      ctx.save();
      ctx.fillStyle = 'rgba(10, 8, 5, 0.55)';
      ctx.beginPath();
      ctx.arc(cx + 3, cy + 4, cr, 0, Math.PI * 2);
      ctx.fill();

      const coinGrad = ctx.createRadialGradient(cx - cr * 0.3, cy - cr * 0.3, cr * 0.1, cx, cy, cr);
      coinGrad.addColorStop(0, '#FCE49E');
      coinGrad.addColorStop(0.65, '#DFA848');
      coinGrad.addColorStop(1, '#9E6E24');
      ctx.fillStyle = coinGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4B3210';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#3B250A';
      ctx.font = `800 ${Math.round(cr * 1.25)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('$', cx, cy + 1);
      ctx.restore();
      break;
    }

    case 'ACH_WORKSHOP_PACK': {
      drawBadgeBackdrop(ctx, size, '#1D3E42', '#0E1C20', '#58C4BC', 'rgba(88, 196, 188, 0.24)');
      // Twin shop mascot snakes — Blue Jean Denim & Orange Apron Piebald in harmony
      const topSpine = buildWaveRibbonSpine(
        size * 0.18,
        size * 0.35,
        size * 0.82,
        size * 0.33,
        size * 0.078,
        size * 0.074,
        0.3
      );
      const botSpine = buildWaveRibbonSpine(
        size * 0.82,
        size * 0.67,
        size * 0.18,
        size * 0.69,
        size * 0.078,
        size * 0.074,
        0.3
      );
      renderProceduralSnake(ctx, topSpine, JEAN_POOL_MASCOT_PHENOTYPE, { showShadow: true });
      renderProceduralSnake(ctx, botSpine, HISS_DEPOT_MASCOT_PHENOTYPE, { showShadow: true });
      break;
    }
  }

  ctx.restore();
}

/**
 * Converts an unlocked color achievement canvas into a darkened monochrome locked variant
 * suitable for Steamworks Partner's "Locked Icon" upload slot.
 */
export function convertCanvasToLockedGrayscale(
  srcCanvas: HTMLCanvasElement,
  dstCanvas: HTMLCanvasElement
): void {
  dstCanvas.width = srcCanvas.width;
  dstCanvas.height = srcCanvas.height;
  const srcCtx = srcCanvas.getContext('2d');
  const dstCtx = dstCanvas.getContext('2d');
  if (!srcCtx || !dstCtx) return;

  const img = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    // Slightly dim and cool-tint for classic Steam locked-badge clarity
    const v = Math.max(0, Math.min(255, Math.round(lum * 0.62)));
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = Math.min(255, Math.round(v * 1.04));
  }
  dstCtx.putImageData(img, 0, 0);
}
