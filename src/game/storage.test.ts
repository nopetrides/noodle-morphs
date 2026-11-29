import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ContentFlag,
  createGameConfigForMode,
  hasContentFlag,
} from './contentFlags';
import {
  BASE_CLUTCH_SIZE,
  BASE_MAX_DISPLAY_SNAKES,
  buildJeanPoolOffers,
  createDefaultEconomyState,
  getActiveClutchConfig,
  getEffectiveHissDepot,
  getMaxDisplaySlots,
  getMissingLoci,
  isHissDepotUnlocked,
  isJeanPoolUnlocked,
} from './economy';
import {
  breedClutch,
  buildInitialDiscoveries,
  createRandomStarterPair,
  createStarterSnakes,
  createTitleShowcaseSnakes,
  getEnabledLoci,
  LOCUS_DEFINITIONS,
} from './genetics';
import {
  decodeSaveStateV2,
  encodeSaveStateV2,
  findInMorphTree,
} from './storage';
import type { SnakeEntity } from './types';

test('Compact morph-tree v2 save groups snakes by genotype, omits per-snake onDisplay, and preserves names and modified vigor', () => {
  const starters = createStarterSnakes();
  // Create a custom-named snake with modified lineage vigor
  const customBiscuit: SnakeEntity = {
    ...starters[0],
    name: 'Honeybun',
    petCount: 7,
    phenotype: {
      ...starters[0].phenotype,
      lineageVigor: 91, // modified from default 100
    },
  };

  // Clone another snake with the exact same genotype to verify morph-tree compaction
  const siblingBiscuit: SnakeEntity = {
    ...starters[0],
    id: 'sibling_pastel_1',
    name: 'Waffles',
    onDisplay: false,
    hatchedAt: starters[0].hatchedAt + 5000,
    generation: 2,
    sire: { id: customBiscuit.id, name: customBiscuit.name, morphName: customBiscuit.phenotype.morphName },
    dam: { id: starters[1].id, name: starters[1].name, morphName: starters[1].phenotype.morphName },
    hatchOdds: 0.25,
    hatchOddsLabel: '1 in 4 · 25%',
  };

  const snakes = [siblingBiscuit, customBiscuit, starters[1], starters[2], starters[3]];
  const discoveries = buildInitialDiscoveries(snakes);
  const displayedIds = [customBiscuit.id, starters[1].id];

  const encoded = encodeSaveStateV2({
    snakes,
    displayedIds,
    discoveries,
    sireId: customBiscuit.id,
    damId: starters[1].id,
    clutchDurationSec: 30,
    clutchRemainingSec: 12,
    clutchesHatched: 3,
    settings: { heatLampOn: true, muted: false },
  }, 1_700_000_000_000);

  // Verify morph search tree groups both Pastel het Albino snakes under the exact same leaf node
  const matchingLeaves = findInMorphTree(encoded.tree, customBiscuit.genotype);
  assert.equal(matchingLeaves.length, 2, 'Two snakes with identical genotype should share one trie leaf');

  // Verify no per-snake `onDisplay` boolean exists anywhere in the serialized tree
  const serializedTree = JSON.stringify(encoded.tree);
  assert.equal(serializedTree.includes('onDisplay'), false, 'Tree must not store per-snake onDisplay booleans');
  assert.deepEqual(encoded.disp, displayedIds, 'Terrarium manager display IDs stored once at root');

  // Verify modified vigor is stored ONLY on the snake whose vigor differs from default
  const honeybunLeaf = matchingLeaves.find((l) => l.i === customBiscuit.id);
  const wafflesLeaf = matchingLeaves.find((l) => l.i === siblingBiscuit.id);
  assert.equal(honeybunLeaf?.v, 91);
  assert.equal(wafflesLeaf?.v, undefined, 'Default vigor must not be redundantly stored');

  // Decode and verify full round-trip fidelity
  const decoded = decodeSaveStateV2(encoded, 1_700_000_005_000);
  assert.ok(decoded, 'Decoded state should be valid');
  assert.equal(decoded.snakes.length, 5);
  assert.equal(decoded.clutchRemainingSec, 7, 'Idle elapsed time (5s) should be subtracted');

  const decodedHoneybun = decoded.snakes.find((s) => s.id === customBiscuit.id);
  const decodedWaffles = decoded.snakes.find((s) => s.id === siblingBiscuit.id);
  assert.equal(decodedHoneybun?.name, 'Honeybun');
  assert.equal(decodedHoneybun?.phenotype.lineageVigor, 91);
  assert.equal(decodedHoneybun?.petCount, 7);
  assert.equal(decodedHoneybun?.onDisplay, true);

  assert.equal(decodedWaffles?.name, 'Waffles');
  assert.equal(decodedWaffles?.onDisplay, false);
  assert.equal(decodedWaffles?.sire?.name, 'Honeybun');
  assert.equal(decodedWaffles?.dam?.id, starters[1].id);
  assert.equal(decodedWaffles?.phenotype.morphName, 'Pastel');
});

test('Compact morph-tree v2 save is dramatically smaller than flat v1 serialization', () => {
  const starters = createStarterSnakes();
  let snakes = [...starters];
  const discovered = new Set(snakes.map((s) => s.phenotype.morphKey));
  const names = new Set(snakes.map((s) => s.name));
  let seed = 1337;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // Breed 12 clutches (36 more snakes = 40 total)
  for (let c = 0; c < 12; c++) {
    const eggs = breedClutch(snakes[0], snakes[1], discovered, names, 3, rng);
    for (const egg of eggs) {
      snakes.unshift(egg.snake);
      discovered.add(egg.snake.phenotype.morphKey);
      names.add(egg.snake.name);
    }
  }

  const discoveries = buildInitialDiscoveries(snakes);
  const flatV1Size = JSON.stringify({
    version: 1,
    snakes,
    discoveries,
    sireId: snakes[0].id,
    damId: snakes[1].id,
    clutchDurationSec: 30,
    clutchRemainingSec: 15,
    clutchesHatched: 12,
    settings: { heatLampOn: true, muted: false },
    savedAt: Date.now(),
  }).length;

  const compactV2Size = JSON.stringify(
    encodeSaveStateV2({
      snakes,
      discoveries,
      sireId: snakes[0].id,
      damId: snakes[1].id,
      clutchDurationSec: 30,
      clutchRemainingSec: 15,
      clutchesHatched: 12,
      settings: { heatLampOn: true, muted: false },
    })
  ).length;

  assert.ok(
    compactV2Size < flatV1Size * 0.25,
    `Expected compact v2 (${compactV2Size}B) to be <25% of flat v1 (${flatV1Size}B)`
  );
});

test('Real Morphs Only disables all custom genes across loci, starters, Jean Pool, and mutations', () => {
  const realOnly = createGameConfigForMode('real_only', { jeanPool: true, hissDepot: true });
  assert.equal(hasContentFlag(realOnly.contentFlags, ContentFlag.RealMorphs), true);
  assert.equal(hasContentFlag(realOnly.contentFlags, ContentFlag.CustomMorphs), false);

  const enabledLoci = getEnabledLoci(realOnly.contentFlags);
  assert.equal(enabledLoci.length, 29, 'Real-only should include all 29 real-world loci');
  assert.ok(
    enabledLoci.every((loc) => !LOCUS_DEFINITIONS[loc].isCustom),
    'No custom loci may appear in real_only'
  );

  const starters = createRandomStarterPair(() => 0.42, realOnly.contentFlags);
  assert.ok(starters.every((s) => !s.phenotype.isCustomMorph));

  const missing = getMissingLoci(starters, realOnly.contentFlags);
  assert.ok(missing.every((loc) => !LOCUS_DEFINITIONS[loc as keyof typeof LOCUS_DEFINITIONS]?.isCustom));

  const offers = buildJeanPoolOffers(starters, { purchasesCount: 0, stockSeed: 77 }, realOnly.contentFlags);
  assert.ok(offers.length > 0);
  assert.ok(offers.every((o) => !o.isCustom && !o.snake.phenotype.isCustomMorph));

  // Force spontaneous mutation rolls (rng always returns 0.0001 < 0.001) and verify zero custom mutations
  let tick = 0;
  const forcedMutationRng = () => {
    tick += 1;
    return tick % 3 === 0 ? 0.99 : 0.0001;
  };
  const eggs = breedClutch(
    starters[0],
    starters[1],
    new Set(),
    new Set(),
    10,
    forcedMutationRng,
    undefined,
    realOnly.contentFlags
  );
  for (const egg of eggs) {
    assert.equal(egg.snake.phenotype.isCustomMorph, false, 'Real-only mutations must never produce custom morphs');
  }
});

test('Disabling Jean Pool and Hiss Depot gates unlocks and resets Hiss Depot modifiers cleanly on decode', () => {
  const noShopsConfig = createGameConfigForMode('real_only', {
    jeanPool: false,
    hissDepot: false,
  });
  const starters = createStarterSnakes();
  // Create 8 snakes all marked onDisplay with heavily upgraded Hiss Depot state
  const extraSnakes: SnakeEntity[] = Array.from({ length: 8 }, (_, idx) => ({
    ...starters[idx % starters.length],
    id: `snake_${idx}`,
    name: `Noodle ${idx}`,
    onDisplay: true,
    hatchedAt: 1_700_000_000_000 + idx * 1000,
  }));

  const upgradedEco = createDefaultEconomyState(55);
  upgradedEco.totalSnakesSold = 5;
  upgradedEco.jeanPool.purchasesCount = 2;
  upgradedEco.hissDepot.incubatorMaxLevel = 4;
  upgradedEco.hissDepot.incubatorActiveLevel = 4;
  upgradedEco.hissDepot.displaySlotsBought = 4;
  upgradedEco.hissDepot.biasWeights = { dominant: 60, codominant: 20, recessive: 20 };

  assert.equal(isJeanPoolUnlocked(upgradedEco, noShopsConfig.contentFlags), false);
  assert.equal(isHissDepotUnlocked(upgradedEco, noShopsConfig.contentFlags), false);

  const effDepot = getEffectiveHissDepot(upgradedEco, noShopsConfig.contentFlags);
  assert.equal(getMaxDisplaySlots(effDepot), BASE_MAX_DISPLAY_SNAKES);
  assert.equal(getActiveClutchConfig(effDepot).clutchSize, BASE_CLUTCH_SIZE);

  // Round-trip encode/decode with Hiss Depot disabled must reset depot modifiers & clamp displayedIds to 6
  const encoded = encodeSaveStateV2({
    snakes: extraSnakes,
    displayedIds: extraSnakes.map((s) => s.id),
    discoveries: buildInitialDiscoveries(extraSnakes),
    sireId: extraSnakes[0].id,
    damId: extraSnakes[1].id,
    clutchDurationSec: 360,
    clutchRemainingSec: 100,
    clutchesHatched: 4,
    settings: { heatLampOn: true, muted: false },
    economy: upgradedEco,
    gameConfig: noShopsConfig,
  });
  const decoded = decodeSaveStateV2(encoded);
  assert.ok(decoded);
  assert.equal(decoded.gameConfig.mode, 'real_only');
  assert.equal(decoded.economy.hissDepot.incubatorMaxLevel, 0);
  assert.equal(decoded.economy.hissDepot.displaySlotsBought, 0);
  assert.equal(decoded.displayedIds.length, BASE_MAX_DISPLAY_SNAKES);
  assert.equal(
    decoded.snakes.filter((s) => s.onDisplay).length,
    BASE_MAX_DISPLAY_SNAKES
  );

  // Title showcase snakes default to non-custom morphs (first-time users) and respect custom category flags
  const showcase = createTitleShowcaseSnakes(20);
  assert.equal(showcase.length, 20);
  assert.ok(showcase.every((s) => s.id.startsWith('title_') && s.onDisplay));
  assert.ok(
    showcase.every((s) => !s.phenotype.isCustomMorph),
    'Default title showcase snakes for first-time users must not include custom morphs'
  );

  const realOnlyShowcase = createTitleShowcaseSnakes(20, Math.random, ContentFlag.RealMorphs);
  assert.ok(
    realOnlyShowcase.every((s) => !s.phenotype.isCustomMorph),
    'RealMorphs-only title showcase must not include custom morphs'
  );

  const customEnabledShowcase = createTitleShowcaseSnakes(
    40,
    Math.random,
    ContentFlag.RealMorphs | ContentFlag.CustomMorphs
  );
  assert.ok(
    customEnabledShowcase.some((s) => s.phenotype.isCustomMorph),
    'Title showcase with CustomMorphs enabled should be able to generate custom morphs'
  );
});

test('Timestamp-based hatch timer (clutchReadyAt) progresses while app is closed and deducts parent vigor on offline completion', () => {
  const starters = createStarterSnakes().slice(0, 2);
  const t0 = 1_700_000_000_000;
  const readyAt = t0 + 90_000; // 90 seconds from save time
  const initialSireVigor = starters[0].currentVigor;

  const encoded = encodeSaveStateV2(
    {
      snakes: starters,
      displayedIds: starters.map((s) => s.id),
      discoveries: buildInitialDiscoveries(starters),
      sireId: starters[0].id,
      damId: starters[1].id,
      clutchDurationSec: 120,
      clutchRemainingSec: 90,
      clutchReadyAt: readyAt,
      clutchesHatched: 1,
      settings: { heatLampOn: true, muted: false },
    },
    t0
  );

  assert.equal(encoded.readyAt, readyAt);

  // 1. Reopen 35s later (still incubating): exact 55s remaining & same readyAt deadline
  const mid = decodeSaveStateV2(encoded, t0 + 35_000);
  assert.ok(mid);
  assert.equal(mid.clutchReady, false);
  assert.equal(mid.clutchRemainingSec, 55);
  assert.equal(mid.clutchReadyAt, readyAt);
  assert.equal(mid.snakes[0].currentVigor, initialSireVigor);

  // 2. Reopen 95s later (5s past readyAt): clutch is immediately ready, parents spent vigor, and recovered 5s post-finish
  const finished = decodeSaveStateV2(encoded, t0 + 95_000);
  assert.ok(finished);
  assert.equal(finished.clutchReady, true);
  assert.equal(finished.clutchRemainingSec, 0);
  assert.equal(finished.clutchReadyAt, null);
  assert.ok(
    finished.snakes[0].currentVigor < initialSireVigor,
    'Offline hatch completion must deduct parent breeding vigor'
  );

  // 3. Reopen if system clock shifted backward: remaining time never inflates above clutchDurationSec
  const clockRollback = decodeSaveStateV2(encoded, t0 - 600_000);
  assert.ok(clockRollback);
  assert.equal(clockRollback.clutchReady, false);
  assert.equal(clockRollback.clutchRemainingSec, 120);

  // 4. Exhausted parent offline recovery chains smoothly into incubation when player returns later
  const tiredSnakes = starters.map((s, idx) => (idx === 0 ? { ...s, currentVigor: 5 } : s));
  const tiredEncoded = encodeSaveStateV2(
    {
      snakes: tiredSnakes,
      displayedIds: tiredSnakes.map((s) => s.id),
      discoveries: buildInitialDiscoveries(tiredSnakes),
      sireId: tiredSnakes[0].id,
      damId: tiredSnakes[1].id,
      clutchDurationSec: 60,
      clutchRemainingSec: 60,
      clutchReadyAt: null,
      clutchesHatched: 2,
      settings: { heatLampOn: true, muted: false },
    },
    t0
  );
  assert.equal(tiredEncoded.readyAt, undefined);

  // Return 10 minutes later: sire recovered vigor AND completed the 60s clutch offline
  const recoveredAndReady = decodeSaveStateV2(tiredEncoded, t0 + 600_000);
  assert.ok(recoveredAndReady);
  assert.equal(recoveredAndReady.clutchReady, true);
  assert.equal(recoveredAndReady.clutchRemainingSec, 0);
});
