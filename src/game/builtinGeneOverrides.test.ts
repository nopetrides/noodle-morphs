import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILTIN_GENE_OVERRIDES_SCHEMA_VERSION,
  getBuiltinGeneOverridesSnapshot,
  serializeBuiltinGeneOverridesFile,
  validateBuiltinGeneOverridesFile,
  type BuiltinGeneOverridesFile,
} from './builtinGeneOverrides';
import {
  applyBuiltinGeneOverrides,
  evaluatePhenotype,
  getBaseLocusDefinition,
  LOCI_ORDER,
  LOCUS_DEFINITIONS,
  makeGenotype,
} from './genetics';

test('validateBuiltinGeneOverridesFile validates Core & Fun overrides and rejects invalid fields', () => {
  const allowed = new Set<string>(LOCI_ORDER);

  const valid = validateBuiltinGeneOverridesFile(
    {
      schemaVersion: BUILTIN_GENE_OVERRIDES_SCHEMA_VERSION,
      genes: {
        pastel: {
          name: 'Lemon Pastel',
          superName: 'Ultra Lemon',
          rarityWeight: 2.4,
          palette1x: {
            base: '#ffe45e',
            patternPrimary: '#3a2c1c',
            bodyOpacity: 0.96,
            pigmentWeight: 0.9,
          },
        },
        chevron: {
          field1x: {
            field: 'angled_waves',
            operation: 'blend',
            strength: 0.92,
            frequency: 1.35,
            paramOverrides: { coverage: 0.42 },
          },
        },
      },
    },
    allowed
  );

  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.genes.pastel?.name, 'Lemon Pastel');
    assert.equal(valid.data.genes.pastel?.palette1x?.base, '#FFE45E');
    assert.equal(valid.data.genes.chevron?.field1x?.strength, 0.92);
  }

  const badColor = validateBuiltinGeneOverridesFile(
    {
      schemaVersion: 1,
      genes: {
        pastel: {
          palette1x: { base: 'not-a-hex', patternPrimary: '#112233' },
        },
      },
    },
    allowed
  );
  assert.equal(badColor.ok, false);

  const missingTex = validateBuiltinGeneOverridesFile(
    {
      schemaVersion: 1,
      genes: {
        chevron: {
          field1x: { field: 'custom_map', operation: 'blend', strength: 0.8 },
        },
      },
    },
    allowed
  );
  assert.equal(missingTex.ok, false);

  const unknownLocus = validateBuiltinGeneOverridesFile(
    {
      schemaVersion: 1,
      genes: {
        nonexistent_gene: { name: 'Fake' },
      },
    },
    allowed
  );
  assert.equal(unknownLocus.ok, false);
});

test('serializeBuiltinGeneOverridesFile produces deterministic, clean TypeScript source', () => {
  const file: BuiltinGeneOverridesFile = {
    schemaVersion: 1,
    genes: {
      chevron: { name: 'Sharp Chevron' },
      albino: { rarityWeight: 3.8 },
    },
  };
  const source = serializeBuiltinGeneOverridesFile(file);
  assert.ok(source.includes('export const BUILTIN_GENE_OVERRIDES: BuiltinGeneOverridesFile ='));
  // Keys must be alphabetically sorted so git diffs stay clean
  assert.ok(source.indexOf('"albino"') < source.indexOf('"chevron"'));
});

test('applyBuiltinGeneOverrides updates Core, Fun Original, and Fun Elemental genes live and resets cleanly', () => {
  const originalSnapshot = getBuiltinGeneOverridesSnapshot();
  const basePastel = getBaseLocusDefinition('pastel');
  const baseChevron = getBaseLocusDefinition('chevron');
  const baseBismuth = getBaseLocusDefinition('bismuth');

  try {
    applyBuiltinGeneOverrides({
      schemaVersion: 1,
      genes: {
        pastel: {
          name: 'Solar Pastel',
          superName: 'Hyper Solar Pastel',
          palette1x: {
            base: '#1288CC',
            patternPrimary: '#0B2233',
            pigmentWeight: 1.0,
          },
        },
        chevron: {
          field1x: {
            field: 'crystal_facets',
            operation: 'blend',
            strength: 0.95,
            frequency: 1.4,
          },
        },
        bismuth: {
          name: 'Prism Bismuth',
          palette1x: {
            base: '#44FFAA',
            patternPrimary: '#112244',
            bodyOpacity: 0.72,
            pigmentWeight: 1.0,
          },
        },
      },
    });

    assert.equal(LOCUS_DEFINITIONS.pastel.name, 'Solar Pastel');
    assert.equal(LOCUS_DEFINITIONS.bismuth.name, 'Prism Bismuth');

    const pastel1x = evaluatePhenotype(makeGenotype({ pastel: [1, 0] }), 0.5);
    assert.equal(pastel1x.morphName, 'Solar Pastel');
    const pastel2x = evaluatePhenotype(makeGenotype({ pastel: [1, 1] }), 0.5);
    assert.equal(pastel2x.morphName, 'Hyper Solar Pastel');

    const chevron1x = evaluatePhenotype(makeGenotype({ chevron: [1, 0] }), 0.5);
    assert.equal(chevron1x.skinSpec?.contributions[0]?.field, 'crystal_facets');

    const bismuth2x = evaluatePhenotype(makeGenotype({ bismuth: [1, 1] }), 0.5);
    assert.equal(bismuth2x.morphName, 'Prism Bismuth');
    assert.ok((bismuth2x.palette.bodyOpacity ?? 1) <= 0.75);
  } finally {
    applyBuiltinGeneOverrides(originalSnapshot);
  }

  // Original code defaults are completely restored after reset
  assert.equal(LOCUS_DEFINITIONS.pastel.name, basePastel.name);
  assert.equal(LOCUS_DEFINITIONS.chevron.name, baseChevron.name);
  assert.equal(LOCUS_DEFINITIONS.bismuth.name, baseBismuth.name);
});

test('WYSIWYG single-slider override modifies ONLY that parameter without resetting any other gene params or DCU filters', () => {
  const originalSnapshot = getBuiltinGeneOverridesSnapshot();
  try {
    applyBuiltinGeneOverrides({ schemaVersion: 1, genes: {} });

    const cases: Array<{
      locus: 'ghi' | 'mojave' | 'enchi' | 'cobblestone' | 'milksnake';
      paramKey: 'cellConnectivity' | 'seedMobility' | 'frequencyU' | 'coverage';
      nextVal: number;
    }> = [
      { locus: 'ghi', paramKey: 'cellConnectivity', nextVal: 0.91 },
      { locus: 'mojave', paramKey: 'seedMobility', nextVal: 0.64 },
      { locus: 'enchi', paramKey: 'frequencyU', nextVal: 1.45 },
      { locus: 'cobblestone', paramKey: 'coverage', nextVal: 0.68 },
      { locus: 'milksnake', paramKey: 'frequencyU', nextVal: 1.35 },
    ];

    for (const tc of cases) {
      applyBuiltinGeneOverrides({ schemaVersion: 1, genes: {} });
      const before = evaluatePhenotype(makeGenotype({ [tc.locus]: [1, 0] }), 0.42);
      const beforeParams = before.skinSpec!.params;
      const firstC = before.skinSpec!.contributions[0];

      applyBuiltinGeneOverrides({
        schemaVersion: 1,
        genes: {
          [tc.locus]: {
            field1x: {
              field: firstC?.field ?? 'voronoi_network',
              operation: firstC?.operation ?? 'blend',
              strength: firstC?.strength ?? 0.82,
              frequency: firstC?.frequency ?? Number(beforeParams.frequency.toFixed(2)),
              ...(firstC?.params ? { params: { ...firstC.params } } : {}),
              paramOverrides: { [tc.paramKey]: tc.nextVal },
            },
          },
        },
      });

      const after = evaluatePhenotype(makeGenotype({ [tc.locus]: [1, 0] }), 0.42);
      const afterParams = after.skinSpec!.params;

      assert.equal(afterParams[tc.paramKey], tc.nextVal, `${tc.locus}.${tc.paramKey} updated`);
      for (const k of Object.keys(beforeParams) as Array<keyof typeof beforeParams>) {
        if (k === tc.paramKey) continue;
        assert.equal(
          afterParams[k],
          beforeParams[k],
          `${tc.locus} untouched param ${String(k)} must remain identical`
        );
      }
      assert.equal(
        after.skinSpec!.contributions.length,
        before.skinSpec!.contributions.length,
        `${tc.locus} must not duplicate contributions`
      );
    }

    // Verify Axanthic custom DCU filter actually applies (not silenced by effPal)
    applyBuiltinGeneOverrides({ schemaVersion: 1, genes: {} });
    const defaultAxMilk = evaluatePhenotype(
      makeGenotype({ axanthic: [1, 1], milksnake: [1, 0] }),
      0.42
    );
    applyBuiltinGeneOverrides({
      schemaVersion: 1,
      genes: {
        axanthic: {
          palette1x: {
            base: '#A0A0A0',
            patternPrimary: '#222222',
            dcuFilter: { melaninScale: 1, xanthoScale: 0.75, erythroScale: 0.75, iridoScale: 1, leucoLift: 0 },
          },
        },
      },
    });
    const softAxMilk = evaluatePhenotype(
      makeGenotype({ axanthic: [1, 1], milksnake: [1, 0] }),
      0.42
    );
    assert.notEqual(
      softAxMilk.palette.accentColor,
      defaultAxMilk.palette.accentColor,
      'Custom Axanthic DCU override must visibly update Axanthic x Milk Band accent color'
    );

    // Verify editing ONLY outline on Lavender Albino changes ONLY outline (zero color shift on base/primary/etc.)
    applyBuiltinGeneOverrides({ schemaVersion: 1, genes: {} });
    const lavBefore = evaluatePhenotype(makeGenotype({ lavenderalbino: [1, 1] }), 0.42).palette;
    applyBuiltinGeneOverrides({
      schemaVersion: 1,
      genes: {
        lavenderalbino: {
          palette1x: { outline: '#552288' },
        },
      },
    });
    const lavAfter = evaluatePhenotype(makeGenotype({ lavenderalbino: [1, 1] }), 0.42).palette;
    assert.equal(lavAfter.outline, '#552288', 'Lavender Albino outline updated');
    assert.equal(lavAfter.base, lavBefore.base, 'Lavender Albino base must not shift');
    assert.equal(lavAfter.patternPrimary, lavBefore.patternPrimary, 'Lavender Albino patternPrimary must not shift');
    assert.equal(lavAfter.patternSecondary, lavBefore.patternSecondary, 'Lavender Albino patternSecondary must not shift');
    assert.equal(lavAfter.headBlush, lavBefore.headBlush, 'Lavender Albino headBlush must not shift');
    assert.equal(lavAfter.eyeIris, lavBefore.eyeIris, 'Lavender Albino eyeIris must not shift');
  } finally {
    applyBuiltinGeneOverrides(originalSnapshot);
  }
});
