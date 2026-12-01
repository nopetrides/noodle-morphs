// AUTO-MANAGED BY NOODLE MORPHS DEV GENE EDITOR
// Run "npm run dev:gene-editor" (or the VS Code "Dev Gene Editor" launch config) to edit Core & Fun genes.
// Edits saved here are compiled directly into the game and can be rolled back cleanly with git.
import type { BuiltinGeneOverridesFile } from './builtinGeneOverrides';

export const BUILTIN_GENE_OVERRIDES: BuiltinGeneOverridesFile = {
  "schemaVersion": 1,
  "genes": {
    "albino": {
      "palette1x": {
        "base": "#DBBC4D",
        "patternPrimary": "#F2EAE4",
        "patternSecondary": "#FBFCAB",
        "belly": "#FFFDF7",
        "outline": "#DBB14D",
        "eyeIris": "#F25A74",
        "headBlush": "#F9F998",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      }
    },
    "banana": {
      "palette1x": {
        "base": "#F0CC6A",
        "patternPrimary": "#B3A784",
        "patternSecondary": "#FDF1B9",
        "belly": "#FCF7EA",
        "outline": "#C3B692",
        "eyeIris": "#B5748A",
        "headBlush": "#EBD3F2",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "palette2x": {
        "base": "#E8B7AB",
        "patternPrimary": "#E1B7BF",
        "patternSecondary": "#F2E29C",
        "belly": "#FCF7EA",
        "outline": "#997082",
        "eyeIris": "#B5748A",
        "headBlush": "#EBD3F2",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "field1x": {
        "field": "voronoi_network",
        "operation": "blend",
        "strength": 0.85,
        "frequency": 0.89,
        "paramOverrides": {
          "coverage": 0.32,
          "warpStrength": 0.24,
          "blush": 0.56,
          "flankFlame": 0.15,
          "speckleAmount": 0.42,
          "scaleRelief": 0.42,
          "edgeSoftness": 0.065,
          "dorsalBias": -0.18,
          "peakInvertThreshold": 0.92
        }
      },
      "field2x": {
        "field": "voronoi_network",
        "operation": "blend",
        "strength": 0.82,
        "frequency": 0.89,
        "paramOverrides": {
          "coverage": 0.32,
          "warpStrength": 0.24,
          "blush": 0.58,
          "flankFlame": 0.15,
          "speckleAmount": 0.55,
          "scaleRelief": 0.42,
          "edgeSoftness": 0.065,
          "dorsalBias": -0.18,
          "peakInvertThreshold": 0.92
        }
      }
    },
    "clown": {
      "field1x": {
        "field": "voronoi_network",
        "operation": "blend",
        "strength": 0.65,
        "frequency": 1,
        "paramOverrides": {
          "coverage": 0.32,
          "frequency": 0.89,
          "aspectRatio": 0.9,
          "warpStrength": 0,
          "blush": 0.33,
          "flankFlame": 0.15,
          "speckleAmount": 0,
          "scaleRelief": 0.42,
          "edgeSoftness": 0.055,
          "dorsalBias": 0.62,
          "symmetry": 0.7,
          "widthContrast": 0.18,
          "baseTaper": 0.24,
          "crownNotch": 0.1,
          "localWidthVariation": 0.28,
          "regionalCoherence": 0.75,
          "eyeCount": 0,
          "eyeStrength": 0,
          "accentBandStrength": 0,
          "peakInvertThreshold": 0.97,
          "peakInvertFeather": 0.005,
          "peakInvertStrength": 1,
          "peakInvertValley": 0,
          "peakInvertFalloff": 2.7,
          "darkInteriorBleed": 0.64,
          "darkBleedFocus": 1,
          "lightInteriorBleed": 0,
          "lightBleedFocus": 0
        }
      }
    }
  }
};
