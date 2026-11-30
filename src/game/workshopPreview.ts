import { buildPortraitCoilSpine } from '../components/ShopMascotCanvas';
import { createWildTypeGenotype, evaluatePhenotype } from './genetics';
import { makeModLocusId, type ModGenePack } from './modPacks';
import { renderProceduralSnake } from './snakeRenderer';
import { createSpine } from './spine';

/**
 * Renders a crisp 512x512 procedural Steam Workshop showcase thumbnail for a Gene Pack
 * using the real Canvas2D snake renderer (lead morph coiled hero + secondary morph previews).
 * Returns a `data:image/png;base64,...` URL guaranteed well under Steam's 1 MB preview limit.
 */
export function renderWorkshopPackPreviewPng(pack: ModGenePack): string | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Warm dark vivarium studio backdrop
  const bg = ctx.createRadialGradient(size * 0.42, size * 0.34, 24, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#362D24');
  bg.addColorStop(0.65, '#211B16');
  bg.addColorStop(1, '#14100D');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle brass botanical double border
  ctx.strokeStyle = 'rgba(216, 188, 135, 0.42)';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, size - 28, size - 28);
  ctx.strokeStyle = 'rgba(86, 184, 176, 0.3)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(22, 22, size - 44, size - 44);

  const loci = pack.loci.slice(0, 3);
  const phenotypes = loci.map((loc, idx) => {
    const modAlleles = { [makeModLocusId(pack.packId, loc.id)]: [1, 1] as [0 | 1, 0 | 1] };
    return evaluatePhenotype(createWildTypeGenotype(), 0.25 + idx * 0.21, modAlleles);
  });

  if (phenotypes.length === 1) {
    // Single hero portrait coil centered above title bar
    const spine = buildPortraitCoilSpine(size * 0.5, size * 0.43, size * 0.34, false);
    renderProceduralSnake(ctx, spine, phenotypes[0], { showShadow: true, skinScale: 1 });
  } else if (phenotypes.length >= 2) {
    // Showcase 2-3 morphs cleanly stacked in graceful open-S poses
    const rowCount = phenotypes.length;
    const topY = rowCount === 2 ? 156 : 118;
    const stepY = rowCount === 2 ? 156 : 114;
    phenotypes.forEach((pheno, idx) => {
      const y = topY + idx * stepY;
      const spine = createSpine(size * 0.74, y, idx % 2 === 0 ? 0 : Math.PI, 26, 11.4, 16, 1.0);
      // Center spine horizontally on canvas
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const p of spine.points) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const dx = size * 0.5 - (minX + maxX) * 0.5;
      const dy = y - (minY + maxY) * 0.5;
      for (const p of spine.points) {
        p.x += dx;
        p.y += dy;
      }
      renderProceduralSnake(ctx, spine, pheno, { showShadow: true, skinScale: 1 });
    });
  }

  // Footer banner with pack name & gene count
  const footerGrad = ctx.createLinearGradient(0, size - 110, 0, size);
  footerGrad.addColorStop(0, 'rgba(20, 16, 13, 0)');
  footerGrad.addColorStop(0.45, 'rgba(20, 16, 13, 0.88)');
  footerGrad.addColorStop(1, 'rgba(20, 16, 13, 0.96)');
  ctx.fillStyle = footerGrad;
  ctx.fillRect(16, size - 112, size - 32, 96);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#F7F1E5';
  ctx.font = '700 28px Georgia, "Times New Roman", serif';
  const displayName = pack.name.length > 26 ? `${pack.name.slice(0, 25)}…` : pack.name;
  ctx.fillText(displayName, size * 0.5, size - 62);

  ctx.fillStyle = '#8FE4DA';
  ctx.font = '600 14px system-ui, -apple-system, sans-serif';
  const recipeCount = pack.synthesisRecipes?.length ?? 0;
  const sub =
    recipeCount > 0
      ? `NOODLE MORPHS GENE PACK · ${pack.loci.length} GENES · ${recipeCount} SYNTHESIS`
      : `NOODLE MORPHS GENE PACK · ${pack.loci.length} ${pack.loci.length === 1 ? 'GENE' : 'GENES'}`;
  ctx.fillText(sub, size * 0.5, size - 34);

  return canvas.toDataURL('image/png');
}
