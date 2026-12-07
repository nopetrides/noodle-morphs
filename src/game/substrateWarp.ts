import type { PropWarpCapsule } from './terrariumProps';
import type { TerrariumSettings } from './terrariumTheme';

export interface WarpSpineSource {
  points: ReadonlyArray<{ x: number; y: number; radius: number }>;
}

export interface SubstrateWarper {
  uploadTexture: (source: HTMLCanvasElement) => void;
  render: (
    worldWidth: number,
    worldHeight: number,
    spines: readonly WarpSpineSource[],
    settings: TerrariumSettings,
    propCapsules?: readonly PropWarpCapsule[]
  ) => void;
  dispose: () => void;
}

const MAX_SEGMENTS = 64;
const SEGMENTS_PER_SNAKE = 8;

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;

uniform sampler2D u_tex;
uniform vec2 u_worldSize;
uniform int u_segCount;
uniform vec4 u_segAB[${MAX_SEGMENTS}];
uniform float u_segRadius[${MAX_SEGMENTS}];
uniform float u_warpStrength;
uniform float u_warpRadius;
uniform float u_rimShading;

varying vec2 v_uv;

void main() {
  if (u_segCount <= 0 || u_warpStrength <= 0.01) {
    gl_FragColor = texture2D(u_tex, v_uv);
    return;
  }

  vec2 p = v_uv * u_worldSize;
  vec2 totalPush = vec2(0.0);
  float maxInfluence = 0.0;
  float maxBerm = 0.0;

  for (int i = 0; i < ${MAX_SEGMENTS}; i++) {
    if (i >= u_segCount) break;
    vec4 seg = u_segAB[i];
    vec2 a = seg.xy;
    vec2 b = seg.zw;
    float r = u_segRadius[i];
    float halo = r * u_warpRadius;

    // Fast AABB reject before segment math
    vec2 segMin = min(a, b) - vec2(halo);
    vec2 segMax = max(a, b) + vec2(halo);
    if (p.x < segMin.x || p.x > segMax.x || p.y < segMin.y || p.y > segMax.y) {
      continue;
    }

    vec2 ab = b - a;
    float abLen2 = dot(ab, ab);
    float h = abLen2 > 0.0001 ? clamp(dot(p - a, ab) / abLen2, 0.0, 1.0) : 0.0;
    vec2 closest = a + ab * h;
    vec2 diff = p - closest;
    float dist = length(diff);

    if (dist < halo && dist > 0.001) {
      float t = dist / halo;
      // Smooth outward parting curve: strong near snake flanks, 0 at halo edge
      float falloff = (1.0 - t) * (1.0 - t);
      vec2 dir = diff / dist;
      totalPush += dir * (falloff * u_warpStrength);
      if (falloff > maxInfluence) maxInfluence = falloff;

      // Subtle bunched-mulch berm highlight just outside the snake flank
      float flankPos = clamp((dist - r * 0.85) / max(1.0, halo - r * 0.85), 0.0, 1.0);
      float berm = sin(flankPos * 3.14159265) * (1.0 - flankPos * 0.45);
      if (berm > maxBerm) maxBerm = berm;
    }
  }

  // Cap combined push so overlapping snakes never fold the substrate harshly
  float pushLen = length(totalPush);
  float maxAllowed = u_warpStrength * 1.45;
  if (pushLen > maxAllowed) {
    totalPush *= (maxAllowed / pushLen);
  }

  // Inverse warp: sample inward toward the snake so wood chips visibly part & bulge outward
  vec2 warpedUv = clamp((p - totalPush) / u_worldSize, vec2(0.001), vec2(0.999));
  vec4 color = texture2D(u_tex, warpedUv);

  // Optional subtle compressed-mulch berm & crease shading to accentuate the parting
  if (u_rimShading > 0.005 && maxInfluence > 0.005) {
    float crease = smoothstep(0.52, 0.95, maxInfluence) * 0.24 * u_rimShading;
    float lift = maxBerm * 0.14 * u_rimShading;
    color.rgb *= (1.0 - crease + lift);
  }

  gl_FragColor = color;
}
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * Creates a lightweight 1-quad WebGL1 substrate warper that parts the baked wood-chip
 * texture smoothly around active snake silhouettes at ~0.05 ms/frame on GPU.
 * Returns null if WebGL is unavailable so the caller can fall back to static 2D rendering.
 */
export function createSubstrateWarper(canvas: HTMLCanvasElement): SubstrateWarper | null {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: 'default',
  });
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const quadBuffer = gl.createBuffer();
  if (!quadBuffer) {
    gl.deleteProgram(program);
    return null;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
    gl.STATIC_DRAW
  );

  const texture = gl.createTexture();
  if (!texture) {
    gl.deleteBuffer(quadBuffer);
    gl.deleteProgram(program);
    return null;
  }
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const aPos = gl.getAttribLocation(program, 'a_pos');
  const uTex = gl.getUniformLocation(program, 'u_tex');
  const uWorldSize = gl.getUniformLocation(program, 'u_worldSize');
  const uSegCount = gl.getUniformLocation(program, 'u_segCount');
  const uSegAB = gl.getUniformLocation(program, 'u_segAB');
  const uSegRadius = gl.getUniformLocation(program, 'u_segRadius');
  const uWarpStrength = gl.getUniformLocation(program, 'u_warpStrength');
  const uWarpRadius = gl.getUniformLocation(program, 'u_warpRadius');
  const uRimShading = gl.getUniformLocation(program, 'u_rimShading');

  // Reusable typed arrays (zero per-frame heap allocations)
  const segABData = new Float32Array(MAX_SEGMENTS * 4);
  const segRadiusData = new Float32Array(MAX_SEGMENTS);
  let hasTexture = false;

  return {
    uploadTexture(source: HTMLCanvasElement) {
      if (source.width === 0 || source.height === 0) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      hasTexture = true;
    },

    render(
      worldWidth: number,
      worldHeight: number,
      spines: readonly WarpSpineSource[],
      settings: TerrariumSettings,
      propCapsules?: readonly PropWarpCapsule[]
    ) {
      if (!hasTexture || canvas.width === 0 || canvas.height === 0) return;

      let segCount = 0;
      const strength = Math.max(0, settings.warpStrength ?? 0);
      if (strength > 0.01) {
        // Static embedded floor props first (rocks, water bowls sitting IN the mulch)
        if (propCapsules) {
          for (let p = 0; p < propCapsules.length && segCount < MAX_SEGMENTS; p++) {
            const cap = propCapsules[p];
            if (cap.strengthScale <= 0.02) continue;
            const base = segCount * 4;
            segABData[base] = cap.ax;
            segABData[base + 1] = cap.ay;
            segABData[base + 2] = cap.bx;
            segABData[base + 3] = cap.by;
            // Scale effective radius gently by embedStrength so embedded props part chips cleanly
            segRadiusData[segCount] = cap.radius * (0.72 + 0.32 * cap.strengthScale);
            segCount++;
          }
        }

        for (let s = 0; s < spines.length && segCount < MAX_SEGMENTS; s++) {
          const pts = spines[s].points;
          if (pts.length < 2) continue;
          const maxIndex = pts.length - 1;
          for (let k = 0; k < SEGMENTS_PER_SNAKE && segCount < MAX_SEGMENTS; k++) {
            const i0 = Math.round((k / SEGMENTS_PER_SNAKE) * maxIndex);
            const i1 = Math.round(((k + 1) / SEGMENTS_PER_SNAKE) * maxIndex);
            if (i1 <= i0) continue;
            const p0 = pts[i0];
            const p1 = pts[i1];
            const base = segCount * 4;
            segABData[base] = p0.x;
            segABData[base + 1] = p0.y;
            segABData[base + 2] = p1.x;
            segABData[base + 3] = p1.y;
            segRadiusData[segCount] = (p0.radius + p1.radius) * 0.5;
            segCount++;
          }
        }
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);

      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uTex, 0);
      gl.uniform2f(uWorldSize, worldWidth, worldHeight);
      gl.uniform1i(uSegCount, segCount);
      if (segCount > 0) {
        gl.uniform4fv(uSegAB, segABData);
        gl.uniform1fv(uSegRadius, segRadiusData);
      }
      gl.uniform1f(uWarpStrength, strength);
      gl.uniform1f(uWarpRadius, Math.max(1.1, settings.warpRadius ?? 2.6));
      gl.uniform1f(uRimShading, Math.max(0, Math.min(1, settings.warpRimShading ?? 0.35)));

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    },

    dispose() {
      gl.deleteTexture(texture);
      gl.deleteBuffer(quadBuffer);
      gl.deleteProgram(program);
    },
  };
}
