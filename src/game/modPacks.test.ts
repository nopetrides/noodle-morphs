import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ContentFlag, createGameConfigForMode } from './contentFlags';
import { buildJeanPoolOffers, getMissingLoci } from './economy';
import {
  applySimulatorSynthesis,
  breedClutch,
  computeBreedingPreview,
  createSimulatedSnake,
  createTitleShowcaseSnakes,
  createWildTypeGenotype,
  evaluatePhenotype,
} from './genetics';
import {
  clearInstalledModPacks,
  exportModPackJson,
  getInstalledModPack,
  installModPack,
  makeModLocusId,
  type ModGenePack,
  reconcileWorkshopModPacks,
  SAMPLE_CELESTIAL_PACK,
  uninstallModPack,
  updateLocalPackWorkshopId,
  validateModGenePack,
} from './modPacks';
import { synthesizeSkinBuffer } from './skinField';
import { decodeSaveStateV2, encodeSaveStateV2 } from './storage';

test('validateModGenePack accepts sample Celestial pack and rejects invalid/unsafe packs', () => {
  const ok = validateModGenePack(SAMPLE_CELESTIAL_PACK);
  assert.equal(ok.ok, true);

  // Invalid hex color & unsupported field primitive
  const badColor = validateModGenePack({
    ...SAMPLE_CELESTIAL_PACK,
    loci: [
      {
        ...SAMPLE_CELESTIAL_PACK.loci[0],
        palette1x: { base: 'not-a-hex', patternPrimary: '#FFFFFF' },
        field1x: { field: 'arbitrary_js_eval', operation: 'blend', strength: 0.8 },
      },
    ],
  });
  assert.equal(badColor.ok, false);
  if (!badColor.ok) {
    assert.ok(badColor.errors.some((e) => e.includes('hex color')));
    assert.ok(badColor.errors.some((e) => e.includes('not a supported skin field primitive')));
  }

  // Oversized texture rejected
  const hugeTex = validateModGenePack({
    ...SAMPLE_CELESTIAL_PACK,
    textures: {
      too_big: { width: 512, height: 128, data: new Array(512 * 128).fill(0.5) },
    },
  });
  assert.equal(hugeTex.ok, false);

  // Circular synthesis DAG rejected
  const cyclic = validateModGenePack({
    ...SAMPLE_CELESTIAL_PACK,
    synthesisRecipes: [
      {
        id: 'cyc_a',
        name: 'A',
        tier: 1,
        ingredientA: { locus: 'starlight' },
        ingredientB: { locus: 'aurora' },
        result: 'nebula',
      },
      {
        id: 'cyc_b',
        name: 'B',
        tier: 2,
        ingredientA: { locus: 'nebula' },
        ingredientB: { locus: 'aurora' },
        result: 'starlight',
      },
    ],
  });
  assert.equal(cyclic.ok, false);
  if (!cyclic.ok) {
    assert.ok(cyclic.errors.some((e) => e.includes('circular dependency')));
  }
});

test('Mod loci evaluate 1x, 2x Super, recessive Het/Visual, custom_map synthesis, and core combos', () => {
  clearInstalledModPacks(false);
  const res = installModPack(SAMPLE_CELESTIAL_PACK, false);
  assert.equal(res.ok, true);

  const starId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'starlight');
  const nebId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'nebula');
  const wild = createWildTypeGenotype();

  const p1 = evaluatePhenotype(wild, 0.42, { [starId]: [1, 0] });
  const p2 = evaluatePhenotype(wild, 0.42, { [starId]: [1, 1] });
  assert.equal(p1.morphName, 'Starlight');
  assert.equal(p2.morphName, 'Supernova');
  assert.equal(p1.isCustomMorph, true);
  assert.notEqual(p1.palette.base, p2.palette.base);

  // Recessive Nebula: 1x is hidden Het, 2x expresses visual + customMapId texture
  const nebHet = evaluatePhenotype(wild, 0.42, { [nebId]: [1, 0] });
  const nebVis = evaluatePhenotype(wild, 0.42, { [nebId]: [1, 1] });
  assert.equal(nebHet.morphName, 'Classic Normal');
  assert.ok(nebHet.hetGenes.includes('Nebula'));
  assert.equal(nebVis.morphName, 'Nebula');
  assert.ok(nebVis.skinSpec?.customMapId?.includes('nebula_clouds'));

  // Synthesize pixel buffer using the bundled grayscale UV texture
  const px = synthesizeSkinBuffer(nebVis.skinSpec!, nebVis.palette, 0.42, 64, 16, 'final');
  assert.equal(px.length, 64 * 16 * 4);
  assert.ok(px.some((v, idx) => idx % 4 === 3 && v > 150 && v < 250), 'Translucent Nebula alpha applied');

  // Composes cleanly with core Albino & Invert
  const starInv = evaluatePhenotype({ ...wild, invert: [1, 1] }, 0.42, { [starId]: [1, 0] });
  assert.ok(starInv.visualGenes.includes('Starlight'));
  assert.ok(starInv.visualGenes.includes('Inverted'));
  assert.notEqual(starInv.palette.base, p1.palette.base);

  clearInstalledModPacks(false);
});

test('Mod Mendelian breeding and Starlight x Aurora -> Nebula synthesis respect enabledModPacks', () => {
  clearInstalledModPacks(false);
  installModPack(SAMPLE_CELESTIAL_PACK, false);

  const starId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'starlight');
  const aurId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'aurora');
  const nebId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'nebula');
  const wild = createWildTypeGenotype();

  const sire = createSimulatedSnake(wild, 0.25, new Set(), 'Comet', Math.random, {
    [starId]: [1, 0],
  });
  const dam = createSimulatedSnake(wild, 0.71, new Set(['Comet']), 'Lyra', Math.random, {
    [aurId]: [1, 0],
  });

  // With pack enabled: 25% Het Nebula synthesis outcome appears
  const preview = computeBreedingPreview(
    sire,
    dam,
    new Set(),
    undefined,
    ContentFlag.RealMorphs,
    [SAMPLE_CELESTIAL_PACK.packId]
  );
  const synthOutcome = preview.find((e) => e.outcomeKind === 'synthesis');
  assert.ok(synthOutcome, 'Expected Nebula synthesis outcome in Punnett preview');
  assert.ok(Math.abs(synthOutcome.probability - 0.25) < 0.001);
  assert.equal(synthOutcome.synthesisResultLocus, nebId);

  // Without pack enabled: synthesis does not trigger
  const previewDisabled = computeBreedingPreview(
    sire,
    dam,
    new Set(),
    undefined,
    ContentFlag.RealMorphs,
    []
  );
  assert.equal(previewDisabled.some((e) => e.outcomeKind === 'synthesis'), false);

  // Deterministic RNG forcing both parents to pass their mutant alleles -> 100% synthesized egg
  const alwaysPassRng = () => 0.01;
  const clutch = breedClutch(
    sire,
    dam,
    new Set(),
    new Set(['Comet', 'Lyra']),
    1,
    alwaysPassRng,
    undefined,
    ContentFlag.RealMorphs,
    [SAMPLE_CELESTIAL_PACK.packId]
  );
  assert.equal(clutch[0].wasSynthesis, true);
  assert.equal(clutch[0].synthesisLocusName, 'Nebula');
  assert.deepEqual(clutch[0].snake.modAlleles?.[nebId], [1, 0]);

  clearInstalledModPacks(false);
});

test('Compact v2 saves round-trip modAlleles and gracefully preserve raw genetics when pack is uninstalled', () => {
  clearInstalledModPacks(false);
  installModPack(SAMPLE_CELESTIAL_PACK, false);

  const starId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'starlight');
  const nebId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'nebula');
  const wild = createWildTypeGenotype();

  const s1 = createSimulatedSnake(wild, 0.33, new Set(), 'Nova', Math.random, {
    [starId]: [1, 1],
  });
  s1.onDisplay = true;
  const s2 = createSimulatedSnake(wild, 0.66, new Set(['Nova']), 'Vega', Math.random, {
    [nebId]: [1, 1],
  });
  s2.onDisplay = true;

  const config = createGameConfigForMode('real_only', {
    enabledModPacks: [SAMPLE_CELESTIAL_PACK.packId],
  });

  const encoded = encodeSaveStateV2({
    snakes: [s1, s2],
    displayedIds: [s1.id, s2.id],
    discoveries: {},
    sireId: s1.id,
    damId: s2.id,
    clutchDurationSec: 120,
    clutchRemainingSec: 120,
    clutchesHatched: 0,
    settings: { heatLampOn: true, muted: false },
    gameConfig: config,
  });

  // Reload while installed
  const decodedOk = decodeSaveStateV2(encoded);
  assert.ok(decodedOk);
  assert.equal(decodedOk.missingModPacks, undefined);
  assert.deepEqual(decodedOk.gameConfig.enabledModPacks, [SAMPLE_CELESTIAL_PACK.packId]);
  const novaOk = decodedOk.snakes.find((s) => s.name === 'Nova')!;
  const vegaOk = decodedOk.snakes.find((s) => s.name === 'Vega')!;
  assert.equal(novaOk.phenotype.morphName, 'Supernova');
  assert.equal(vegaOk.phenotype.morphName, 'Nebula');

  // Uninstall pack -> load gracefully degrades to wild-type while preserving raw modAlleles
  uninstallModPack(SAMPLE_CELESTIAL_PACK.packId, false);
  const decodedMissing = decodeSaveStateV2(encoded);
  assert.ok(decodedMissing);
  assert.deepEqual(decodedMissing.missingModPacks, [SAMPLE_CELESTIAL_PACK.packId]);
  const novaMissing = decodedMissing.snakes.find((s) => s.name === 'Nova')!;
  assert.equal(novaMissing.phenotype.morphName, 'Classic Normal');
  assert.deepEqual(novaMissing.modAlleles?.[starId], [1, 1], 'Raw modAlleles must be preserved');

  // Re-saving while missing and then reinstalling restores the exact snake!
  const reEncoded = encodeSaveStateV2({
    ...decodedMissing,
  });
  installModPack(SAMPLE_CELESTIAL_PACK, false);
  const restored = decodeSaveStateV2(reEncoded);
  assert.ok(restored);
  assert.equal(restored.missingModPacks, undefined);
  assert.equal(restored.snakes.find((s) => s.name === 'Nova')!.phenotype.morphName, 'Supernova');
  assert.equal(restored.snakes.find((s) => s.name === 'Vega')!.phenotype.morphName, 'Nebula');

  clearInstalledModPacks(false);
});

test('Jean Pool and Title Showcase strictly isolate mod packs per save', () => {
  clearInstalledModPacks(false);
  installModPack(SAMPLE_CELESTIAL_PACK, false);

  const starId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'starlight');
  const aurId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'aurora');
  const nebId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'nebula');

  // Without enabledModPacks: zero mod loci in Jean Pool or Title Showcase
  const missingWithoutPack = getMissingLoci([], ContentFlag.RealMorphs, []);
  assert.equal(missingWithoutPack.includes(starId), false);
  assert.equal(missingWithoutPack.includes(aurId), false);

  const titleNoPack = createTitleShowcaseSnakes(25, Math.random, ContentFlag.RealMorphs, []);
  assert.ok(titleNoPack.every((s) => !s.modAlleles));

  // With pack enabled: non-synthesis Starlight & Aurora appear, synthesis-only Nebula excluded
  const missingWithPack = getMissingLoci([], ContentFlag.RealMorphs, [
    SAMPLE_CELESTIAL_PACK.packId,
  ]);
  assert.equal(missingWithPack.includes(starId), true);
  assert.equal(missingWithPack.includes(aurId), true);
  assert.equal(missingWithPack.includes(nebId), false);

  // Build Jean Pool offer with a pack-enabled snake when all core genes owned -> offers mod snake
  const fullCoreSnake = createSimulatedSnake(
    Object.fromEntries(
      Object.keys(createWildTypeGenotype()).map((k) => [k, [1, 0]])
    ) as ReturnType<typeof createWildTypeGenotype>,
    0.5,
    new Set(),
    'AllCore'
  );
  const offers = buildJeanPoolOffers(
    [fullCoreSnake],
    { purchasesCount: 0, stockSeed: 42 },
    ContentFlag.RealMorphs,
    [SAMPLE_CELESTIAL_PACK.packId]
  );
  assert.equal(offers.length, 2);
  assert.ok(offers.every((o) => o.packName === 'Celestial Morphs'));

  // Title showcase with pack enabled can spawn modded snakes
  const titleWithPack = createTitleShowcaseSnakes(
    30,
    Math.random,
    ContentFlag.RealMorphs,
    [SAMPLE_CELESTIAL_PACK.packId]
  );
  assert.ok(titleWithPack.some((s) => s.modAlleles && Object.keys(s.modAlleles).length > 0));

  clearInstalledModPacks(false);
});

test('Pack provenance separates local editable packs from imported and Workshop packs', () => {
  clearInstalledModPacks(false);

  // Sample pack with workshopId registers as 'workshop'
  const sampleRes = installModPack(SAMPLE_CELESTIAL_PACK, false);
  assert.equal(sampleRes.ok, true);
  assert.equal(getInstalledModPack(SAMPLE_CELESTIAL_PACK.packId)?.source, 'workshop');

  // Local Studio pack registers as 'local' and updates cleanly in-place
  const localDraft = {
    ...SAMPLE_CELESTIAL_PACK,
    packId: 'my_local_pack',
    name: 'My Local Pack',
    workshopId: undefined,
  };
  const localRes = installModPack(localDraft, false, 'local');
  assert.equal(localRes.ok, true);
  assert.equal(getInstalledModPack('my_local_pack')?.source, 'local');

  // Export strips machine-local provenance so importing it on another client marks it 'imported'
  const exported = exportModPackJson(getInstalledModPack('my_local_pack')!);
  const parsed = JSON.parse(exported) as Record<string, unknown>;
  assert.equal(parsed.source, undefined, 'Exported portable JSON must omit local provenance');

  const reimported = installModPack(parsed, false, 'imported');
  assert.equal(reimported.ok, true);
  assert.equal(getInstalledModPack('my_local_pack')?.source, 'imported');

  clearInstalledModPacks(false);
});

test('applySimulatorSynthesis consumes ingredients and enables synthesized result for mod and core recipes', () => {
  clearInstalledModPacks(false);
  installModPack(SAMPLE_CELESTIAL_PACK, false);

  const starId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'starlight');
  const aurId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'aurora');
  const nebId = makeModLocusId(SAMPLE_CELESTIAL_PACK.packId, 'nebula');
  const wild = createWildTypeGenotype();

  // Mod synthesis: Starlight 1x + Aurora 1x -> turns both Off and sets Nebula to Het (1x)
  const modRes1 = applySimulatorSynthesis(
    wild,
    { [starId]: [1, 0], [aurId]: [1, 0] },
    { allowCoreSynthesis: false, enabledModPacks: [SAMPLE_CELESTIAL_PACK.packId] }
  );
  assert.ok(modRes1.triggered);
  assert.equal(modRes1.triggered.resultName, 'Nebula');
  assert.equal(modRes1.triggered.isRecessiveHet, true);
  assert.equal(modRes1.modAlleles?.[starId], undefined, 'Starlight should turn Off');
  assert.equal(modRes1.modAlleles?.[aurId], undefined, 'Aurora should turn Off');
  assert.deepEqual(modRes1.modAlleles?.[nebId], [1, 0]);

  // Repeating Starlight 1x + Aurora 1x upgrades Het Nebula (1x) -> Visual Nebula (2x)
  const modRes2 = applySimulatorSynthesis(
    wild,
    { [starId]: [1, 0], [aurId]: [1, 0], [nebId]: [1, 0] },
    { allowCoreSynthesis: false, enabledModPacks: [SAMPLE_CELESTIAL_PACK.packId] }
  );
  assert.ok(modRes2.triggered);
  assert.equal(modRes2.triggered.resultCount, 2);
  assert.equal(modRes2.triggered.isRecessiveHet, false);
  assert.deepEqual(modRes2.modAlleles?.[nebId], [1, 1]);

  // Core elemental synthesis: Super Lava (2x) + Super Water (2x) -> consumes both and sets Obsidian (1x)
  const coreRes = applySimulatorSynthesis(
    { ...wild, magma: [1, 1], tidal: [1, 1] },
    undefined,
    { allowCoreSynthesis: true, enabledModPacks: [] }
  );
  assert.ok(coreRes.triggered);
  assert.equal(coreRes.triggered.resultName, 'Obsidian');
  assert.deepEqual(coreRes.genotype.magma, [0, 0]);
  assert.deepEqual(coreRes.genotype.tidal, [0, 0]);
  assert.deepEqual(coreRes.genotype.obsidian, [1, 0]);

  clearInstalledModPacks(false);
});

test('reconcileWorkshopModPacks syncs subscribed packs, protects local/imported packs, and prunes unsubscribed Workshop packs', () => {
  clearInstalledModPacks(false);

  // Install a local editable pack and an imported read-only pack
  const localPack = {
    ...SAMPLE_CELESTIAL_PACK,
    packId: 'my_creator_pack',
    name: 'My Creator Pack',
    workshopId: undefined,
  };
  const importedPack = {
    ...SAMPLE_CELESTIAL_PACK,
    packId: 'friend_json_pack',
    name: 'Friend JSON Pack',
    workshopId: undefined,
  };
  installModPack(localPack, false, 'local');
  installModPack(importedPack, false, 'imported');
  updateLocalPackWorkshopId('my_creator_pack', '999000111', false);
  assert.equal(getInstalledModPack('my_creator_pack')?.workshopId, '999000111');

  const workshopPackA = {
    ...SAMPLE_CELESTIAL_PACK,
    packId: 'community_aurora',
    name: 'Community Aurora',
  };

  // Sync 1: valid subscribed pack + downloading item + malformed JSON + creator's own subscribed item
  const s1 = reconcileWorkshopModPacks(
    [
      {
        workshopId: '100001',
        installed: true,
        packJson: exportModPackJson(workshopPackA),
      },
      {
        workshopId: '100002',
        installed: false,
        downloading: true,
        packJson: null,
      },
      {
        workshopId: '100003',
        installed: true,
        packJson: '{not valid json',
      },
      {
        // Creator subscribed to their own published pack -> must NOT overwrite local editable source!
        workshopId: '999000111',
        installed: true,
        packJson: exportModPackJson(localPack),
      },
    ],
    false
  );

  assert.equal(s1.loaded, 2);
  assert.equal(s1.downloading, 1);
  assert.equal(s1.errors.length, 1);
  assert.equal(s1.removed, 0);
  assert.equal(getInstalledModPack('community_aurora')?.source, 'workshop');
  assert.equal(getInstalledModPack('community_aurora')?.workshopId, '100001');
  assert.equal(getInstalledModPack('my_creator_pack')?.source, 'local');
  assert.equal(getInstalledModPack('friend_json_pack')?.source, 'imported');

  // Sync 2: user unsubscribed from 100001 -> pruned automatically while local & imported remain intact
  const s2 = reconcileWorkshopModPacks([], false);
  assert.equal(s2.removed, 1);
  assert.equal(getInstalledModPack('community_aurora'), undefined);
  assert.ok(getInstalledModPack('my_creator_pack'));
  assert.ok(getInstalledModPack('friend_json_pack'));

  clearInstalledModPacks(false);
});

test('Electron workshopManager stages UGC packs cleanly, enforces safety caps, and maps Steam catalog', async () => {
  const req = createRequire(import.meta.url);
  const { createWorkshopManager, sanitizeWorkshopId } = req('../../electron/workshopManager.cjs');

  assert.equal(sanitizeWorkshopId('1234567890'), '1234567890');
  assert.equal(sanitizeWorkshopId('bad_id!'), null);

  const subDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-morphs-sub-test-'));
  try {
    const sampleJson = exportModPackJson(SAMPLE_CELESTIAL_PACK);
    fs.writeFileSync(path.join(subDir, 'pack.json'), sampleJson, 'utf8');

    const capturedUpdates: Array<Record<string, unknown>> = [];
    const openedUrls: string[] = [];
    const mockSteam = {
      utils: { getAppId: () => 1529670 },
      overlay: { activateToWebPage: (u: string) => openedUrls.push(u) },
      workshop: {
        getSubscribedItems: () => [BigInt('555111222')],
        state: () => 1 | 4, // Subscribed + Installed
        installInfo: () => ({ folder: subDir, sizeOnDisk: BigInt(sampleJson.length), timestamp: 1700000000 }),
        download: () => true,
        subscribe: async () => {},
        unsubscribe: async () => {},
        createItem: async () => ({ itemId: BigInt('888777666'), needsToAcceptAgreement: true }),
        updateItem: async (itemId: bigint, details: Record<string, unknown>) => {
          // Verify staged pack.json and preview.png exist during updateItem call
          const contentPath = String(details.contentPath);
          assert.ok(fs.existsSync(path.join(contentPath, 'pack.json')));
          if (details.previewPath) {
            assert.ok(fs.existsSync(String(details.previewPath)));
          }
          capturedUpdates.push({ itemId: itemId.toString(), ...details });
          return { itemId, needsToAcceptAgreement: true };
        },
        getAllItems: async () => ({
          totalResults: 1,
          returnedResults: 1,
          wasCached: false,
          items: [
            {
              publishedFileId: BigInt('555111222'),
              title: 'Celestial Morphs',
              description: 'Cosmic genes',
              owner: { steamId64: BigInt('76561198000000000') },
              timeCreated: 1700000000,
              timeUpdated: 1700000100,
              tags: ['Gene Pack'],
              numUpvotes: 42,
              numDownvotes: 1,
              previewUrl: 'https://steamuserimages-a.akamaihd.net/preview.png',
              url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=555111222',
              statistics: { numSubscriptions: BigInt(128) },
            },
          ],
        }),
      },
    };

    const mgr = createWorkshopManager({
      getSteamClient: () => mockSteam,
      getAppId: () => 1529670,
    });

    // 1. Sync subscribed packs reads pack.json safely
    const synced = await mgr.syncSubscribedPacks();
    assert.equal(synced.ok, true);
    assert.equal(synced.items.length, 1);
    assert.equal(synced.items[0].workshopId, '555111222');
    assert.equal(synced.items[0].packJson, sampleJson);

    // 2. Browse catalog maps BigInts cleanly and marks isSubscribed
    const catalog = await mgr.browseWorkshop({ page: 1, sort: 'popular', searchText: 'celestial' });
    assert.equal(catalog.ok, true);
    assert.equal(catalog.items.length, 1);
    assert.equal(catalog.items[0].isSubscribed, true);
    assert.equal(catalog.items[0].subscriptions, 128);

    // 3. Publish stages pack.json + preview PNG, surfaces needsToAcceptAgreement, and cleans temp dir
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const pub = await mgr.publishPack({
      title: 'Celestial Morphs',
      description: 'Cosmic ball python genes',
      tags: ['Gene Pack', 'Synthesis'],
      visibility: 'public',
      packJson: sampleJson,
      previewPngDataUrl: tinyPng,
    });
    assert.equal(pub.ok, true);
    assert.equal(pub.workshopId, '888777666');
    assert.equal(pub.needsToAcceptAgreement, true);
    assert.equal(capturedUpdates.length, 1);
    assert.equal(
      fs.existsSync(String(capturedUpdates[0].contentPath)),
      false,
      'Temp staging directory must be cleaned up after publish'
    );

    // 4. Overlay opens strictly Steam Community URLs
    const ov = mgr.openWorkshopOverlay({ workshopId: '888777666' });
    assert.equal(ov.ok, true);
    assert.equal(openedUrls[0], 'https://steamcommunity.com/sharedfiles/filedetails/?id=888777666');
  } finally {
    fs.rmSync(subDir, { recursive: true, force: true });
  }
});

test('Custom Gene Studio mod loci derive matching head motifs and base-faithful headBlush', () => {
  clearInstalledModPacks(false);
  const gtpPack: ModGenePack = {
    schemaVersion: 1,
    packId: 'local_green_tree_python',
    name: 'Green Tree Python',
    author: 'Tester',
    version: '1.0.0',
    description: 'Emerald green base with white speckling.',
    source: 'local',
    loci: [
      {
        id: 'gtp',
        name: 'Green Tree Python',
        mode: 'dominant',
        shortCode: 'GTP',
        description: 'Green with white speckles',
        visualEffect: 'Speckled green coat',
        rarityWeight: 2.2,
        tags: ['Color', 'Pattern', 'Custom'],
        palette1x: {
          base: '#2E8B3C',
          patternPrimary: '#F4F8F5',
          pigmentWeight: 0.82,
        },
        field1x: {
          field: 'speckled_granite',
          operation: 'blend',
          strength: 1.0,
          frequency: 1.4,
          paramOverrides: { coverage: 0.44 },
        },
      },
    ],
  };

  installModPack(gtpPack, false);
  const fullId = makeModLocusId(gtpPack.packId, 'gtp');
  const pheno = evaluatePhenotype(createWildTypeGenotype(), 0.5, { [fullId]: [1, 0] });

  // Motif must match speckled_granite -> mosaic (NOT classic ball python alien_heads!)
  assert.equal(pheno.patternRule.motif, 'mosaic');
  assert.equal(pheno.patternRule.modifier, 'speckled');
  assert.equal(pheno.patternRule.isCustomPattern, true);

  // Head blush must derive from green base (green channel clearly dominant over red/blue, not brown!)
  const hb = pheno.palette.headBlush.replace('#', '');
  const hbR = parseInt(hb.slice(0, 2), 16);
  const hbG = parseInt(hb.slice(2, 4), 16);
  const hbB = parseInt(hb.slice(4, 6), 16);
  assert.ok(hbG > hbR + 40 && hbG > hbB + 40, `Expected green headBlush, got ${pheno.palette.headBlush}`);

  // Solo custom white patternPrimary should remain bright white (not muddied to dark gray)
  const pp = pheno.palette.patternPrimary.replace('#', '');
  const ppLum =
    0.299 * parseInt(pp.slice(0, 2), 16) +
    0.587 * parseInt(pp.slice(2, 4), 16) +
    0.114 * parseInt(pp.slice(4, 6), 16);
  assert.ok(ppLum > 220, `Expected bright white patternPrimary, got ${pheno.palette.patternPrimary}`);

  clearInstalledModPacks(false);
});

test('Multi-layer composable math fields, headMotif, and paramOverrides validate and apply cleanly', () => {
  clearInstalledModPacks(false);
  const layeredPack: ModGenePack = {
    schemaVersion: 1,
    packId: 'test_layered_math_pack',
    name: 'Layered Math Pack',
    author: 'Tester',
    version: '1.0.0',
    description: 'Tests 3-layer math field composition and explicit headMotif.',
    source: 'local',
    loci: [
      {
        id: 'emerald_wave',
        name: 'Emerald Wave',
        mode: 'dominant',
        shortCode: 'EMW',
        description: 'Multi-layer speckled wave',
        visualEffect: 'Speckled + rippled + warped',
        rarityWeight: 2.2,
        tags: ['Color', 'Pattern', 'Custom'],
        headMotif: 'facets',
        palette1x: {
          base: '#1F6E43',
          patternPrimary: '#E8FFF2',
          pigmentWeight: 0.85,
        },
        field1x: {
          field: 'speckled_granite',
          operation: 'blend',
          strength: 0.9,
          frequency: 1.3,
          paramOverrides: {
            coverage: 0.42,
            edgeSoftness: 0.03,
            dorsalBias: 0.68,
            symmetry: 0.72,
          },
          extraLayers: [
            { field: 'water_caustics', operation: 'warp', strength: 0.35, frequency: 1.1 },
            { field: 'angled_waves', operation: 'modulate', strength: 0.48, frequency: 0.9 },
          ],
        },
      },
    ],
  };

  const valid = validateModGenePack(layeredPack);
  assert.equal(valid.ok, true, `Validation failed: ${!valid.ok ? valid.errors.join('; ') : ''}`);

  installModPack(layeredPack, false);
  const fullId = makeModLocusId(layeredPack.packId, 'emerald_wave');
  const pheno = evaluatePhenotype(createWildTypeGenotype(), 0.5, { [fullId]: [1, 0] });

  assert.equal(pheno.patternRule.motif, 'facets', 'Explicit headMotif override should be preserved');
  assert.equal(pheno.skinSpec!.contributions.length, 3, 'Primary + 2 extraLayers should emit 3 contributions');
  assert.equal(pheno.skinSpec!.contributions[1].field, 'water_caustics');
  assert.equal(pheno.skinSpec!.contributions[2].field, 'angled_waves');
  assert.ok(pheno.skinSpec!.params.dorsalBias > 0.6, 'dorsalBias override should apply');
  assert.ok(pheno.skinSpec!.params.symmetry >= 0.7, 'symmetry override should apply');

  clearInstalledModPacks(false);
});
