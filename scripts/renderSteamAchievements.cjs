/**
 * Renders all 12 Steamworks Achievement icons (256×256 unlocked color + locked monochrome PNGs)
 * directly using Noodle Morphs' real Canvas2D procedural snake renderer inside headless Electron.
 *
 * Usage: node scripts/renderSteamAchievements.cjs [--preview <path>]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const esbuild = require('esbuild');

const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'steam', 'achievements');
const previewIdx = process.argv.indexOf('--preview');
const previewOutPath = previewIdx !== -1 ? process.argv[previewIdx + 1] : '';

fs.mkdirSync(outDir, { recursive: true });

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-morphs-ach-render-'));

try {
  // 1. Bundle the real game renderer entry for Chromium Canvas2D
  const entryTs = path.join(tmpDir, 'entry.ts');
  const bundleJs = path.join(tmpDir, 'bundle.js');
  const entrySource = `
import { STEAM_ACHIEVEMENTS } from ${JSON.stringify(path.join(projectRoot, 'src/game/achievements.ts'))};
import { convertCanvasToLockedGrayscale, renderAchievementIcon } from ${JSON.stringify(path.join(projectRoot, 'src/game/achievementIcons.ts'))};
import { getShopMascotPhenotype } from ${JSON.stringify(path.join(projectRoot, 'src/game/mascots.ts'))};
import { renderProceduralSnake } from ${JSON.stringify(path.join(projectRoot, 'src/game/snakeRenderer.ts'))};
import { buildPortraitCoilSpine } from ${JSON.stringify(path.join(projectRoot, 'src/components/ShopMascotCanvas.tsx'))};

function renderMascotBadge(mascot: 'jean_pool' | 'hiss_depot', size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const bg = ctx.createRadialGradient(size * 0.32, size * 0.25, size * 0.08, cx, cy, size * 0.62);
  if (mascot === 'jean_pool') {
    bg.addColorStop(0, '#2B425E');
    bg.addColorStop(1, '#141D29');
  } else {
    bg.addColorStop(0, '#442A1B');
    bg.addColorStop(1, '#1B130E');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.strokeStyle = mascot === 'jean_pool' ? 'rgba(232, 168, 73, 0.38)' : 'rgba(241, 106, 24, 0.38)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([7, 5]);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.45, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  const spine = buildPortraitCoilSpine(cx, cy, size * 0.48, mascot === 'hiss_depot');
  renderProceduralSnake(ctx, spine, getShopMascotPhenotype(mascot), { showShadow: true, skinScale: 1 });
  return c;
}

(window as unknown as Record<string, unknown>).__renderAll = () => {
  const results: Array<{ id: string; title: string; unlocked: string; locked: string }> = [];
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = 256;
  srcCanvas.height = 256;
  const srcCtx = srcCanvas.getContext('2d')!;
  const lockedCanvas = document.createElement('canvas');

  // Build optional preview contact sheet (12 achievements + 2 shop mascots)
  const cols = 4;
  const rows = 4;
  const cell = 192;
  const pad = 16;
  const labelH = 26;
  const sheet = document.createElement('canvas');
  sheet.width = pad + cols * (cell + pad);
  sheet.height = pad + rows * (cell + labelH + pad);
  const sctx = sheet.getContext('2d')!;
  sctx.fillStyle = '#12100E';
  sctx.fillRect(0, 0, sheet.width, sheet.height);
  sctx.font = '600 13px system-ui, sans-serif';
  sctx.textAlign = 'center';

  STEAM_ACHIEVEMENTS.forEach((ach, idx) => {
    renderAchievementIcon(srcCtx, ach.id, 256);
    convertCanvasToLockedGrayscale(srcCanvas, lockedCanvas);
    results.push({
      id: ach.id,
      title: ach.title,
      unlocked: srcCanvas.toDataURL('image/png'),
      locked: lockedCanvas.toDataURL('image/png'),
    });

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = pad + col * (cell + pad);
    const y = pad + row * (cell + labelH + pad);
    sctx.drawImage(srcCanvas, x, y, cell, cell);
    sctx.fillStyle = '#F5EFE4';
    sctx.fillText(ach.title, x + cell * 0.5, y + cell + 17);
  });

  // Bottom row: 2 new procedural mascots + 2 locked samples
  const mascots: Array<{ label: string; canvas: HTMLCanvasElement }> = [
    { label: 'Jean Pool Mascot', canvas: renderMascotBadge('jean_pool', 256) },
    { label: 'Hiss Depot Mascot', canvas: renderMascotBadge('hiss_depot', 256) },
  ];
  mascots.forEach((m, i) => {
    const x = pad + i * (cell + pad);
    const y = pad + 3 * (cell + labelH + pad);
    sctx.save();
    sctx.beginPath();
    sctx.arc(x + cell * 0.5, y + cell * 0.5, cell * 0.48, 0, Math.PI * 2);
    sctx.clip();
    sctx.drawImage(m.canvas, x, y, cell, cell);
    sctx.restore();
    sctx.fillStyle = '#A6ECE3';
    sctx.fillText(m.label, x + cell * 0.5, y + cell + 17);
  });

  // Also show 1 locked grayscale preview next to mascots
  renderAchievementIcon(srcCtx, 'ACH_BEL_COMPLEX', 256);
  convertCanvasToLockedGrayscale(srcCanvas, lockedCanvas);
  const lx = pad + 2 * (cell + pad);
  const ly = pad + 3 * (cell + labelH + pad);
  sctx.drawImage(lockedCanvas, lx, ly, cell, cell);
  sctx.fillStyle = '#A69A8A';
  sctx.fillText('Locked Icon Sample', lx + cell * 0.5, ly + cell + 17);

  return {
    icons: results,
    previewSheet: sheet.toDataURL('image/png'),
  };
};
`;

  fs.writeFileSync(entryTs, entrySource, 'utf8');
  esbuild.buildSync({
    entryPoints: [entryTs],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    outfile: bundleJs,
  });

  const htmlFile = path.join(tmpDir, 'render.html');
  fs.writeFileSync(
    htmlFile,
    `<!doctype html><html><body><script src="./bundle.js"></script></body></html>`,
    'utf8'
  );

  // 2. Run a tiny headless Electron main script to evaluate Canvas2D and write PNGs
  const runnerJs = path.join(tmpDir, 'runner.cjs');
  fs.writeFileSync(
    runnerJs,
    `
const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 300,
    height: 300,
    show: false,
    webPreferences: { contextIsolation: false, nodeIntegration: false },
  });
  await win.loadFile(${JSON.stringify(htmlFile)});
  const data = await win.webContents.executeJavaScript('window.__renderAll()');
  const saveDataUrl = (filePath, dataUrl) => {
    const b64 = dataUrl.replace(/^data:image\\/png;base64,/, '');
    fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
  };
  for (const item of data.icons) {
    saveDataUrl(path.join(${JSON.stringify(outDir)}, item.id + '.png'), item.unlocked);
    saveDataUrl(path.join(${JSON.stringify(outDir)}, item.id + '_locked.png'), item.locked);
  }
  const previewPath = ${JSON.stringify(previewOutPath)};
  if (previewPath) {
    fs.mkdirSync(path.dirname(previewPath), { recursive: true });
    saveDataUrl(previewPath, data.previewSheet);
  }
  console.log(JSON.stringify({ rendered: data.icons.length, outDir: ${JSON.stringify(outDir)} }));
  app.quit();
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
`,
    'utf8'
  );

  const electronBin = require('electron');
  const cleanEnv = { ...process.env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;

  const result = spawnSync(electronBin, [runnerJs], {
    stdio: 'inherit',
    env: cleanEnv,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
