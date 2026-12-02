// AUTO-MANAGED BY NOODLE MORPHS DEV GENE EDITOR
// Run "npm run dev:gene-editor" (or the VS Code "Dev Gene Editor" launch config) to edit Core & Fun genes.
// Edits saved here are compiled directly into the game and can be rolled back cleanly with git.
import type { BuiltinGeneOverridesFile } from './builtinGeneOverrides';

export const BUILTIN_GENE_OVERRIDES: BuiltinGeneOverridesFile = {
  "schemaVersion": 1,
  "genes": {
    "albino": {
      "palette1x": {
        "base": "#564510",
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
    "axanthic": {
      "palette1x": {
        "base": "#847B78",
        "patternPrimary": "#252221",
        "patternSecondary": "#AAA3A0",
        "belly": "#F3EAD8",
        "outline": "#181717",
        "eyeIris": "#5D5958",
        "headBlush": "#706A66",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      }
    },
    "banana": {
      "palette1x": {
        "base": "#F0CC6A",
        "patternPrimary": "#D2BB74",
        "patternSecondary": "#FDF1B9",
        "accentColor": "#000000",
        "speckleColor": "accent",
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
        "accentColor": "#000000",
        "speckleColor": "accent",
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
          "speckleAmount": 0.2,
          "scaleRelief": 0.42,
          "edgeSoftness": 0.065,
          "dorsalBias": -0.18,
          "peakInvertThreshold": 0.92,
          "speckleSizeMax": 0.58,
          "speckleSizeMin": 0.26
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
          "speckleAmount": 0.2,
          "scaleRelief": 0.42,
          "edgeSoftness": 0.065,
          "dorsalBias": -0.18,
          "peakInvertThreshold": 0.92,
          "speckleSizeMax": 0.58,
          "speckleSizeMin": 0.26
        }
      }
    },
    "clown": {
      "palette1x": {
        "base": "#C09252",
        "patternPrimary": "#2C1D14",
        "patternSecondary": "#E4C589",
        "accentColor": "#572B0F",
        "belly": "#F3EAD8",
        "outline": "#1F1711",
        "eyeIris": "#7C5D3B",
        "headBlush": "#492F1C",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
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
          "peakInvertThreshold": 0.99,
          "peakInvertFeather": 0.045,
          "peakInvertStrength": 1,
          "peakInvertValley": 0,
          "peakInvertFalloff": 3,
          "darkInteriorBleed": 0.24,
          "darkBleedFocus": 1,
          "lightInteriorBleed": 0,
          "lightBleedFocus": 0,
          "flankClear": 0.54,
          "cellConnectivity": 0.2,
          "frequencyU": 2.25,
          "frequencyV": 1.65,
          "baseSplitThreshold": 0,
          "patternSplitThreshold": 0
        }
      }
    },
    "desertghost": {
      "palette1x": {
        "base": "#D5D491",
        "patternPrimary": "#0D0906",
        "patternSecondary": "#E8E7B7",
        "belly": "#F3EAD8",
        "outline": "#1F1711",
        "eyeIris": "#7C5D3B",
        "headBlush": "#CACA92",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "field1x": {
        "field": "voronoi_network",
        "operation": "blend",
        "strength": 0.85,
        "frequency": 1,
        "paramOverrides": {
          "coverage": 0.38,
          "cellConnectivity": 0.58,
          "frequencyV": 1.1,
          "frequencyU": 1.2,
          "peakInvertFeather": 0.02,
          "peakInvertThreshold": 0.86,
          "peakInvertStrength": 1,
          "peakInvertFalloff": 3,
          "lightInteriorBleed": 0.4,
          "lightBleedFocus": 1,
          "warpStrength": 0.09,
          "edgeSoftness": 0.15,
          "seedMobility": 0.36
        }
      }
    },
    "enchi": {
      "palette1x": {
        "base": "#CE8E42",
        "patternPrimary": "#452916",
        "patternSecondary": "#F1CA83",
        "belly": "#F3EAD8",
        "outline": "#1F1711",
        "eyeIris": "#7C5D3B",
        "headBlush": "#EAC071",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "palette2x": {
        "base": "#DC963F",
        "patternPrimary": "#4D2D17",
        "patternSecondary": "#F8DB96",
        "belly": "#F3EAD8",
        "outline": "#1F1711",
        "eyeIris": "#7C5D3B",
        "headBlush": "#F4CB7B",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "field1x": {
        "field": "transverse_waves",
        "operation": "modulate",
        "strength": 0.408,
        "frequency": 1.45,
        "paramOverrides": {
          "peakInvertThreshold": 0.99,
          "peakInvertStrength": 1,
          "peakInvertValley": 0,
          "frequencyV": 1.15,
          "edgeSoftness": 0.065,
          "seedMobility": 0,
          "cellConnectivity": 0,
          "warpStrength": 0.09,
          "coverage": 0.32,
          "flankClear": 0,
          "darkBleedFocus": 0.1,
          "lightInteriorBleed": 0.48,
          "lightBleedFocus": 0.05,
          "darkInteriorBleed": 0.52,
          "blush": 0.48,
          "flankFlame": 0.76
        }
      },
      "field2x": {
        "field": "transverse_waves",
        "operation": "modulate",
        "strength": 0.55,
        "frequency": 1.35,
        "paramOverrides": {
          "peakInvertThreshold": 0.99,
          "peakInvertStrength": 1,
          "peakInvertValley": 0,
          "frequencyV": 1.15,
          "edgeSoftness": 0.065,
          "seedMobility": 0,
          "cellConnectivity": 0,
          "warpStrength": 0.09,
          "coverage": 0.32,
          "flankClear": 0,
          "darkBleedFocus": 0.1,
          "lightInteriorBleed": 0.48,
          "lightBleedFocus": 0.05,
          "darkInteriorBleed": 0.52,
          "blush": 0.48,
          "flankFlame": 0.76
        }
      }
    },
    "fire": {
      "palette1x": {
        "base": "#C39A4F",
        "patternPrimary": "#463726",
        "patternSecondary": "#E2E2A0",
        "belly": "#F3EAD8",
        "outline": "#1F1711",
        "eyeIris": "#291F14",
        "headBlush": "#BFBE8A",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "palette2x": {
        "base": "#FAF8F0",
        "patternPrimary": "#FFFCF5",
        "patternSecondary": "#FFFFFF",
        "belly": "#FFFFFF",
        "outline": "#CFC8B4",
        "eyeIris": "#262321",
        "headBlush": "#FFFDF5",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "field1x": {
        "field": "voronoi_network",
        "operation": "blend",
        "strength": 0.82,
        "frequency": 0.92,
        "paramOverrides": {
          "warpStrength": 0,
          "symmetry": 0,
          "cellConnectivity": 0.18,
          "blush": 0.2,
          "lightInteriorBleed": 0.6
        }
      },
      "field2x": {
        "field": "voronoi_network",
        "operation": "blend",
        "strength": 0.82,
        "frequency": 0.96,
        "paramOverrides": {
          "warpStrength": 0,
          "symmetry": 0,
          "cellConnectivity": 0.18,
          "blush": 0.2,
          "lightInteriorBleed": 0.6
        }
      }
    },
    "ghi": {
      "field1x": {
        "field": "magma_fissures",
        "operation": "warp",
        "strength": 0.328,
        "frequency": 0.85,
        "paramOverrides": {
          "peakInvertFeather": 0.25,
          "peakInvertStrength": 0.9,
          "peakInvertThreshold": 1,
          "peakInvertFalloff": 1.75,
          "peakInvertValley": 0,
          "coverage": 0.64,
          "cellConnectivity": 0.84,
          "frequencyV": 1.95,
          "seedMobility": 0.76,
          "warpStrength": 0.27,
          "edgeSoftness": 0.095,
          "frequencyU": 1.95
        }
      },
      "field2x": {
        "field": "magma_fissures",
        "operation": "subtract",
        "strength": 0.45,
        "frequency": 0.5,
        "paramOverrides": {
          "peakInvertFeather": 0.25,
          "peakInvertStrength": 0.9,
          "peakInvertThreshold": 1,
          "peakInvertFalloff": 1.75,
          "peakInvertValley": 0,
          "coverage": 0.64,
          "cellConnectivity": 0.84,
          "frequencyV": 1.95,
          "seedMobility": 0.76,
          "warpStrength": 0.27,
          "edgeSoftness": 0.095,
          "frequencyU": 1.95
        }
      }
    },
    "hypo": {
      "palette1x": {
        "base": "#93694D",
        "patternPrimary": "#462F0C",
        "patternSecondary": "#E7E6B2",
        "belly": "#F3EAD8",
        "outline": "#867C62",
        "eyeIris": "#7C5D3B",
        "headBlush": "#C7C68C",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "field1x": {
        "field": "voronoi_network",
        "operation": "blend",
        "strength": 0.82,
        "frequency": 0.92,
        "paramOverrides": {
          "lightInteriorBleed": 0,
          "darkInteriorBleed": 0.96,
          "lightBleedFocus": 0,
          "peakInvertFeather": 0.07,
          "peakInvertFalloff": 3,
          "peakInvertValley": 0.16
        }
      }
    },
    "lavenderalbino": {
      "palette1x": {
        "outline": "#D1B5E1"
      }
    },
    "leopard": {
      "field1x": {
        "field": "shattered_mosaic",
        "operation": "union",
        "strength": 0.8,
        "frequency": 1.08,
        "params": {
          "mode": 1
        },
        "paramOverrides": {
          "coverage": 0.3,
          "frequencyV": 0.35,
          "cellConnectivity": 1,
          "seedMobility": 1,
          "edgeSoftness": 0.12,
          "frequencyU": 1.9,
          "peakInvertThreshold": 1,
          "peakInvertFeather": 0.005,
          "peakInvertFalloff": 3,
          "peakInvertValley": 0,
          "peakInvertStrength": 1,
          "warpStrength": 0.57,
          "speckleAmount": 0,
          "blush": 0.36,
          "darkBleedFocus": -0.25,
          "symmetry": 0.28,
          "dorsalBeading": 1,
          "flankClear": 0.5,
          "dorsalRails": 0.02,
          "dorsalStripe": 0
        }
      },
      "field2x": {
        "field": "shattered_mosaic",
        "operation": "union",
        "strength": 0.628,
        "frequency": 1.08,
        "params": {
          "mode": 1
        },
        "paramOverrides": {
          "coverage": 0.3,
          "frequencyV": 0.35,
          "cellConnectivity": 1,
          "seedMobility": 1,
          "edgeSoftness": 0.12,
          "frequencyU": 1.9,
          "peakInvertThreshold": 1,
          "peakInvertFeather": 0.005,
          "peakInvertFalloff": 3,
          "peakInvertValley": 0,
          "peakInvertStrength": 1,
          "warpStrength": 0.57,
          "speckleAmount": 0,
          "blush": 0.36,
          "darkBleedFocus": -0.25,
          "symmetry": 0.28,
          "dorsalBeading": 1,
          "flankClear": 0.5,
          "dorsalRails": 0.02,
          "dorsalStripe": 0
        }
      }
    },
    "pinstripe": {
      "palette1x": {
        "base": "#B78E53",
        "patternPrimary": "#332519",
        "patternSecondary": "#E6CFA7",
        "belly": "#F3EAD8",
        "outline": "#1F1711",
        "eyeIris": "#7C5D3B",
        "headBlush": "#917147",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "field1x": {
        "field": "longitudinal_waves",
        "operation": "smoothUnion",
        "strength": 0.468,
        "frequency": 1,
        "params": {
          "trackOffset": 0.24,
          "trackWidth": 0.075,
          "dotted": 0.35
        },
        "paramOverrides": {
          "cellConnectivity": 0,
          "seedMobility": 0,
          "symmetry": 0,
          "edgeSoftness": 0.02,
          "coverage": 0.14,
          "frequencyV": 0.85,
          "frequencyU": 1.55,
          "dorsalStripe": 1,
          "flankClear": 0.08,
          "dorsalBeading": 0.08,
          "dorsalRails": 0.56,
          "baseSplitThreshold": 0,
          "patternSplitThreshold": 0,
          "lightInteriorBleed": 1,
          "lightBleedFocus": -1,
          "darkInteriorBleed": 0,
          "flankFlame": 0.68
        }
      }
    },
    "spider": {
      "palette1x": {
        "base": "#B48950",
        "patternPrimary": "#1A140F",
        "patternSecondary": "#ECE2D0",
        "belly": "#FDFBF7",
        "outline": "#1F1711",
        "eyeIris": "#7C5D3B",
        "headBlush": "#917147",
        "bodyOpacity": 1,
        "pigmentWeight": 0.9
      },
      "field1x": {
        "field": "voronoi_network",
        "operation": "smoothUnion",
        "strength": 0.55,
        "frequency": 0.8,
        "paramOverrides": {
          "seedMobility": 0.66,
          "frequencyV": 0.65,
          "frequencyU": 1.55,
          "cellConnectivity": 0.58,
          "warpStrength": 0,
          "coverage": 0.3,
          "edgeSoftness": 0.135,
          "symmetry": 0.82,
          "dorsalBias": 0.34,
          "flankFlame": 1,
          "lightBleedFocus": 0.75,
          "darkInteriorBleed": 0.8,
          "darkBleedFocus": -1,
          "blush": 0.08,
          "lightInteriorBleed": 0,
          "peakInvertThreshold": 1,
          "peakInvertStrength": 1,
          "peakInvertValley": 0,
          "peakInvertFalloff": 0.2,
          "peakInvertFeather": 0.005,
          "flankClear": 0.58,
          "dorsalStripe": 0.12,
          "dorsalBeading": 0.66
        }
      }
    }
  }
};
