# Ball Python (*Python regius*) — Body Anatomy Study & Procedural Spine Specification

> **Redaction Notice:** All third-party real-world reference photographs used during measurement are omitted from this repository because they are not redistributable. Only empirical measurements, methodology notes, and original procedural renders from Noodle Morphs' Canvas2D engine are included below.

---

## 1. Reference Extraction Methodology

Four top-down *Python regius* reference silhouettes spanning different ages, builds, morphs, and studio backgrounds were analyzed to establish anatomical taper curves:

1. **White Piebald on Pure White Backdrop (Breeding Adult):**
   - Separated white scales from flat studio background using Sobel gradient magnitude (diamond scale micro-texture and silhouette rim), chroma/saturation (`max - min`), and luminance shading (`255 - lum`).
   - Preserved enclosed white coil pockets via small-hole-only morphological fill (`<= 240 px²`) so touching bends did not fuse in the distance transform.
2. **Open-S Sub-Adult on White Backdrop (Zero Self-Overlap):**
   - Extracted the centerline automatically via 2-pass BFS geodesic endpoints followed by an `EDT`-weighted Dijkstra medial-axis ridge path (`stepCost = dist / (edt + 0.6)^2.2`).
3. **Heavy Coiled Mature Albino on Dark Coco-Husk Substrate:**
   - Recovered shadowed coils using an illumination-invariant chromaticity filter (`G / R > 0.71` vs. substrate `0.52–0.64`) and carved self-contact shadow valleys (`localMean_14 - smoothLum > 28`) prior to running the Euclidean Distance Transform (`EDT`).
4. **Standard Pastel on Pure Black Backdrop (Zero Self-Overlap):**
   - Applied low-luminance/chroma foreground detection (`lum > 18 || sat > 12`) with morphological closing (`r = 5`) to bridge jet-black dorsal saddles flush with the outer silhouette, followed by geodesic centerline extraction.

For each cleaned silhouette mask, an exact `O(W·H)` Felzenszwalb–Huttenlocher 2D Euclidean Distance Transform (`EDT`) measured the half-width `r(t)` at 101 uniform arc-length stations from snout tip (`t = 0.00`) to tail tip (`t = 1.00`).

---

## 2. Empirical Measurements Across Reference Builds

| Reference Build | Length : Max Width (`L : D_max`) | Head Peak (`R_head / R_max` at `t`) | Neck Min (`R_neck / R_max` at `t`) | Mid-Body Peak (`t`) | Tail Drop (`t`) | Tail Tip |
|---|---:|---:|---:|---:|---|---:|
| **Younger / Sleek Open-S** | **`17.6 : 1`** | **`0.67×`** (`0.05`) | **`0.32×`** (`0.08`) | `0.51` | `0.86 → 1.00` | `0.07×` |
| **Healthy Breeding Adult (Pied)** | **`15.7 : 1`** | **`0.57×`** (`0.05`) | **`0.41×`** (`0.09`) | `0.49` | `0.85 → 1.00` | `0.08×` |
| **Standard Adult (Pastel)** | **`16.1 : 1`** | **`0.57×`** (`0.04`) | **`0.39×`** (`0.09`) | `0.52` | `0.88 → 1.00` | `0.08×` |
| **Heavy Mature Adult (Albino)** | **`15.5 : 1`** | **`0.37–0.44×`** (`0.05`) | **`~0.30×`** (`0.09`) | `0.38–0.73` *(rear bulk)* | `0.84 → 1.00` | `0.05×` |

### Key Anatomical Characteristics
- **Slender S-Neck:** Every build pinches behind the jaw (`t = 0.08–0.09`) down to `~0.34–0.40×` of max body width, enabling tight S-curves and periscoping without dragging the heavy torso.
- **Posterior-Shifted Mid-Body & Brisk Tail Taper:** Adult girth swells smoothly through the shoulders into a broad mid-body plateau and tapers briskly into a short pointed tail (`0.08×`).

---

## 3. Length-to-Width Experimentation & Active `9.0:1` Specification

Four live-simulated length-to-width options (`9.0:1`, `10.5:1`, `12.0:1`, and `14.0:1`) were evaluated at identical `15px` base girth across Classic Normal, Blue-Eyed Leucistic, and Albino to balance anatomical taper, top-down visual appeal, and rendering performance:

![Ball Python Length-to-Width Experimentation Grid](./assets/ball_python_length_ratio_grid.png)

### Active Engine Specification (`9.0:1` · `26` Segments Unified Across All Views)

All body proportions and length-dependent parameters are driven by a single configurable module, `src/game/snakeAnatomyConfig.ts` (`lengthToWidthRatio = 9.0`, `segmentCount = 26`, `terrariumBaseRadius = 15.0`), exposing `getSnakeAnatomyConfig()`, `setSnakeAnatomyConfig()`, `resetSnakeAnatomyConfig()`, and `getDerivedSnakeAnatomyMetrics()` for tuning and modding:

- **Terrarium Spine (`src/components/TerrariumCanvas.tsx`, `src/game/spine.ts`):** `26` segments (`segLen = 10.8`, `baseRadius = 15.0` in `1280×720` virtual units → **`9.0:1`**).
- **Collection & Breeding Previews (`src/game/renderScheduler.ts`):** Unified **`26` segments** deriving `segLen = (lengthToWidthRatio * 2 * baseRad) / (segmentCount - 1)` so every card and breeding slot matches the exact configured terrarium ratio (scaling `segLen` and `baseRad` proportionally on narrow thumbnails).
- **Anatomical Radius Profile (`getBallPythonRadius`):**
  - Slender neck `0.34 → 0.42×` over `t = 0.05..0.165`, smooth shoulder swell `0.42 → 1.00×` over `t = 0.165..0.35`, plump mid-body plateau across `t = 0.35..0.68`, posterior taper `0.68..0.85`, and pointed tail tip `0.08×`.
- **Vigour-Driven Girth (`computeVigorGirthScale`):**
  - Scales mid-body girth smoothly in **`[0.84, 1.14]`** from `lineageVigor` and `currentVigor` while keeping skull and neck slender, updating live via `applySpineGirthScale()`.
- **Locomotion & Behavioral Motion Modes (`src/game/spine.ts`, `src/game/snakeRenderer.ts`):**
  - **Open-S Slither (`slither`):** Ground-referenced trail following with physical thickness-based curvature limits (`segmentLength / (localR * 1.5)`) and anatomy-derived open-S phase advance (`slitherPhaseRate`, `slitherAmp = 0.54`).
  - **Periscoping / Looking Around (`periscope`):** Keeps posterior body nodes (`periscopeAnchorIndex..N-1`) planted on the substrate while lifting the slender neck and head (`headElevation → 1`, elevated offset shadow + subtle perspective boost). Starts smoothly from the neck's current pose with zero snap, panning calmly with randomized look durations and random pauses.
- **Ratio-Matched Pattern & Scale Density (`src/game/skinField.ts`, `src/game/snakeRenderer.ts`):**
  - `LONGITUDINAL_DENSITY = 1.08` with `48` dorsal scale rows (matching `sampleScaleRelief` and Calico's scale grid) and `288×64` high-res skin textures (`208×48` on mini cards), preserving Piebald `headGuard` and Calico `posteriorRamp` on raw `u ∈ [0, 1]`.
  - **Seamless Head–Neck Transition:** Open-back skull outline (`s = 0.04` left cheek → snout → right cheek) with feathered rear skull fill and morph markings (`s = -0.05..0.18`).

### Silhouette Length Exploration (Original Engine Renders)

![Procedural Length-Ratio Comparison](./assets/ball_python_length_variants.png)
