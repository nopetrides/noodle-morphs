#!/usr/bin/env node
/**
 * Generic CLI Morph Matrix Renderer for Noodle Morphs.
 *
 * Usage:
 *   npm run render:matrix -- --rows="solo,cobblestone,milksnake,emerald,tidal" --cols="solo,milksnake,crossbar,chevron,bullring" --out="matrix.png"
 *   npm run render:matrix -- --rows="pastel,mojave,enchi,spider,axanthic,albino" --out="core-matrix.png" --title="Core Morph Cross Matrix"
 *
 * Syntax for each gene token in --rows / --cols:
 *   - "solo" or "classic" : wild-type baseline (no genes)
 *   - "<locusId>"         : 1x for dominant/codominant, 2x for recessive (visual expression)
 *   - "<locusId>:2" or "<locusId>:super" : explicit 2x homozygous
 *   - "a+b"               : multi-gene combo in a single axis entry (e.g. "pastel+mojave")
 *
 * Options:
 *   --rows=<csv>     Comma-separated row gene specs (required)
 *   --cols=<csv>     Comma-separated column gene specs (defaults to --rows for a square cross matrix)
 *   --out=<path>     Output PNG file path (defaults to tmp/morph-matrix.png)
 *   --title=<text>   Header title text
 *   --seed=<num>     Polygenic seed float (default 0.42)
 *   --stage=<mode>   Debug stage: final | raw_field | pigment_mask | scale_map (default final)
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const esbuild = require(path.join(projectRoot, 'node_modules/esbuild'));

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq !== -1) {
      args[a.slice(2, eq)] = a.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      args[a.slice(2)] = argv[++i];
    } else {
      args[a.slice(2)] = 'true';
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.rows) {
  console.log(`Usage:
  npm run render:matrix -- --rows="solo,cobblestone,milksnake,emerald" --cols="solo,milksnake,crossbar,chevron" --out="matrix.png"
  npm run render:matrix -- --rows="pastel,mojave,enchi,axanthic,albino" --out="square-matrix.png"

Options:
  --rows=<csv>     Comma-separated row gene specs (required; supports "solo", "<locusId>", "<locusId>:2", "a+b")
  --cols=<csv>     Comma-separated col gene specs (defaults to --rows)
  --out=<path>     Output PNG path (default: tmp/morph-matrix.png)
  --title=<text>   Custom title
  --seed=<num>     Polygenic seed (default: 0.42)
  --stage=<mode>   final | raw_field | pigment_mask | scale_map (default: final)`);
  process.exit(args.help ? 0 : 1);
}

const rowSpecs = args.rows.split(',').map((s) => s.trim()).filter(Boolean);
const colSpecs = (args.cols ? args.cols.split(',') : rowSpecs).map((s) => s.trim()).filter(Boolean);
const outPath = path.resolve(projectRoot, args.out || 'tmp/morph-matrix.png');
const seed = Number.isFinite(Number(args.seed)) ? Number(args.seed) : 0.42;
const debugStage = args.stage || 'final';
const title = args.title || `Morph Cross Matrix (${rowSpecs.length}×${colSpecs.length})`;

fs.mkdirSync(path.dirname(outPath), { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-morph-matrix-'));

try {
  const entryTs = path.join(tmpDir, 'entry.ts');
  const bundleJs = path.join(tmpDir, 'bundle.js');

  const entrySource = `
import { evaluatePhenotype, LOCUS_DEFINITIONS, makeGenotype } from ${JSON.stringify(path.join(projectRoot, 'src/game/genetics.ts'))};
import { renderProceduralSnake } from ${JSON.stringify(path.join(projectRoot, 'src/game/snakeRenderer.ts'))};
import { createSpine } from ${JSON.stringify(path.join(projectRoot, 'src/game/spine.ts'))};
import { getDerivedSnakeAnatomyMetrics } from ${JSON.stringify(path.join(projectRoot, 'src/game/snakeAnatomyConfig.ts'))};
import type { AllelePair, Genotype, LocusId, SkinDebugStage } from ${JSON.stringify(path.join(projectRoot, 'src/game/types.ts'))};

interface ParsedSpec {
  raw: string;
  label: string;
  isSolo: boolean;
  genes: Partial<Genotype>;
}

function parseGeneSpec(spec: string): ParsedSpec {
  const trimmed = spec.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'solo' || lower === 'classic' || lower === 'wild') {
    return { raw: trimmed, label: 'Solo', isSolo: true, genes: {} };
  }
  const parts = trimmed.split('+').map((p) => p.trim()).filter(Boolean);
  const genes: Partial<Genotype> = {};
  const labels: string[] = [];
  for (const part of parts) {
    const [idRaw, multRaw] = part.split(':');
    const id = idRaw.trim() as LocusId;
    const def = LOCUS_DEFINITIONS[id];
    if (!def) {
      throw new Error('Unknown locusId: ' + id);
    }
    const forceSuper = multRaw === '2' || multRaw === 'super';
    const pair: AllelePair = forceSuper || def.mode === 'recessive' ? [1, 1] : [1, 0];
    genes[id] = pair;
    labels.push(forceSuper && def.mode !== 'recessive' ? 'Super ' + def.name : def.name);
  }
  return { raw: trimmed, label: labels.join(' + '), isSolo: false, genes };
}

function mergeGenes(a: Partial<Genotype>, b: Partial<Genotype>): Partial<Genotype> {
  const out: Partial<Genotype> = { ...a };
  for (const [k, v] of Object.entries(b) as Array<[LocusId, AllelePair]>) {
    const existing = out[k];
    if (!existing) {
      out[k] = v;
    } else {
      const sum = Math.min(2, existing[0] + existing[1] + v[0] + v[1]);
      out[k] = sum >= 2 ? [1, 1] : sum === 1 ? [1, 0] : [0, 0];
    }
  }
  return out;
}

(window as any).__renderSheet = () => {
  const anatomy = getDerivedSnakeAnatomyMetrics();
  const rowSpecs = ${JSON.stringify(rowSpecs)}.map(parseGeneSpec);
  const colSpecs = ${JSON.stringify(colSpecs)}.map(parseGeneSpec);
  const seed = ${JSON.stringify(seed)};
  const debugStage = ${JSON.stringify(debugStage)} as SkinDebugStage;
  const title = ${JSON.stringify(title)};

  const cellW = 216;
  const cellH = 124;
  const rowLabelW = 132;
  const colHeaderH = 34;
  const titleH = 50;
  const pad = 14;
  const sheetW = pad * 2 + rowLabelW + colSpecs.length * cellW;
  const sheetH = titleH + colHeaderH + pad * 2 + rowSpecs.length * cellH;

  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14100D';
  ctx.fillRect(0, 0, sheetW, sheetH);

  ctx.fillStyle = '#F7F1E5';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(title, pad, 32);

  // Column headers
  colSpecs.forEach((c, ci) => {
    const x = pad + rowLabelW + ci * cellW;
    ctx.fillStyle = c.isSolo ? '#F3C76B' : '#E4BE74';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(c.label, x + 10, titleH + 22);
  });

  const buildPoseSpine = (cx: number, cy: number) => {
    const spine = createSpine(cx + 66, cy, Math.PI, anatomy.config.segmentCount, 6.8, 9.6, 1.0);
    const len = spine.points.length;
    for (let i = 0; i < len; i++) {
      const u = i / (len - 1);
      const x = cx + 72 - u * 144;
      const y = cy + Math.sin(u * Math.PI * 2.1) * 18;
      spine.points[i].x = x;
      spine.points[i].y = y;
    }
    for (let i = 0; i < len; i++) {
      const prev = spine.points[Math.max(0, i - 1)];
      const next = spine.points[Math.min(len - 1, i + 1)];
      spine.points[i].angle = Math.atan2(prev.y - next.y, prev.x - next.x);
    }
    spine.points[0].angle = spine.points[1].angle;
    spine.points[0].x = spine.points[1].x + Math.cos(spine.points[1].angle) * spine.segmentLength;
    spine.points[0].y = spine.points[1].y + Math.sin(spine.points[1].angle) * spine.segmentLength;
    return spine;
  };

  rowSpecs.forEach((r, ri) => {
    const y = titleH + colHeaderH + pad + ri * cellH;
    ctx.fillStyle = r.isSolo ? '#F3C76B' : '#E4BE74';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText(r.label, pad + 6, y + cellH * 0.54);

    colSpecs.forEach((c, ci) => {
      const x = pad + rowLabelW + ci * cellW;
      const isSelfDiagonal = !r.isSolo && !c.isSolo && r.raw === c.raw;
      const isSoloCell = r.isSolo || c.isSolo || isSelfDiagonal;

      ctx.fillStyle = isSoloCell ? '#2A2218' : '#221C16';
      ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);

      if (isSoloCell) {
        ctx.strokeStyle = '#D9A754';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 3, y + 3, cellW - 6, cellH - 6);
        ctx.lineWidth = 1;
      } else {
        ctx.strokeStyle = 'rgba(216, 188, 135, 0.22)';
        ctx.strokeRect(x + 2.5, y + 2.5, cellW - 5, cellH - 5);
      }

      const genes = isSelfDiagonal ? r.genes : mergeGenes(r.genes, c.genes);
      const pheno = evaluatePhenotype(makeGenotype(genes), seed);
      const spine = buildPoseSpine(x + cellW * 0.5, y + cellH * 0.58);
      renderProceduralSnake(ctx, spine, pheno, {
        showShadow: true,
        skinScale: 1,
        forceHighResSkin: true,
        debugStage,
      });

      const cellLabel =
        r.isSolo && c.isSolo
          ? 'Classic'
          : r.isSolo
            ? c.label + ' (Solo)'
            : c.isSolo
              ? r.label + ' (Solo)'
              : isSelfDiagonal
                ? r.label + ' (Solo)'
                : r.label + ' × ' + c.label;

      ctx.fillStyle = isSoloCell ? '#F5D487' : '#D8CEBF';
      ctx.font = isSoloCell ? 'bold 10px monospace' : '10px monospace';
      ctx.fillText(cellLabel, x + 8, y + 16);
    });
  });

  return canvas.toDataURL('image/png');
};
`;

  fs.writeFileSync(entryTs, entrySource, 'utf8');
  esbuild.buildSync({
    entryPoints: [entryTs],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    outfile: bundleJs,
  });

  const htmlFile = path.join(tmpDir, 'render.html');
  fs.writeFileSync(htmlFile, '<!doctype html><html><body><script src="./bundle.js"></script></body></html>', 'utf8');

  const runnerJs = path.join(tmpDir, 'runner.cjs');
  fs.writeFileSync(
    runnerJs,
    `
const fs = require('node:fs');
const { app, BrowserWindow } = require('electron');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 400, height: 300, show: false, webPreferences: { contextIsolation: false } });
  await win.loadFile(${JSON.stringify(htmlFile)});
  const dataUrl = await win.webContents.executeJavaScript('window.__renderSheet()');
  const b64 = dataUrl.replace(/^data:image\\/png;base64,/, '');
  fs.writeFileSync(${JSON.stringify(outPath)}, Buffer.from(b64, 'base64'));
  console.log('Wrote ' + ${JSON.stringify(outPath)});
  app.quit();
}).catch((e) => { console.error(e); process.exit(1); });
`,
    'utf8'
  );

  const electronBin = require(path.join(projectRoot, 'node_modules/electron'));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const res = spawnSync(electronBin, [runnerJs], { stdio: 'inherit', cwd: projectRoot, env });
  if (res.status !== 0) process.exit(res.status || 1);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
