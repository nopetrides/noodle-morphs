import { getDerivedSnakeAnatomyMetrics } from './snakeAnatomyConfig';
import type { SnakeMotionMode, SnakeSpine, SpinePoint } from './types';

function smoothCos(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return 0.5 - 0.5 * Math.cos(c * Math.PI);
}

/**
 * Computes a mid-body girth multiplier in [0.84, 1.14] from a snake's lineage health & current vigour:
 * - Hearty high-vigour breeders (`lineageVigor > 100`, rested) look plumper ("thicc" adult build)
 * - Baseline healthy adults (`100 / 100`) render at `1.00` (~14.5:1 real ball python ratio)
 * - Fragile low-vigour or tired breeders render subtly sleeker (`~0.84–0.94`) while keeping skull/neck crisp.
 */
export function computeVigorGirthScale(lineageVigor = 100, currentVigor?: number): number {
  const safeMax = Math.max(20, Number.isFinite(lineageVigor) ? lineageVigor : 100);
  const lineageNorm = Math.max(-1, Math.min(1, (safeMax - 100) / 40));
  const curRatio =
    typeof currentVigor === 'number' && Number.isFinite(currentVigor)
      ? Math.max(0, Math.min(1, currentVigor / safeMax))
      : 1;
  const raw = 1.0 + lineageNorm * 0.12 - (1 - curRatio) * 0.08;
  return Math.max(0.84, Math.min(1.14, raw));
}

/**
 * Empirically fitted Ball Python (*Python regius*) anatomical body radius profile along normalized spine t in [0, 1].
 * Derived from top-down reference measurements (15.5–17.6:1 L:W, 0.57× skull, 0.35–0.39× slender neck,
 * plump posterior-shifted mid-body plateau, and crisp pointed tail taper).
 * Note: The rigid sculpted skull (`snakeRenderer.ts`) overlays t in [0, ~0.06], so nodes 0..1 stay tucked
 * seamlessly at neck-base width underneath the sculpted jaw cheeks.
 */
export function getBallPythonRadius(t: number, baseRadius: number, girthScale = 1.0): number {
  const c = Math.max(0, Math.min(1, t));
  const g = Math.max(0.8, Math.min(1.2, girthScale));
  const neckG = 0.85 + 0.15 * g;

  if (c < 0.05) {
    // Tucked skull/neck junction beneath the rigid sculpted V3 head
    return baseRadius * 0.34 * neckG;
  }
  if (c < 0.165) {
    // Crisp, natural slender ball python neck (matches Tile 4 Breeding Adult profile)
    const u = (c - 0.05) / 0.115;
    return baseRadius * (0.34 + 0.08 * u) * neckG;
  }
  if (c < 0.35) {
    // Smooth shoulder swell into plump heavy-bodied mid-section
    const u = (c - 0.165) / 0.185;
    const startR = 0.42 * neckG;
    return baseRadius * (startR + (1.0 * g - startR) * smoothCos(u));
  }
  if (c < 0.68) {
    // Broad adult ball python mid-body plateau
    const u = (c - 0.35) / 0.33;
    return baseRadius * (1.0 - 0.08 * Math.pow(u, 1.3)) * g;
  }
  if (c < 0.85) {
    // Posterior taper toward vent
    const u = (c - 0.68) / 0.17;
    const startR = 0.92 * g;
    const endR = 0.48 * g;
    return baseRadius * (startR + (endR - startR) * smoothCos(u));
  }
  // Crisp short pointed ball python tail taper
  const u = Math.max(0, Math.min(1, (c - 0.85) / 0.15));
  return baseRadius * Math.max(0.08, 0.48 * g * Math.pow(Math.max(0, 1 - u), 1.2));
}

/** Updates an existing spine's per-node radii in place when a snake's vigour/girth changes. */
export function applySpineGirthScale(spine: SnakeSpine, girthScale: number): void {
  const n = spine.points.length;
  if (n < 2) return;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    spine.points[i].radius = getBallPythonRadius(t, spine.baseRadius, girthScale);
  }
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Subdivides body points (node 1..N-1) along a smooth Catmull-Rom curve (~6x denser)
 * so ground-trail arc-length sampling never chugs across coarse segment-length chords.
 */
export function buildSmoothTrailFromPoints(
  points: SpinePoint[],
  subdivisions = 6
): Array<{ x: number; y: number }> {
  const body = points.slice(1);
  if (body.length < 2) return body.map((p) => ({ x: p.x, y: p.y }));

  const trail: Array<{ x: number; y: number }> = [{ x: body[0].x, y: body[0].y }];
  for (let i = 0; i < body.length - 1; i++) {
    const p0 = body[Math.max(0, i - 1)];
    const p1 = body[i];
    const p2 = body[i + 1];
    const p3 = body[Math.min(body.length - 1, i + 2)];

    for (let s = 1; s <= subdivisions; s++) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      trail.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  return trail;
}

export function createSpine(
  startX: number,
  startY: number,
  heading = 0,
  segmentCount?: number,
  segmentLength?: number,
  baseRadius?: number,
  girthScale = 1.0
): SnakeSpine {
  const anatomy = getDerivedSnakeAnatomyMetrics();
  const resolvedSegCount = segmentCount ?? anatomy.config.segmentCount;
  const resolvedBaseRad = baseRadius ?? anatomy.config.terrariumBaseRadius;
  const resolvedSegLen =
    segmentLength ??
    (segmentCount !== undefined || baseRadius !== undefined
      ? (anatomy.config.lengthToWidthRatio * 2 * resolvedBaseRad) / Math.max(1, resolvedSegCount - 1)
      : anatomy.terrariumSegmentLength);

  const points: SpinePoint[] = [];
  const fwdX = Math.cos(heading);
  const fwdY = Math.sin(heading);
  const backX = -fwdX;
  const backY = -fwdY;
  const perpX = -backY;
  const perpY = backX;

  for (let i = 0; i < resolvedSegCount; i++) {
    const t = i / Math.max(1, resolvedSegCount - 1);
    if (i === 0) {
      // Node 0: rigid snout positioned directly ahead of the head pivot (node 1)
      points.push({
        x: startX + fwdX * resolvedSegLen,
        y: startY + fwdY * resolvedSegLen,
        angle: heading,
        radius: getBallPythonRadius(t, resolvedBaseRad, girthScale),
      });
    } else if (i === 1) {
      // Node 1: rigid cranium / head pivot center
      points.push({
        x: startX,
        y: startY,
        angle: heading,
        radius: getBallPythonRadius(t, resolvedBaseRad, girthScale),
      });
    } else {
      // Nodes 2..N-1: gentle smooth-onset S-curve (tapered near neck so node 1->2 never kinks)
      const bodyIndex = i - 1;
      const bodyT = bodyIndex / Math.max(1, resolvedSegCount - 2);
      const neckEase = Math.min(1, bodyT / 0.25);
      const smoothEase = neckEase * neckEase * (3 - 2 * neckEase);
      const wave = Math.sin(bodyT * Math.PI * 2.1) * resolvedSegLen * 1.65 * smoothEase;
      points.push({
        x: startX + backX * bodyIndex * resolvedSegLen * 0.96 + perpX * wave,
        y: startY + backY * bodyIndex * resolvedSegLen * 0.96 + perpY * wave,
        angle: heading,
        radius: getBallPythonRadius(t, resolvedBaseRad, girthScale),
      });
    }
  }

  // Enforce rigid snout + exact distance & angular constraints down the body
  solveDistanceAndAngleConstraints(points, resolvedSegLen, 0.46);

  // Seed smooth dense ground-space path history directly from initial headPivot (node 1) back to tail
  const trail = buildSmoothTrailFromPoints(points, 6);

  return {
    points,
    trail,
    segmentLength: resolvedSegLen,
    baseRadius: resolvedBaseRad,
    maxTurnAngle: 0.46,
    heading,
    slitherPhase: 0,
    tongueTimer: 1.5 + Math.random() * 4,
    tongueActive: 0,
    wobblePhase: Math.random() * Math.PI * 2,
  };
}

/**
 * Monotonically samples a point at exact arc-length `targetDist` backward along `trail`
 * (index 0 = headPivot). Never jumps across U-turns or self-intersections.
 */
function sampleTrailAtArcLength(
  trail: Array<{ x: number; y: number }>,
  targetDist: number
): { x: number; y: number } | null {
  if (trail.length === 0) return null;
  if (targetDist <= 0) return { x: trail[0].x, y: trail[0].y };

  let accumulated = 0;
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (accumulated + segLen >= targetDist && segLen > 1e-6) {
      const t = (targetDist - accumulated) / segLen;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    accumulated += segLen;
  }
  return null;
}

/**
 * Core procedural animation constraint solver (Argonaut technique) with rigid skull pivot:
 * - Node 1 is the cranium/head pivot; Node 0 (snout) is rigidly locked ahead of Node 1
 *   at exact `segmentLength` along `points[1].angle` so the nose never bends away from the head.
 * - Nodes 2..N-1 follow with exact distance constraints and clamped angular turn limits.
 */
export function solveDistanceAndAngleConstraints(
  points: SpinePoint[],
  segmentLength: number,
  maxTurnAngle: number
): void {
  if (points.length < 2) return;

  // Rigidly lock snout (node 0) directly in front of head pivot (node 1)
  const snout = points[0];
  const headPivot = points[1];
  snout.angle = headPivot.angle;
  snout.x = headPivot.x + Math.cos(headPivot.angle) * segmentLength;
  snout.y = headPivot.y + Math.sin(headPivot.angle) * segmentLength;

  // Solve flexible neck & body chain starting from node 2 behind the rigid skull
  for (let i = 2; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];

    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const dist = Math.hypot(dx, dy);

    // Angle pointing from prev -> curr (back along body)
    let backAngle = dist > 1e-5 ? Math.atan2(dy, dx) : prev.angle + Math.PI;

    // Reference backward angle of parent segment
    const parentBackAngle =
      i === 2
        ? headPivot.angle + Math.PI
        : Math.atan2(prev.y - points[i - 2].y, prev.x - points[i - 2].x);

    const delta = normalizeAngle(backAngle - parentBackAngle);
    // Physical thickness-based curvature limit: slender neck & tail curl tightly, while extra-plump mid-body bends in broader sweeping arcs!
    const localR = Math.max(2, (prev.radius + curr.radius) * 0.5);
    const thicknessTurnLimit = segmentLength / (localR * 1.5);
    const effectiveMaxTurn = Math.min(maxTurnAngle, Math.max(0.34, thicknessTurnLimit));
    if (Math.abs(delta) > effectiveMaxTurn) {
      // Guard against ±π sign-flip discontinuity: if a segment ever approaches opposite
      // alignment, preserve its previous bend side rather than teleporting across the body.
      let bendSign = Math.sign(delta);
      if (Math.abs(delta) > Math.PI * 0.85 || bendSign === 0) {
        const prevBackAngle = normalizeAngle(curr.angle + Math.PI);
        const prevDelta = normalizeAngle(prevBackAngle - parentBackAngle);
        bendSign = prevDelta >= 0 ? 1 : -1;
      }
      backAngle = parentBackAngle + bendSign * effectiveMaxTurn;
    }

    curr.x = prev.x + Math.cos(backAngle) * segmentLength;
    curr.y = prev.y + Math.sin(backAngle) * segmentLength;
    // Forward tangent angle (pointing toward head)
    curr.angle = normalizeAngle(backAngle + Math.PI);
  }
}

export interface StepSpineOptions {
  targetX: number;
  targetY: number;
  speed: number;
  dt: number;
  isResting?: boolean;
  isUpsideDown?: boolean;
  /** Optional explicit motion behavior; defaults to 'rest' when isResting, else 'slither' */
  motionMode?: SnakeMotionMode;
  bounds?: { minX: number; maxX: number; minY: number; maxY: number };
}

function tickTongue(spine: SnakeSpine, dt: number, rateMultiplier = 1): void {
  if (spine.tongueActive > 0) {
    spine.tongueActive = Math.max(0, spine.tongueActive - dt);
  } else {
    spine.tongueTimer -= dt * rateMultiplier;
    if (spine.tongueTimer <= 0) {
      spine.tongueActive = 0.42;
      spine.tongueTimer = 3.2 + Math.random() * 5.5;
    }
  }
}

/**
 * Advances the lifted neck (`anchorIdx - 1` down to `1`) using true Forward Kinematics (FK)
 * up the chain from the planted shoulder (`anchorIdx`): rotating any lower neck joint
 * naturally rotates every node above it including where the head is facing.
 * Returns the maximum absolute relative joint bend across the neck/head after stepping.
 */
function stepNeckForwardKinematics(
  spine: SnakeSpine,
  anchorIdx: number,
  targetTotalPan: number,
  targetHeadLead: number,
  maxJointRot: number,
  maxHeadRelRot: number,
  dt: number,
  isUpsideDown: boolean
): number {
  const pts = spine.points;
  const segLen = spine.segmentLength;
  const anchorPt = pts[anchorIdx];
  const neckCount = Math.max(1, anchorIdx - 1);

  // Measure exact current segment directions & relative joint bends up the chain (zero snap!)
  const curSegAngles: number[] = new Array(anchorIdx + 1);
  curSegAngles[anchorIdx] = anchorPt.angle;
  for (let i = anchorIdx - 1; i >= 1; i--) {
    const parent = pts[i + 1];
    const dx = pts[i].x - parent.x;
    const dy = pts[i].y - parent.y;
    curSegAngles[i] = Math.hypot(dx, dy) > 1e-5 ? Math.atan2(dy, dx) : curSegAngles[i + 1];
  }
  const curHeadRel = normalizeAngle(pts[1].angle - curSegAngles[1]);

  // Distribute targetTotalPan smoothly across neck joints (tapered gently near shoulder & tip)
  // while staying strictly inside smooth curvature bounds (`maxTurnAngle * 0.58`)
  const maxSmoothJointBend = spine.maxTurnAngle * 0.58;
  let weightSum = 0;
  const weights: number[] = new Array(anchorIdx);
  for (let i = anchorIdx - 1; i >= 1; i--) {
    const u = (anchorIdx - i) / neckCount; // 0 near shoulder -> 1 at head
    const w = 0.65 + 0.7 * Math.sin(u * Math.PI);
    weights[i] = w;
    weightSum += w;
  }

  let accumAngle = anchorPt.angle;
  let maxAbsBend = 0;
  for (let i = anchorIdx - 1; i >= 1; i--) {
    const curRel = normalizeAngle(curSegAngles[i] - curSegAngles[i + 1]);
    const rawTargetRel = (targetTotalPan * weights[i]) / Math.max(1e-5, weightSum);
    const targetRel = Math.max(-maxSmoothJointBend, Math.min(maxSmoothJointBend, rawTargetRel));
    const diff = targetRel - curRel;
    const nextRel = curRel + Math.max(-maxJointRot, Math.min(maxJointRot, diff));
    if (Math.abs(nextRel) > maxAbsBend) maxAbsBend = Math.abs(nextRel);

    // Propagate rotation UP the chain: lower neck bends directly rotate upper neck & head!
    accumAngle = normalizeAngle(accumAngle + nextRel);
    pts[i].x = pts[i + 1].x + Math.cos(accumAngle) * segLen;
    pts[i].y = pts[i + 1].y + Math.sin(accumAngle) * segLen;
    pts[i].angle = accumAngle;
  }

  // Head faces along the accumulated neck tip angle + smooth relative head look lead
  // Spider wobble adds a gentle dual-harmonic stargazing micro-tilt strictly inside maxHeadRel (zero spine snap)
  spine.wobblePhase += dt * 3.0;
  const wobble = isUpsideDown
    ? Math.sin(spine.wobblePhase) * 0.13 + Math.sin(spine.wobblePhase * 0.43) * 0.05
    : 0;
  const maxHeadRel = spine.maxTurnAngle * 0.44;
  const clampedTargetHeadRel = Math.max(-maxHeadRel, Math.min(maxHeadRel, targetHeadLead + wobble));
  const headRelDiff = clampedTargetHeadRel - curHeadRel;
  const nextHeadRel = curHeadRel + Math.max(-maxHeadRelRot, Math.min(maxHeadRelRot, headRelDiff));
  if (Math.abs(nextHeadRel) > maxAbsBend) maxAbsBend = Math.abs(nextHeadRel);

  pts[1].angle = normalizeAngle(accumAngle + nextHeadRel);

  // Rigidly lock snout (node 0) ahead of head pivot (node 1)
  pts[0].angle = pts[1].angle;
  pts[0].x = pts[1].x + Math.cos(pts[1].angle) * segLen;
  pts[0].y = pts[1].y + Math.sin(pts[1].angle) * segLen;

  spine.heading = pts[1].angle;
  spine.trail = buildSmoothTrailFromPoints(pts, 6);
  return maxAbsBend;
}

/**
 * Periscoping / Looking Around:
 * Keeps posterior body nodes (`anchorIdx..N-1`) completely planted on the substrate while
 * the lifted neck & head (`0..anchorIdx-1`) glance in small increments via Forward Kinematics
 * with a gently underdamped muscular spring (slight overshoot & stabilization wobble) and
 * randomized look/pause durations.
 */
function stepPeriscopePose(
  spine: SnakeSpine,
  targetX: number,
  targetY: number,
  dt: number,
  isUpsideDown: boolean
): void {
  const pts = spine.points;
  const n = pts.length;
  if (n < 12) return;

  const anchorIdx = Math.min(getDerivedSnakeAnatomyMetrics().periscopeAnchorIndex, Math.max(5, n - 6));
  const anchorPt = pts[anchorIdx];
  const baseAxis = spine.anchorAngle ?? anchorPt.angle;
  const phase = spine.motionPhase ?? 0;

  // Randomized look / pause sub-state machine with small curious glance increments
  let subTimer = (spine.periscopeSubTimer ?? 0) - dt;
  let isPaused = spine.periscopeIsPaused ?? false;
  let currentPan = spine.periscopePan ?? 0;
  let panVel = spine.periscopePanVel ?? 0;
  let targetPan = spine.periscopeTargetPan ?? currentPan;

  if (subTimer <= 0) {
    isPaused = !isPaused;
    if (isPaused) {
      // Random calm pause duration (1.0s .. 3.0s) — let residual spring velocity gently settle!
      subTimer = 1.0 + Math.random() * 2.0;
      targetPan = currentPan;
    } else {
      // Small incremental glance (0.14 .. 0.34 rad step) for a random duration (1.6s .. 3.6s)
      subTimer = 1.6 + Math.random() * 2.0;
      const toTarget = Math.atan2(targetY - anchorPt.y, targetX - anchorPt.x);
      const targetBias = Math.max(-0.18, Math.min(0.18, normalizeAngle(toTarget - baseAxis) * 0.25));
      // Bias back toward center if already near an extreme, otherwise glance either side
      const dir =
        currentPan > 0.42
          ? -1
          : currentPan < -0.42
            ? 1
            : Math.random() < 0.62
              ? currentPan >= 0
                ? -1
                : 1
              : currentPan >= 0
                ? 1
                : -1;
      const stepMag = 0.14 + Math.random() * 0.2;
      targetPan = Math.max(-0.68, Math.min(0.68, currentPan + dir * stepMag + targetBias * 0.35));
    }
  }

  // Gently underdamped muscular spring (omega = 1.85, zeta = 0.62 -> subtle ~8% overshoot & stabilization wobble)
  // Clamped angular velocity (<= 0.30 rad/s) prevents the neck lever arm from whipping the head!
  const omega = 1.85;
  const zeta = 0.62;
  const accel = omega * omega * (targetPan - currentPan) - 2 * zeta * omega * panVel;
  panVel = Math.max(-0.3, Math.min(0.3, panVel + accel * dt));
  currentPan = Math.max(-0.78, Math.min(0.78, currentPan + panVel * dt));

  spine.periscopeSubTimer = subTimer;
  spine.periscopeIsPaused = isPaused;
  spine.periscopePan = currentPan;
  spine.periscopePanVel = panVel;
  spine.periscopeTargetPan = targetPan;

  // Subtle floating stabilization micro-wobble since the lifted neck is not planted on the ground
  const floatWobble = Math.sin(phase * 2.15) * 0.016 + Math.sin(phase * 3.7 + 1.1) * 0.008;
  const lookLead = Math.max(-0.16, Math.min(0.16, panVel * 0.42 + floatWobble * 1.6));

  stepNeckForwardKinematics(
    spine,
    anchorIdx,
    currentPan + floatWobble,
    lookLead,
    0.16 * dt,
    0.35 * dt,
    dt,
    isUpsideDown
  );

  tickTongue(spine, dt, isPaused ? 0.9 : 1.45);
}

export function stepSpine(spine: SnakeSpine, opts: StepSpineOptions): void {
  const { targetX, targetY, speed, dt, isResting = false, isUpsideDown = false, motionMode, bounds } =
    opts;
  const headPivot = spine.points[1] ?? spine.points[0];
  if (!headPivot) return;

  const effectiveMode: SnakeMotionMode = motionMode ?? (isResting ? 'rest' : 'slither');
  const prevMode: SnakeMotionMode = spine.motionMode ?? 'slither';

  if (effectiveMode !== prevMode) {
    spine.motionMode = effectiveMode;
    spine.motionPhase = 0;
    const n = spine.points.length;

    if (effectiveMode === 'periscope') {
      const anchorIdx = Math.min(getDerivedSnakeAnatomyMetrics().periscopeAnchorIndex, Math.max(5, n - 6));
      const anchorPt = spine.points[anchorIdx];
      spine.anchorAngle = anchorPt.angle;
      // Sum actual current relative neck bends so FK starts at the exact current pose (zero snap!)
      let curTotalBend = 0;
      let prevA = anchorPt.angle;
      for (let i = anchorIdx - 1; i >= 1; i--) {
        const dx = spine.points[i].x - spine.points[i + 1].x;
        const dy = spine.points[i].y - spine.points[i + 1].y;
        const segA = Math.hypot(dx, dy) > 1e-5 ? Math.atan2(dy, dx) : prevA;
        curTotalBend += normalizeAngle(segA - prevA);
        prevA = segA;
      }
      const initPan = Math.max(-0.72, Math.min(0.72, curTotalBend));
      spine.periscopePan = initPan;
      spine.periscopePanVel = 0;
      spine.periscopeTargetPan = initPan;
      // Begin with a brief natural pause (0.4s .. 1.0s) before calmly glancing
      spine.periscopeIsPaused = true;
      spine.periscopeSubTimer = 0.4 + Math.random() * 0.6;
    } else {
      // Returning to ground slither/rest: resync heading & smooth breadcrumb trail
      spine.heading = headPivot.angle;
      spine.trail = buildSmoothTrailFromPoints(spine.points, 6);
    }
  }

  spine.motionPhase = (spine.motionPhase ?? 0) + dt;
  const elevTarget = effectiveMode === 'periscope' ? 1 : 0;
  // Slow, calm elevation ramp (~1.6s to lower smoothly back to the floor)
  const elevRate = effectiveMode === 'periscope' ? 2.4 : 1.6;
  const nextElev =
    (spine.headElevation ?? 0) + (elevTarget - (spine.headElevation ?? 0)) * (1 - Math.exp(-dt * elevRate));
  spine.headElevation = nextElev < 0.002 ? 0 : nextElev;

  if (effectiveMode === 'periscope') {
    stepPeriscopePose(spine, targetX, targetY, dt, isUpsideDown);
    return;
  }

  // Dramatically slowed, lever-safe return to smooth path before resuming ground slither:
  // Linearly rate-limits angular return (<= 0.20 rad/s -> head moves <= ~17 px/s!) until
  // BOTH head elevation is lowered AND the neck is calmly aligned with the body curve.
  const currentPan = spine.periscopePan ?? 0;
  const needsSettle =
    spine.points.length >= 12 &&
    ((spine.headElevation ?? 0) > 0.06 || Math.abs(currentPan) > 0.14);
  if (needsSettle) {
    const anchorIdx = Math.min(
      getDerivedSnakeAnatomyMetrics().periscopeAnchorIndex,
      Math.max(5, spine.points.length - 6)
    );
    const maxSettlePanStep = 0.2 * dt;
    const nextPan =
      Math.abs(currentPan) <= maxSettlePanStep
        ? 0
        : currentPan - Math.sign(currentPan) * maxSettlePanStep;
    spine.periscopePan = nextPan;
    spine.periscopePanVel = 0;
    stepNeckForwardKinematics(
      spine,
      anchorIdx,
      nextPan,
      0,
      0.16 * dt,
      0.32 * dt,
      dt,
      isUpsideDown
    );
    tickTongue(spine, dt, 0.7);
    return;
  }

  const dx = targetX - headPivot.x;
  const dy = targetY - headPivot.y;
  const distToTarget = Math.hypot(dx, dy);

  // Start with normalized desire toward target
  let dirX = distToTarget > 1e-4 ? dx / distToTarget : Math.cos(spine.heading);
  let dirY = distToTarget > 1e-4 ? dy / distToTarget : Math.sin(spine.heading);
  let wallUrgency = 0;

  // Smooth anticipatory wall-avoidance steering (never teleports heading on wall contact)
  let padX = 0;
  let padY = 0;
  if (bounds) {
    const spanX = Math.max(1, bounds.maxX - bounds.minX);
    const spanY = Math.max(1, bounds.maxY - bounds.minY);
    const idealPad = spine.baseRadius * 1.35 + spine.segmentLength;
    padX = Math.min(idealPad, spanX * 0.32);
    padY = Math.min(idealPad, spanY * 0.32);

    const safeMinX = bounds.minX + padX;
    const safeMaxX = bounds.maxX - padX;
    const safeMinY = bounds.minY + padY;
    const safeMaxY = bounds.maxY - padY;

    const marginX = Math.max(12, Math.min(56, (safeMaxX - safeMinX) * 0.35));
    const marginY = Math.max(10, Math.min(48, (safeMaxY - safeMinY) * 0.35));

    let avoidX = 0;
    let avoidY = 0;
    if (headPivot.x < safeMinX + marginX) {
      const t = Math.min(1, Math.max(0, (safeMinX + marginX - headPivot.x) / marginX));
      avoidX += t * t * 2.6;
      wallUrgency = Math.max(wallUrgency, t);
    } else if (headPivot.x > safeMaxX - marginX) {
      const t = Math.min(1, Math.max(0, (headPivot.x - (safeMaxX - marginX)) / marginX));
      avoidX -= t * t * 2.6;
      wallUrgency = Math.max(wallUrgency, t);
    }

    if (headPivot.y < safeMinY + marginY) {
      const t = Math.min(1, Math.max(0, (safeMinY + marginY - headPivot.y) / marginY));
      avoidY += t * t * 2.6;
      wallUrgency = Math.max(wallUrgency, t);
    } else if (headPivot.y > safeMaxY - marginY) {
      const t = Math.min(1, Math.max(0, (headPivot.y - (safeMaxY - marginY)) / marginY));
      avoidY -= t * t * 2.6;
      wallUrgency = Math.max(wallUrgency, t);
    }

    if (avoidX !== 0 || avoidY !== 0) {
      dirX += avoidX;
      dirY += avoidY;
    }
  }

  const desiredAngle =
    Math.hypot(dirX, dirY) > 1e-4 ? Math.atan2(dirY, dirX) : spine.heading;
  const angleDiff = normalizeAngle(desiredAngle - spine.heading);

  // Calm ball python turn speed, gently boosted when curving away from glass
  const baseSteerRate = isResting ? 1.15 : 2.1;
  const maxSteerRate = baseSteerRate + wallUrgency * 1.4;
  const steerStep = Math.max(-maxSteerRate * dt, Math.min(maxSteerRate * dt, angleDiff));
  spine.heading = normalizeAngle(spine.heading + steerStep);

  // Slither undulation synced to movement speed
  const activeSpeed = isResting
    ? speed * 0.16
    : distToTarget < 18
      ? speed * 0.25
      : speed;

  // Advance head S-weave phase proportionally to ground distance traveled using anatomy-derived slither rate
  const slitherPhaseRate = getDerivedSnakeAnatomyMetrics().slitherPhaseRate;
  spine.slitherPhase += dt * (isResting ? 0.3 : activeSpeed * slitherPhaseRate);
  spine.wobblePhase += dt * 4.2;

  // Fluid ground-carving open-S head weave + subtle behavioral Spider head micro-sway
  // Gently dampen lateral weave when curving tightly along glass borders or resting
  const slitherAmp = (isResting ? 0.1 : 0.54) * (1 - wallUrgency * 0.72);
  const wobbleScale = (isResting ? 0.25 : 1) * (1 - wallUrgency * 0.5);
  const wobbleOffset = isUpsideDown
    ? (Math.sin(spine.wobblePhase) * 0.14 + Math.sin(spine.wobblePhase * 0.53) * 0.05) * wobbleScale
    : 0;
  let desiredMoveAngle = normalizeAngle(
    spine.heading + Math.sin(spine.slitherPhase) * slitherAmp + wobbleOffset
  );

  // Keep desired head orientation strictly inside natural neck bend limit relative to node 2 -> node 1
  // (strictly < maxTurnAngle so solveDistanceAndAngleConstraints never yanks node 2 off the trail)
  if (spine.points.length >= 3) {
    const neck = spine.points[2];
    const neckForward = Math.atan2(headPivot.y - neck.y, headPivot.x - neck.x);
    const neckDelta = normalizeAngle(desiredMoveAngle - neckForward);
    const maxNeckFold = spine.maxTurnAngle * 0.82;
    if (Math.abs(neckDelta) > maxNeckFold) {
      desiredMoveAngle = normalizeAngle(neckForward + Math.sign(neckDelta) * maxNeckFold);
    }
  }

  // Smoothly rate-limit head pivot rotation per frame AND bound ground-track curvature
  // so the recorded trail never bends tighter than maxTurnAngle per segmentLength
  const headDelta = normalizeAngle(desiredMoveAngle - headPivot.angle);
  const stepDist = Math.max(0.2, activeSpeed * dt);
  const curvatureHeadLimit = (stepDist / Math.max(1, spine.segmentLength)) * spine.maxTurnAngle * 0.72;
  const maxHeadStep = Math.min(4.6 * dt, spine.maxTurnAngle * 0.42, curvatureHeadLimit);
  const clampedHeadStep = Math.max(-maxHeadStep, Math.min(maxHeadStep, headDelta));
  const nextHeadAngle = normalizeAngle(headPivot.angle + clampedHeadStep);

  // Advance and pivot around node 1 (the skull center), carrying the snout rigidly ahead
  const prevHeadX = headPivot.x;
  const prevHeadY = headPivot.y;
  headPivot.angle = nextHeadAngle;
  headPivot.x += Math.cos(nextHeadAngle) * activeSpeed * dt;
  headPivot.y += Math.sin(nextHeadAngle) * activeSpeed * dt;

  // Soft positional clamp only — if wall contact redirects motion, smoothly align head angle
  let wasClamped = false;
  if (bounds) {
    const safeMinX = bounds.minX + padX;
    const safeMaxX = bounds.maxX - padX;
    const safeMinY = bounds.minY + padY;
    const safeMaxY = bounds.maxY - padY;
    if (headPivot.x < safeMinX) {
      headPivot.x = safeMinX;
      wasClamped = true;
    } else if (headPivot.x > safeMaxX) {
      headPivot.x = safeMaxX;
      wasClamped = true;
    }
    if (headPivot.y < safeMinY) {
      headPivot.y = safeMinY;
      wasClamped = true;
    } else if (headPivot.y > safeMaxY) {
      headPivot.y = safeMaxY;
      wasClamped = true;
    }
  }

  const headMoved = Math.hypot(headPivot.x - prevHeadX, headPivot.y - prevHeadY);

  // Ground-referenced path following: record headPivot's exact ground track and pull body
  // segments monotonically along the head's ground coordinates so curves stay pinned to the substrate.
  if (!spine.trail || spine.trail.length === 0) {
    spine.trail = buildSmoothTrailFromPoints(spine.points, 6);
  }

  if (wasClamped) {
    // During tight glass wall contact, rely on smooth constraint following and resync a smooth dense trail
    solveDistanceAndAngleConstraints(spine.points, spine.segmentLength, spine.maxTurnAngle);
    spine.trail = buildSmoothTrailFromPoints(spine.points, 6);
  } else {
    if (headMoved > 1e-4) {
      const first = spine.trail[0];
      const second = spine.trail[1];
      const distFromSecond = second
        ? Math.hypot(headPivot.x - second.x, headPivot.y - second.y)
        : Infinity;

      if (!first || distFromSecond >= 1.5) {
        spine.trail.unshift({ x: headPivot.x, y: headPivot.y });
      } else {
        first.x = headPivot.x;
        first.y = headPivot.y;
      }

      // Sample body segments monotonically along the head's ground trail
      for (let i = 2; i < spine.points.length; i++) {
        const sampled = sampleTrailAtArcLength(spine.trail, (i - 1) * spine.segmentLength);
        if (sampled) {
          spine.points[i].x = sampled.x;
          spine.points[i].y = sampled.y;
        }
      }

      // Trim trail beyond body length + a small buffer so memory stays bounded O(N)
      const maxTrailLen = (spine.points.length + 2) * spine.segmentLength;
      let totalLen = 0;
      for (let i = 1; i < spine.trail.length; i++) {
        totalLen += Math.hypot(
          spine.trail[i].x - spine.trail[i - 1].x,
          spine.trail[i].y - spine.trail[i - 1].y
        );
        if (totalLen > maxTrailLen) {
          spine.trail.length = i + 1;
          break;
        }
      }
    }

    // Lock snout ahead of head pivot and verify exact segment distances & angular bounds
    solveDistanceAndAngleConstraints(spine.points, spine.segmentLength, spine.maxTurnAngle);
  }

  // Tongue flick timer
  if (spine.tongueActive > 0) {
    spine.tongueActive = Math.max(0, spine.tongueActive - dt);
  } else {
    spine.tongueTimer -= dt;
    if (spine.tongueTimer <= 0) {
      spine.tongueActive = 0.42;
      spine.tongueTimer = 3.2 + Math.random() * 5.5;
    }
  }
}

export interface OutlineGeometry {
  left: Array<{ x: number; y: number }>;
  right: Array<{ x: number; y: number }>;
  headCap: Array<{ x: number; y: number }>;
  tailCap: Array<{ x: number; y: number }>;
}

/**
 * Generates smooth left/right boundary points and rounded snout/tail caps
 * by projecting along each spine segment's normal vector (Argonaut skinning step).
 */
export function computeOutlineGeometry(spine: SnakeSpine): OutlineGeometry {
  const pts = spine.points;
  const left: Array<{ x: number; y: number }> = [];
  const right: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const normalX = -Math.sin(p.angle);
    const normalY = Math.cos(p.angle);
    left.push({
      x: p.x + normalX * p.radius,
      y: p.y + normalY * p.radius,
    });
    right.push({
      x: p.x - normalX * p.radius,
      y: p.y - normalY * p.radius,
    });
  }

  const snout = pts[0];
  const headCap: Array<{ x: number; y: number }> = [];
  const snoutStretch = 1.15;
  for (let s = 1; s <= 5; s++) {
    const a = snout.angle - Math.PI / 2 + (s / 6) * Math.PI;
    const isFront = Math.cos(a - snout.angle);
    const r = snout.radius * (1 + Math.max(0, isFront) * (snoutStretch - 1));
    headCap.push({
      x: snout.x + Math.cos(a) * r,
      y: snout.y + Math.sin(a) * r,
    });
  }

  const tail = pts[pts.length - 1];
  const tailCap: Array<{ x: number; y: number }> = [];
  for (let s = 1; s <= 3; s++) {
    const a = tail.angle + Math.PI / 2 + (s / 4) * Math.PI;
    tailCap.push({
      x: tail.x + Math.cos(a) * tail.radius * 1.15,
      y: tail.y + Math.sin(a) * tail.radius * 1.15,
    });
  }

  return { left, right, headCap, tailCap };
}

export function hitTestSpine(spine: SnakeSpine, x: number, y: number, extraPadding = 10): boolean {
  for (let i = 0; i < spine.points.length; i++) {
    const p = spine.points[i];
    const d = Math.hypot(x - p.x, y - p.y);
    if (d <= p.radius + extraPadding) {
      return true;
    }
  }
  return false;
}
