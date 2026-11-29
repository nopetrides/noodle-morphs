import { getElementalTier, isSynthesisOnlyLocus } from './elementalSynthesis';
import { countAlleles, isBlueEyedLeucistic, LOCI_ORDER, LOCUS_DEFINITIONS } from './genetics';
import type { GamePhase, MorphDiscovery, SnakeEntity, SnakePhenotype } from './types';

export type AchievementId =
  | 'ACH_FIRST_CLUTCH'
  | 'ACH_RECESSIVE_PROVE'
  | 'ACH_FIRST_SUPER'
  | 'ACH_BEL_COMPLEX'
  | 'ACH_DESIGNER_TRIO'
  | 'ACH_FIRST_SYNTHESIS'
  | 'ACH_APEX_GEM'
  | 'ACH_REAL_COLLECTOR'
  | 'ACH_ELEMENTAL_MASTER'
  | 'ACH_FULL_VIVARIUM'
  | 'ACH_FIRST_SALE'
  | 'ACH_WORKSHOP_PACK';

export interface AchievementDefinition {
  id: AchievementId;
  title: string;
  description: string;
}

export const STEAM_ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    id: 'ACH_FIRST_CLUTCH',
    title: 'First Hatch',
    description: 'Hatch your very first clutch of ball python eggs.',
  },
  {
    id: 'ACH_RECESSIVE_PROVE',
    title: 'Hidden Potential',
    description: 'Prove out a visual recessive morph from Het genetics.',
  },
  {
    id: 'ACH_FIRST_SUPER',
    title: 'Double Dosage',
    description: 'Hatch or own a homozygous 2× Super codominant morph.',
  },
  {
    id: 'ACH_BEL_COMPLEX',
    title: 'Blue-Eyed Beauty',
    description: 'Breed or discover a Blue-Eyed Leucistic complex morph.',
  },
  {
    id: 'ACH_DESIGNER_TRIO',
    title: 'Triple Stack',
    description: 'Own or discover a designer noodle expressing 3 or more visual genes.',
  },
  {
    id: 'ACH_FIRST_SYNTHESIS',
    title: 'Alchemical Spark',
    description: 'Synthesize your first elemental or mineral fusion morph.',
  },
  {
    id: 'ACH_APEX_GEM',
    title: 'Apex Crystalline',
    description: 'Synthesize a Tier 5 apex gem (Diamond, Sapphire, Bismuth, or Jade).',
  },
  {
    id: 'ACH_REAL_COLLECTOR',
    title: 'Botanical Archivist',
    description: 'Discover 15 distinct real-world ball python morphs in the Morphdex.',
  },
  {
    id: 'ACH_ELEMENTAL_MASTER',
    title: 'Periodic Breeder',
    description: 'Discover 20 distinct custom or elemental morphs in the Morphdex.',
  },
  {
    id: 'ACH_FULL_VIVARIUM',
    title: 'Cozy Crowd',
    description: 'Display 6 or more noodles exploring your vivarium at the same time.',
  },
  {
    id: 'ACH_FIRST_SALE',
    title: 'Boutique Breeder',
    description: 'Rehome your first noodle to earn vivarium funds.',
  },
  {
    id: 'ACH_WORKSHOP_PACK',
    title: 'Community Genetics',
    description: 'Install or create a custom Gene Pack.',
  },
];

export interface AchievementEvalContext {
  snakes: readonly SnakeEntity[];
  discoveries: Readonly<Record<string, MorphDiscovery>>;
  clutchesHatched: number;
  totalSnakesSold: number;
  installedPackCount: number;
}

const APEX_TIER5_LOCI = new Set(['diamond', 'sapphire', 'bismuth', 'jade']);

/**
 * Pure deterministic evaluation of all earned Steamworks achievements from current game state.
 * Safe in headless Node tests and browser sessions.
 */
export function evaluateEarnedAchievements(ctx: AchievementEvalContext): AchievementId[] {
  const earned = new Set<AchievementId>();

  if (ctx.clutchesHatched >= 1) earned.add('ACH_FIRST_CLUTCH');
  if (ctx.totalSnakesSold >= 1) earned.add('ACH_FIRST_SALE');
  if (ctx.installedPackCount >= 1) earned.add('ACH_WORKSHOP_PACK');

  const displayedCount = ctx.snakes.filter((s) => s.onDisplay).length;
  if (displayedCount >= 6) earned.add('ACH_FULL_VIVARIUM');

  for (const snake of ctx.snakes) {
    if (snake.phenotype.visualGenes.length >= 3) {
      earned.add('ACH_DESIGNER_TRIO');
    }
    if (isBlueEyedLeucistic(snake.genotype)) {
      earned.add('ACH_BEL_COMPLEX');
    }
    for (const loc of LOCI_ORDER) {
      const c = countAlleles(snake.genotype[loc]);
      if (c === 0) continue;
      const def = LOCUS_DEFINITIONS[loc];
      if (def.mode === 'recessive' && c === 2) {
        earned.add('ACH_RECESSIVE_PROVE');
      }
      if (def.mode === 'codominant' && c === 2) {
        earned.add('ACH_FIRST_SUPER');
      }
      if (isSynthesisOnlyLocus(loc)) {
        const isVisual = def.mode === 'recessive' ? c === 2 : c >= 1;
        if (isVisual) {
          earned.add('ACH_FIRST_SYNTHESIS');
          if (APEX_TIER5_LOCI.has(loc) || getElementalTier(loc) === 5) {
            earned.add('ACH_APEX_GEM');
          }
        }
      }
    }
  }

  let realDiscoveries = 0;
  let customDiscoveries = 0;
  for (const disc of Object.values(ctx.discoveries)) {
    if (disc.morphName.includes('Blue-Eyed Leucistic')) {
      earned.add('ACH_BEL_COMPLEX');
    }
    const isCustom = Boolean(disc.tags?.includes('Custom'));
    if (isCustom) customDiscoveries++;
    else realDiscoveries++;
  }

  if (realDiscoveries >= 15) earned.add('ACH_REAL_COLLECTOR');
  if (customDiscoveries >= 20) earned.add('ACH_ELEMENTAL_MASTER');

  return STEAM_ACHIEVEMENTS.map((a) => a.id).filter((id) => earned.has(id));
}

// --- Smart Steam Rich Presence Formatting ---

export interface SteamRichPresencePayload {
  /** Localization token matching `steam/rich_presence.vdf` (set as `steam_display`) */
  steamDisplay: '#Status_Title' | '#Status_GeneStudio' | '#Status_Morphing' | '#Status_Paused';
  /** Human-readable fallback string (`status` key, strictly kept compact for Friends List readability) */
  status: string;
  /** Substitution tokens passed to `ISteamFriends::SetRichPresence` (e.g. `%sire%`, `%dam%`) */
  tokens: Record<string, string>;
}

/**
 * Formats a single parent's morph phenotype into a compact Friends-List-safe label (default <= 20 chars):
 * - Wild-type -> "Normal" (or "Classic Normal" when budget allows)
 * - Short 1-2 gene morph -> exact morphName ("Pastel", "Killer Bee", "Lava", "Blue-Eyed Leucistic")
 * - Complex multi-gene combo -> headline gene + "+N" ("Super Pastel +3") or "N-gene" fallback.
 */
export function formatParentPresenceLabel(
  phenotype: Pick<SnakePhenotype, 'morphName' | 'visualGenes'>,
  maxChars = 20
): string {
  const budget = Math.max(8, Math.min(40, maxChars));
  const full = phenotype.morphName.trim();
  if (!full || phenotype.visualGenes.length === 0) {
    return 'Classic Normal'.length <= budget ? 'Classic Normal' : 'Normal';
  }
  if (full.length <= budget) {
    return full;
  }

  const genes = phenotype.visualGenes;
  if (genes.length >= 2) {
    const extraCount = genes.length - 1;
    const suffix = ` +${extraCount}`;
    const lead = genes[0].trim();
    if (lead.length + suffix.length <= budget) {
      return `${lead}${suffix}`;
    }
    const countLabel = `${genes.length}-gene`;
    if (countLabel.length <= budget) {
      return countLabel;
    }
  }

  return `${full.slice(0, budget - 1).trimEnd()}…`;
}

export interface RichPresenceContext {
  phase: GamePhase;
  modPacksModalOpen: boolean;
  sire?: SnakeEntity | null;
  dam?: SnakeEntity | null;
  snakeCount: number;
  discoveredCount: number;
}

/**
 * Builds a compact, Steam Friends List-safe Rich Presence payload:
 * - Active breeding: `"Morphing <parent1> × <parent2>"` (compactly formatted so complex combos never clip awkwardly)
 * - Gene Studio: `"Designing in Gene Studio"`
 * - Paused: `"Tending <N> noodles · <M> morphs"`
 * - Title: `"On Title Screen"`
 */
export function buildSteamRichPresence(ctx: RichPresenceContext): SteamRichPresencePayload {
  if (ctx.modPacksModalOpen) {
    return {
      steamDisplay: '#Status_GeneStudio',
      status: 'Designing in Gene Studio',
      tokens: {},
    };
  }

  if (ctx.phase === 'title') {
    return {
      steamDisplay: '#Status_Title',
      status: 'On Title Screen',
      tokens: {},
    };
  }

  if (ctx.phase === 'paused' || !ctx.sire || !ctx.dam) {
    const snakes = String(Math.max(0, Math.floor(ctx.snakeCount)));
    const morphs = String(Math.max(0, Math.floor(ctx.discoveredCount)));
    return {
      steamDisplay: '#Status_Paused',
      status: `Tending ${snakes} noodles · ${morphs} morphs`,
      tokens: { snakes, morphs },
    };
  }

  // Keep total `"Morphing <sire> × <dam>"` cleanly <= ~52 chars for Steam Friends List readability
  const sireLabel = formatParentPresenceLabel(ctx.sire.phenotype, 19);
  const damLabel = formatParentPresenceLabel(ctx.dam.phenotype, 19);
  return {
    steamDisplay: '#Status_Morphing',
    status: `Morphing ${sireLabel} × ${damLabel}`,
    tokens: {
      sire: sireLabel,
      dam: damLabel,
    },
  };
}
