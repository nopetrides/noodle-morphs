import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSteamRichPresence,
  evaluateEarnedAchievements,
  formatParentPresenceLabel,
  STEAM_ACHIEVEMENTS,
} from './achievements';
import { createWildTypeGenotype, evaluatePhenotype, makeGenotype } from './genetics';
import type { SnakeEntity } from './types';

function makeTestSnake(
  id: string,
  overrides: Parameters<typeof makeGenotype>[0],
  onDisplay = true
): SnakeEntity {
  const genotype = makeGenotype(overrides);
  const phenotype = evaluatePhenotype(genotype, 0.42);
  return {
    id,
    name: id,
    genotype,
    polygenicSeed: 0.42,
    phenotype,
    currentVigor: 100,
    onDisplay,
    hatchedAt: Date.now(),
    generation: 1,
    sire: null,
    dam: null,
    hatchOdds: 1,
    hatchOddsLabel: 'Founder',
    wasMutation: false,
    petCount: 0,
  };
}

test('formatParentPresenceLabel keeps simple morphs verbatim and condenses complex multi-gene combos cleanly', () => {
  const wild = evaluatePhenotype(createWildTypeGenotype(), 0.5);
  assert.equal(formatParentPresenceLabel(wild, 19), 'Classic Normal');

  const pastel = evaluatePhenotype(makeGenotype({ pastel: [1, 0] }), 0.5);
  assert.equal(formatParentPresenceLabel(pastel, 19), 'Pastel');

  const bel = evaluatePhenotype(makeGenotype({ mojave: [1, 1] }), 0.5);
  assert.equal(formatParentPresenceLabel(bel, 19), 'Blue-Eyed Leucistic');

  // Complex 5-gene combo should condense cleanly into "Headline +N" well within 19 chars
  const complex = evaluatePhenotype(
    makeGenotype({
      pastel: [1, 1],
      enchi: [1, 0],
      banana: [1, 0],
      calico: [1, 0],
      clown: [1, 1],
    }),
    0.5
  );
  const compact = formatParentPresenceLabel(complex, 19);
  assert.ok(compact.length <= 19, `Expected compact label <= 19 chars, got "${compact}"`);
  assert.match(compact, /\+\d+$/);
});

test('buildSteamRichPresence formats Morphing pair, Gene Studio, Paused, and Title states safely under Steam limits', () => {
  const title = buildSteamRichPresence({
    phase: 'title',
    modPacksModalOpen: false,
    snakeCount: 0,
    discoveredCount: 0,
  });
  assert.equal(title.steamDisplay, '#Status_Title');
  assert.equal(title.status, 'On Title Screen');

  const studio = buildSteamRichPresence({
    phase: 'title',
    modPacksModalOpen: true,
    snakeCount: 0,
    discoveredCount: 0,
  });
  assert.equal(studio.steamDisplay, '#Status_GeneStudio');

  const sire = makeTestSnake('s1', { pastel: [1, 0] });
  const dam = makeTestSnake('d1', { mojave: [1, 0] });
  const simplePair = buildSteamRichPresence({
    phase: 'playing',
    modPacksModalOpen: false,
    sire,
    dam,
    snakeCount: 4,
    discoveredCount: 6,
  });
  assert.equal(simplePair.steamDisplay, '#Status_Morphing');
  assert.equal(simplePair.status, 'Morphing Pastel × Mojave');
  assert.deepEqual(simplePair.tokens, { sire: 'Pastel', dam: 'Mojave' });

  // Heavy multi-gene pair stays compact (< 54 chars, well under Steam's 256-byte cap)
  const megaSire = makeTestSnake('s2', {
    pastel: [1, 1],
    enchi: [1, 0],
    banana: [1, 0],
    calico: [1, 0],
    clown: [1, 1],
  });
  const megaDam = makeTestSnake('d2', {
    fire: [1, 0],
    yellowbelly: [1, 0],
    sunset: [1, 1],
    piebald: [1, 1],
    spider: [1, 0],
  });
  const complexPair = buildSteamRichPresence({
    phase: 'playing',
    modPacksModalOpen: false,
    sire: megaSire,
    dam: megaDam,
    snakeCount: 12,
    discoveredCount: 25,
  });
  assert.equal(complexPair.steamDisplay, '#Status_Morphing');
  assert.ok(complexPair.status.startsWith('Morphing '));
  assert.ok(complexPair.status.length <= 52, `Too long for Friends List: "${complexPair.status}"`);

  const paused = buildSteamRichPresence({
    phase: 'paused',
    modPacksModalOpen: false,
    sire,
    dam,
    snakeCount: 9,
    discoveredCount: 14,
  });
  assert.equal(paused.steamDisplay, '#Status_Paused');
  assert.equal(paused.status, 'Tending 9 noodles · 14 morphs');
});

test('evaluateEarnedAchievements detects breeding, genetics, elemental synthesis, economy, and workshop milestones', () => {
  const ids = new Set(STEAM_ACHIEVEMENTS.map((a) => a.id));
  assert.equal(ids.size, 12);

  const snakes = [
    makeTestSnake('a', { albino: [1, 1] }, true), // Recessive prove-out
    makeTestSnake('b', { pastel: [1, 1] }, true), // 2x Super
    makeTestSnake('c', { mojave: [1, 0], lesser: [1, 0] }, true), // BEL complex
    makeTestSnake('d', { enchi: [1, 0], banana: [1, 0], spider: [1, 0] }, true), // Triple stack
    makeTestSnake('e', { diamond: [1, 1] }, true), // Synthesis + Tier 5 Apex Gem
    makeTestSnake('f', { fire: [1, 0] }, true), // 6th displayed snake -> Cozy Crowd
  ];

  const earned = evaluateEarnedAchievements({
    snakes,
    discoveries: {},
    clutchesHatched: 1,
    totalSnakesSold: 1,
    installedPackCount: 1,
  });

  assert.ok(earned.includes('ACH_FIRST_CLUTCH'));
  assert.ok(earned.includes('ACH_RECESSIVE_PROVE'));
  assert.ok(earned.includes('ACH_FIRST_SUPER'));
  assert.ok(earned.includes('ACH_BEL_COMPLEX'));
  assert.ok(earned.includes('ACH_DESIGNER_TRIO'));
  assert.ok(earned.includes('ACH_FIRST_SYNTHESIS'));
  assert.ok(earned.includes('ACH_APEX_GEM'));
  assert.ok(earned.includes('ACH_FULL_VIVARIUM'));
  assert.ok(earned.includes('ACH_FIRST_SALE'));
  assert.ok(earned.includes('ACH_WORKSHOP_PACK'));
  assert.ok(!earned.includes('ACH_REAL_COLLECTOR'));
  assert.ok(!earned.includes('ACH_ELEMENTAL_MASTER'));
});
