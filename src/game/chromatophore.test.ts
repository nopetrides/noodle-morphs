import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyAxanthicDcu,
  applyPastelDcu,
  dcuToHex,
  hexToDcu,
  hexToRgbTuple,
} from './chromatophore';
import { evaluatePhenotype, makeGenotype } from './genetics';

test('hexToDcu -> dcuToHex round-trips arbitrary colors accurately within ±2 RGB', () => {
  const samples = [
    '#B5894F', // Classic tan
    '#2E2219', // Classic espresso
    '#D92F23', // Milk Band scarlet
    '#F2E4BE', // Milk Band cream
    '#1E6996', // Water cerulean
    '#2D9A4E', // Green Tree Python emerald
    '#D86327', // Sunset burnt orange
    '#8A52C4', // Amethyst violet
    '#FFFFFF', // Pure white
    '#000000', // Pure black
  ];
  for (const hex of samples) {
    const rt = dcuToHex(hexToDcu(hex));
    const [r1, g1, b1] = hexToRgbTuple(hex);
    const [r2, g2, b2] = hexToRgbTuple(rt);
    assert.ok(
      Math.abs(r1 - r2) <= 2 && Math.abs(g1 - g2) <= 2 && Math.abs(b1 - b2) <= 2,
      `Round-trip mismatch for ${hex}: got ${rt}`
    );
  }
});

test('Axanthic DCU preserves Water blue, turns Green -> Blue, strips Milk Band red, and yields muted rust on Sunset', () => {
  // 1) Axanthic x Water stays vibrant blue (Iridophores untouched!)
  const axWater = evaluatePhenotype(makeGenotype({ axanthic: [1, 1], tidal: [1, 1] }), 0.42);
  const [wr, wg, wb] = hexToRgbTuple(axWater.palette.base);
  assert.ok(wb > wr + 55 && wb > wg, `Axanthic Water (${axWater.palette.base}) must stay blue, not gray`);

  // 2) Axanthic x Green Tree Python emerald (#2D9A4E) strips yellow Xanthophores, revealing structural Blue!
  const blueTree = applyAxanthicDcu('#2D9A4E');
  const [gr, gg, gb] = hexToRgbTuple(blueTree);
  assert.ok(gb > gg + 15 && gb > gr + 50, `Axanthic Green Tree (${blueTree}) must become Blue Tree Python`);

  // 3) Axanthic x Milk Band strips red accentColor cleanly (no scarlet left!)
  const axMilk = evaluatePhenotype(makeGenotype({ axanthic: [1, 1], milksnake: [1, 0] }), 0.42);
  assert.ok(axMilk.palette.accentColor, 'Axanthic Milk Band still has 3-tone accent channel');
  const [mr, mg, mb] = hexToRgbTuple(axMilk.palette.accentColor!);
  assert.ok(mr - mg < 28 && mr - mb < 28, `Axanthic Milk Band accent (${axMilk.palette.accentColor}) must strip red to cool gray`);

  // 4) Axanthic x Sunset leaves a subtle muted dull rust/copper warmth (much lower chroma than solo Sunset)
  const soloSunset = evaluatePhenotype(makeGenotype({ sunset: [1, 1] }), 0.42);
  const axSunset = evaluatePhenotype(makeGenotype({ sunset: [1, 1], axanthic: [1, 1] }), 0.42);
  const [sr, sg, sb] = hexToRgbTuple(soloSunset.palette.base);
  const [asr, asg, asb] = hexToRgbTuple(axSunset.palette.base);
  const soloWarmth = sr - sb;
  const axWarmth = asr - asb;
  assert.ok(axWarmth > 10 && axWarmth < soloWarmth * 0.45, `Axanthic Sunset (${axSunset.palette.base}) should be muted dull rust (solo=${soloWarmth}, ax=${axWarmth})`);
  assert.ok(asr >= asg, 'Axanthic Sunset retains slight warm copper undertone');
});

test('Pastel DCU pastelizes Milk Band (coral/ivory/slate, NOT yellow) while keeping Classic Pastel bright golden-yellow', () => {
  // 1) Pastel x Milk Band: base stays bright ivory (NOT bright yellow!), accent becomes pastel coral-salmon
  const milkSolo = evaluatePhenotype(makeGenotype({ milksnake: [1, 0] }), 0.42);
  const pastelMilk = evaluatePhenotype(makeGenotype({ milksnake: [1, 0], pastel: [1, 0] }), 0.42);
  const [br, bg, bb] = hexToRgbTuple(pastelMilk.palette.base);
  assert.ok(br > 220 && bg > 215 && bb > 190, `Pastel Milk Band base (${pastelMilk.palette.base}) should be bright ivory, not yellow`);
  const [ar1, ag1, ab1] = hexToRgbTuple(milkSolo.palette.accentColor!);
  const [ar2, ag2, ab2] = hexToRgbTuple(pastelMilk.palette.accentColor!);
  assert.ok(ar2 > ag2 + 40 && ag2 > ag1 + 20 && ab2 > ab1 + 20, `Pastel Milk Band accent (${pastelMilk.palette.accentColor}) should pastelize scarlet -> coral/salmon (was ${milkSolo.palette.accentColor})`);
  assert.ok(ar1 > 160, 'Solo Milk Band accent is vivid scarlet');

  // 2) Pastel x Green Tree Python emerald stays mint green (NOT yellow!)
  const pastelGreen = applyPastelDcu('#2D9A4E', { isSuper: false, role: 'base', isClassicBase: false });
  const [pgr, pgg, pgb] = hexToRgbTuple(pastelGreen);
  assert.ok(pgg > pgr + 45 && pgg > pgb + 20, `Pastel Green Tree (${pastelGreen}) must stay bright mint green`);

  // 3) Classic x Pastel stays iconic bright lemon-gold
  const classicPastel = evaluatePhenotype(makeGenotype({ pastel: [1, 0] }), 0.42);
  const [cpr, cpg, cpb] = hexToRgbTuple(classicPastel.palette.base);
  assert.ok(cpr > 205 && cpg > 175 && cpr - cpb > 70, `Classic Pastel (${classicPastel.palette.base}) should be bright golden-yellow`);
});

test('Yellow Belly activates interior color bleeding/feathering & Fire reduces noise, speckling, coverage while boosting DCU vibrancy', () => {
  const seed = 0.42;
  const classic = evaluatePhenotype(makeGenotype({}), seed);
  const yb = evaluatePhenotype(makeGenotype({ yellowbelly: [1, 0] }), seed);
  const fire = evaluatePhenotype(makeGenotype({ fire: [1, 0] }), seed);
  const ban = evaluatePhenotype(makeGenotype({ banana: [1, 0] }), seed);
  const fireBan = evaluatePhenotype(makeGenotype({ fire: [1, 0], banana: [1, 0] }), seed);

  // Yellow Belly interior bleeding
  assert.ok(yb.skinSpec!.params.darkInteriorBleed > 0.5, 'Yellow Belly enables darkInteriorBleed');
  assert.ok(yb.skinSpec!.params.lightInteriorBleed > 0.3, 'Yellow Belly enables lightInteriorBleed');
  assert.ok(yb.skinSpec!.params.darkBleedFocus < -0.3, 'Yellow Belly focuses dark bleed toward flanks');
  assert.ok(yb.skinSpec!.params.lightBleedFocus < -0.3, 'Yellow Belly focuses light bleed toward flanks');

  // Fire pattern cleaning & noise/speckle reduction
  assert.ok(fire.skinSpec!.params.warpStrength < classic.skinSpec!.params.warpStrength, 'Fire reduces warp/noise');
  assert.ok(fire.skinSpec!.params.coverage < classic.skinSpec!.params.coverage, 'Fire lowers pattern coverage');
  assert.ok(
    fireBan.skinSpec!.params.speckleAmount < ban.skinSpec!.params.speckleAmount * 0.5,
    'Fire reduces Banana speckling'
  );

  // Fire DCU saturation boost on non-classic Milk Band without stomping hue
  const milk = evaluatePhenotype(makeGenotype({ milksnake: [1, 0] }), seed);
  const fireMilk = evaluatePhenotype(makeGenotype({ milksnake: [1, 0], fire: [1, 0] }), seed);
  const [mr, mg] = hexToRgbTuple(milk.palette.accentColor!);
  const [fr, fg] = hexToRgbTuple(fireMilk.palette.accentColor!);
  assert.ok(fr >= mr && fr - fg >= mr - mg, `Fire Milk Band accent (${fireMilk.palette.accentColor}) stays vivid red/scarlet`);
});
