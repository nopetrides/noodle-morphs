import { clamp } from './skinField';

/**
 * Dermal Chromatophore Unit (DCU) representation of reptile skin coloration.
 *
 * Light enters through upper biochrome filters (Xanthophores + Erythrophores),
 * scatters off middle schemochromes (Iridophores + Leucophores), and is absorbed
 * by deeper Melanophores:
 *
 * - melanin:        0..1  Melanophores (broad light absorption -> black/brown/dark contrast)
 * - leuco:          0..1  Leucophores (broadband white purine scattering floor)
 * - warmXan:        0..1  Xanthophores over white/warm floor (yellow/gold)
 * - greenXan:       0..1  Xanthophores filtering structural blue Iridophores (emerald/green!)
 * - erythro:        0..1  Erythrophores (red/crimson/orange carotenoids & pteridines)
 * - iridoBlue:      0..1  Iridophores scattering pure blue/violet structural light
 * - iridoCyan:      0..1  Iridophores scattering aqua/cyan structural light
 * - exposedIrido:   0..1  Underlying structural blue uncovered when greenXan is stripped (Axanthic -> Blue!)
 */
export interface ChromatophoreState {
  melanin: number;
  leuco: number;
  warmXan: number;
  greenXan: number;
  erythro: number;
  iridoBlue: number;
  iridoCyan: number;
  exposedIrido: number;
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return [180, 150, 110];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbTupleToHex(r: number, g: number, b: number): string {
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${ch(r)}${ch(g)}${ch(b)}`.toUpperCase();
}

/**
 * Exact invertible decomposition from sRGB hex into a Dermal Chromatophore Unit (DCU).
 * Guarantees `dcuToHex(hexToDcu(hex))` round-trips within ±1 RGB while separating
 * Melanophores, Xanthophores, Erythrophores, Iridophores (blue/cyan/green-backing), and Leucophores.
 */
export function hexToDcu(hex: string): ChromatophoreState {
  const [r8, g8, b8] = hexToRgbTuple(hex);
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const maxC = Math.max(r, g, b);
  const melanin = clamp(1 - maxC, 0, 1);

  if (maxC < 1e-4) {
    return {
      melanin: 1,
      leuco: 1,
      warmXan: 0,
      greenXan: 0,
      erythro: 0,
      iridoBlue: 0,
      iridoCyan: 0,
      exposedIrido: 0,
    };
  }

  const nr = r / maxC;
  const ng = g / maxC;
  const nb = b / maxC;
  const leuco = Math.min(nr, ng, nb);

  const dr = nr - leuco;
  const dg = ng - leuco;
  const db = nb - leuco;

  const warmXan = Math.min(dr, dg);
  const erythro = Math.max(0, dr - dg);
  const iridoCyan = Math.min(dg, db);
  const iridoBlue = Math.max(0, db - dg);
  const greenXan = Math.max(0, dg - Math.max(dr, db));

  return {
    melanin,
    leuco,
    warmXan,
    greenXan,
    erythro,
    iridoBlue,
    iridoCyan,
    exposedIrido: 0,
  };
}

/**
 * Renders a Dermal Chromatophore Unit (DCU) back to sRGB hex.
 */
export function dcuToHex(dcu: ChromatophoreState): string {
  const dr = dcu.warmXan + dcu.erythro;
  const dg = dcu.warmXan + dcu.greenXan + dcu.iridoCyan + dcu.exposedIrido * 0.34;
  const db = dcu.iridoBlue + dcu.iridoCyan + dcu.exposedIrido * 0.96;

  const nr = clamp(dcu.leuco + dr, 0, 1);
  const ng = clamp(dcu.leuco + dg, 0, 1);
  const nb = clamp(dcu.leuco + db, 0, 1);

  const bright = clamp(1 - dcu.melanin, 0, 1);
  return rgbTupleToHex(nr * bright * 255, ng * bright * 255, nb * bright * 255);
}

/**
 * Axanthic biological filter: suppresses Xanthophores (yellow) and Erythrophores (red/orange)
 * while leaving Melanophores (black/charcoal), Iridophores (structural blue/cyan/violet),
 * and Leucophores (white) intact!
 *
 * Emergent biological consequences:
 * - Classic tan -> cool silver & charcoal
 * - Milk Band scarlet -> smoky silver-gray (no red left!)
 * - Sunset burnt orange -> dull muted rust-pewter (residual high-drive erythro)
 * - Water / Sapphire / Frost -> stays vibrant blue (structural Iridophores untouched!)
 * - Green Tree Python / Malachite / Emerald / Jade -> turns BLUE (yellow stripped off blue Iridophores!)
 */
export function applyAxanthicDcu(
  hex: string,
  opts: { xanKeep?: number; eryKeep?: number; coolBias?: number } = {}
): string {
  const { xanKeep = 0.08, eryKeep = 0.12, coolBias = 0.04 } = opts;
  const dcu = hexToDcu(hex);

  const strippedWarmXan = dcu.warmXan * (1 - xanKeep);
  const strippedGreenXan = dcu.greenXan * (1 - xanKeep);
  const strippedEry = dcu.erythro * (1 - eryKeep);

  dcu.warmXan *= xanKeep;
  dcu.greenXan *= xanKeep;
  dcu.erythro *= eryKeep;

  // Uncovering yellow Xanthophores over blue Iridophores reveals the structural blue beneath!
  dcu.exposedIrido = clamp(dcu.exposedIrido + strippedGreenXan, 0, 1);

  // Removing subtractive yellow/red pigment lets more broadband white Leucophore scatter bounce back
  const strippedWarm = strippedWarmXan + strippedEry;
  dcu.leuco = clamp(dcu.leuco + strippedWarm * 0.46, 0, 1);

  // Subtle cool slate-blue dermal tone on pure achromatic zones (when no strong iridophore already present)
  if (dcu.iridoBlue + dcu.iridoCyan + dcu.exposedIrido < 0.08 && dcu.melanin < 0.85) {
    dcu.iridoBlue = clamp(dcu.iridoBlue + coolBias * (1 - dcu.melanin), 0, 1);
  }

  return dcuToHex(dcu);
}

/**
 * Universal Pastel biological filter: softens dark Melanophores, lifts Leucophore brightness
 * & blushing across ANY underlying color palette without painting yellow onto non-classic morphs!
 *
 * - Classic tan -> iconic bright lemon-gold Pastel & smoky charcoal
 * - Milk Band (cream/black/scarlet) -> bright ivory, soft slate borders, pastel coral-salmon bands
 * - Green Tree Python -> bright mint-emerald pastel
 * - Water -> bright sky-aqua pastel
 */
export function applyPastelDcu(
  hex: string,
  opts: {
    isSuper: boolean;
    role: 'base' | 'primary' | 'secondary' | 'accent' | 'head';
    isClassicBase: boolean;
  }
): string {
  const { isSuper, role, isClassicBase } = opts;
  const dcu = hexToDcu(hex);

  if (role === 'primary') {
    // Soften heavy dark melanin toward smoky charcoal/slate while keeping clear pattern contrast
    const melMul = isSuper ? 0.68 : 0.82;
    dcu.melanin = clamp(dcu.melanin * melMul, 0, 0.92);
    dcu.leuco = clamp(dcu.leuco + (isSuper ? 0.14 : 0.08), 0, 1);
    return dcuToHex(dcu);
  }

  if (role === 'accent') {
    // Pastelize third-tone accents (e.g. Milk Band scarlet -> bright coral/salmon, NOT yellow!)
    dcu.melanin = clamp(dcu.melanin * (isSuper ? 0.35 : 0.55), 0, 1);
    dcu.leuco = clamp(dcu.leuco + (isSuper ? 0.34 : 0.22), 0, 1);
    return dcuToHex(dcu);
  }

  if (role === 'secondary' || role === 'head') {
    // Strong blushing on flanks & head crown
    dcu.melanin = clamp(dcu.melanin * (isSuper ? 0.32 : 0.52), 0, 1);
    dcu.leuco = clamp(dcu.leuco + (isSuper ? 0.34 : 0.22), 0, 1);
    if (isClassicBase && dcu.iridoBlue + dcu.iridoCyan < 0.1) {
      dcu.warmXan = clamp(dcu.warmXan + (isSuper ? 0.14 : 0.08), 0, 1);
      dcu.erythro *= 0.55;
    }
    return dcuToHex(dcu);
  }

  // role === 'base'
  dcu.melanin = clamp(dcu.melanin * (isSuper ? 0.28 : 0.48), 0, 1);
  dcu.leuco = clamp(dcu.leuco + (isSuper ? 0.24 : 0.14), 0, 1);
  if (isClassicBase && dcu.iridoBlue + dcu.iridoCyan < 0.1) {
    // Classic warm tan lifts cleanly into bright golden-lemon Pastel (removes muddy brown/erythro)
    dcu.warmXan = clamp(dcu.warmXan + (isSuper ? 0.22 : 0.16), 0, 1);
    dcu.erythro *= isSuper ? 0.28 : 0.45;
  }
  return dcuToHex(dcu);
}

/**
 * Hypo (Orange Ghost) biological filter: partial hypomelanism (`Mel × 0.45`) softening darks
 * into dreamy smoky taupe while gently lifting leucophore warmth across any underlying morph.
 */
export function applyHypoDcu(
  hex: string,
  role: 'base' | 'primary' | 'secondary' | 'accent' | 'head' | 'outline'
): string {
  const dcu = hexToDcu(hex);
  if (role === 'primary' || role === 'outline') {
    dcu.melanin = clamp(dcu.melanin * 0.54, 0, 0.78);
    dcu.leuco = clamp(dcu.leuco + 0.18, 0, 1);
  } else {
    dcu.melanin = clamp(dcu.melanin * 0.48, 0, 1);
    dcu.leuco = clamp(dcu.leuco + 0.22, 0, 1);
  }
  return dcuToHex(dcu);
}

/**
 * Fire biological vibrancy filter: cleans muddy mid-tone melanin and boosts chromatic
 * biochrome & iridophore saturation across ANY underlying palette (Classic, Milk Band,
 * Water, Malachite, Sunset, or Workshop mods) without overwriting base hue!
 */
export function applyFireVibrancyDcu(
  hex: string,
  role: 'base' | 'primary' | 'secondary' | 'accent' | 'head'
): string {
  const dcu = hexToDcu(hex);
  const satBoost = role === 'accent' ? 1.2 : 1.24;
  dcu.warmXan = clamp(dcu.warmXan * satBoost, 0, 1);
  dcu.greenXan = clamp(dcu.greenXan * satBoost, 0, 1);
  dcu.erythro = clamp(dcu.erythro * satBoost, 0, 1);
  dcu.iridoBlue = clamp(dcu.iridoBlue * satBoost, 0, 1);
  dcu.iridoCyan = clamp(dcu.iridoCyan * satBoost, 0, 1);

  if (role === 'primary') {
    dcu.melanin = clamp(dcu.melanin * 0.88, 0, 0.94);
  } else if (role === 'head') {
    // Luminous clean headstamp
    dcu.melanin = clamp(dcu.melanin * 0.56, 0, 1);
    dcu.leuco = clamp(dcu.leuco + 0.24, 0, 1);
  } else if (role === 'secondary') {
    dcu.melanin = clamp(dcu.melanin * 0.62, 0, 1);
    dcu.leuco = clamp(dcu.leuco + 0.16, 0, 1);
  } else {
    // Base & accent: cleaner, brighter, and genuinely more saturated (trim melanin & excess white dilution)
    dcu.melanin = clamp(dcu.melanin * 0.72, 0, 1);
    dcu.leuco = clamp(dcu.leuco * 0.9, 0, 1);
  }
  return dcuToHex(dcu);
}

/**
 * Desert Ghost biological filter: clears muddy mid-tone melanin from the base & secondary coats
 * while deepening primary pattern melanin contrast for crisp, zero-browning clarity.
 */
export function applyDesertGhostDcu(
  hex: string,
  role: 'base' | 'primary' | 'secondary' | 'accent' | 'head'
): string {
  const dcu = hexToDcu(hex);
  const isDarkMelaninAccent = role === 'accent' && dcu.melanin > 0.72;
  if (role === 'primary' || isDarkMelaninAccent) {
    dcu.melanin = clamp(dcu.melanin + 0.12, 0, 0.98);
    dcu.leuco = clamp(dcu.leuco * 0.75, 0, 1);
  } else {
    dcu.melanin = clamp(dcu.melanin * 0.45, 0, 1);
    dcu.leuco = clamp(dcu.leuco + 0.24, 0, 1);
  }
  return dcuToHex(dcu);
}

/**
 * Unified biological melanin-removal Albino filter:
 * Strips dark Melanophores (`Mel -> 0`), revealing underlying Xanthophores, Erythrophores,
 * Iridophores, and Leucophores across Classic, Milk Band, Water, Sunset, Minerals, and Mods!
 */
export function applyAlbinoDcu(
  hex: string,
  opts: {
    whiteTarget?: string;
    yellowTarget?: string;
    isPatternChannel?: boolean;
    lavenderTint?: boolean;
  } = {}
): string {
  const { isPatternChannel = false, lavenderTint = false } = opts;
  const dcu = hexToDcu(hex);
  const totalChroma = dcu.warmXan + dcu.greenXan + dcu.erythro + dcu.iridoBlue + dcu.iridoCyan;

  // Pure dark melanin (low chroma black/espresso/charcoal, or melanin-heavy dark pattern shadows):
  // stripping eumelanin leaves crisp ivory/white (or soft orchid-lavender for Lavender Albino)
  if ((dcu.melanin > 0.62 && totalChroma < 0.35) || (isPatternChannel && dcu.melanin > 0.54)) {
    const residual = clamp((totalChroma - 0.12) * 0.45, 0, 0.25);
    dcu.melanin = lavenderTint ? 0.08 : 0.02;
    dcu.leuco = lavenderTint ? 0.76 : 0.94;
    dcu.warmXan *= residual;
    dcu.greenXan *= residual;
    dcu.erythro *= residual;
    if (lavenderTint) {
      dcu.iridoBlue = clamp(dcu.iridoBlue * 0.5 + 0.22, 0, 1);
      dcu.erythro = clamp(dcu.erythro + 0.08, 0, 1);
    } else {
      dcu.iridoBlue *= residual;
      dcu.iridoCyan *= residual;
    }
    return dcuToHex(dcu);
  }

  // Chromatic zones: strip melanin completely while preserving Xanthophores, Erythrophores, and Iridophores!
  dcu.melanin = clamp(dcu.melanin * 0.06, 0, 0.08);
  // Warm tan (classic) leans bright golden-yellow when melanin is removed
  if (dcu.warmXan > 0.15 && dcu.iridoBlue + dcu.iridoCyan < 0.08 && dcu.erythro < 0.35) {
    dcu.warmXan = clamp(dcu.warmXan + 0.28, 0, 1);
    dcu.erythro = lavenderTint ? clamp(dcu.erythro + 0.12, 0, 1) : dcu.erythro * 0.45;
  }
  dcu.leuco = clamp(dcu.leuco + 0.12, 0, 1);
  return dcuToHex(dcu);
}

export interface ChromatophoreFilterSpec {
  /** Multiplier on Melanophores (1 = unchanged, 0 = Albino, <1 = Hypo, >1 = Melanistic) */
  melaninScale?: number;
  /** Multiplier on Xanthophores (1 = unchanged, ~0.16 = Axanthic, >1 = boosted yellow) */
  xanthoScale?: number;
  /** Multiplier on Erythrophores (1 = unchanged, ~0.18 = Axanthic, >1 = boosted red/orange) */
  erythroScale?: number;
  /** Multiplier on Iridophores (1 = unchanged, >1 = boosted structural blue/cyan/violet) */
  iridoScale?: number;
  /** Additive lift on Leucophore white floor (0 = unchanged, >0 = pastel/brightened) */
  leucoLift?: number;
}

/**
 * Applies arbitrary user-tuned Dermal Chromatophore Unit (DCU) levers from the Dev Gene Editor.
 * Strips yellow off green cleanly into exposed structural blue when xanthoScale < 1!
 */
export function applyCustomDcuFilter(hex: string, filter: ChromatophoreFilterSpec): string {
  const dcu = hexToDcu(hex);
  const melScale = filter.melaninScale ?? 1;
  const xanScale = filter.xanthoScale ?? 1;
  const eryScale = filter.erythroScale ?? 1;
  const iriScale = filter.iridoScale ?? 1;
  const leucoLift = filter.leucoLift ?? 0;

  const strippedGreenXan = dcu.greenXan * Math.max(0, 1 - xanScale);
  const strippedWarm =
    dcu.warmXan * Math.max(0, 1 - xanScale) + dcu.erythro * Math.max(0, 1 - eryScale);

  dcu.melanin = clamp(dcu.melanin * Math.max(0, melScale), 0, 1);
  dcu.warmXan = clamp(dcu.warmXan * Math.max(0, xanScale), 0, 1);
  dcu.greenXan = clamp(dcu.greenXan * Math.max(0, xanScale), 0, 1);
  dcu.erythro = clamp(dcu.erythro * Math.max(0, eryScale), 0, 1);
  dcu.iridoBlue = clamp(dcu.iridoBlue * Math.max(0, iriScale), 0, 1);
  dcu.iridoCyan = clamp(dcu.iridoCyan * Math.max(0, iriScale), 0, 1);
  dcu.exposedIrido = clamp((dcu.exposedIrido + strippedGreenXan) * Math.max(0, iriScale), 0, 1);
  dcu.leuco = clamp(dcu.leuco + strippedWarm * 0.42 + leucoLift, 0, 1);

  return dcuToHex(dcu);
}
