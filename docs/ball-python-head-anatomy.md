# Ball Python (*Python regius*) — Top-Down Head Anatomy & V3 Sculpted Skull

> **Redaction Notice:** All third-party real-world macro head photographs used as anatomical reference are omitted from this repository because they are not redistributable. Only design specifications and original procedural renders from Noodle Morphs' Canvas2D engine are included below.

---

## 1. Anatomical Station Profile (Neck Base → Rostral Tip)

Top-down *Python regius* heads follow a distinct 11-station pear/spade silhouette (`length / maxWidth = 1.64`):

| Station `s` (`0 = neck`, `1 = tip`) | Half-Width (`× maxHalfW`) | Anatomical Landmark |
|---:|---:|---|
| `0.00` | `0.50` | Neck-to-skull base pinch |
| `0.10` | `0.83` | Rear skull widens behind jaw hinge |
| `0.23` | `1.00` | **Widest** — muscular temporal / jaw cheeks |
| `0.39` | `0.90` | Cheeks taper forward |
| `0.51` | `0.70` | Pre-orbital narrowing |
| `0.59` | `0.64` | **Orbital eye socket shelf** |
| `0.71` | `0.59` | Snout bridge extends |
| `0.83` | `0.57` | Rounded **labial heat-pit cushion** ("puppy snout") |
| `0.93` | `0.47` | Nostril rounding |
| `0.98` | `0.28` | Blunt rostral curve |
| `1.00` | `0.00` | Soft rounded rostral tip |

---

## 2. Active Design: V3 ("Natural-Cute") Rigid Skull (`src/game/snakeRenderer.ts`)

1. **Rigid Sculpted Skull Contour & Seamless Neck Blend:** Anchored to the rigid skull pivot (`points[1]`, `maxHalfW = baseRadius * 0.62`, scaled subtly up to `+6.5%` when periscoping), with subtle labial heat-pit scalloping along `s = 0.72–0.92`. The outer skull outline and selection ring trace an **open-back rim** (`s = 0.04` left cheek → snout → right cheek — never stroking across the back of the neck), while the rear skull fill, dark lateral frame, and eye stripes feather smoothly (`s = -0.05..0.18`) into the UV-warped neck skin underneath.
2. **Expressive Tucked Eyes (V3):** Glossy oval eyes (`rx = 0.22`, `ry = 0.165`) seated at `0.88×` of the orbital socket width (`s = 0.58`), kissing the skull rim without bulging so **Blue-Eyed Leucistic** sky-blue eyes, **Albino** ruby eyes, and **Pastel** green eyes remain readable at `1×` terrarium zoom.
3. **Labial Heat Pits & Nostrils:** Four recessed heat-pit dimples curving along each side of the snout rim (`s = 0.74, 0.80, 0.86, 0.915`) plus upward-facing nostrils at `s = 0.865`.
4. **Morph-Aware Head Markings:**
   - **Neck → Cheek → Eye → Nose V-Stripes:** Continuous luminous cheek/eye stripes sweeping from the neck base along the jaw cheeks, over the orbital shelf, and converging down the snout around a dark central crown spearhead and blushed parietal headstamp.
   - **Special Morph Handling:** Pearlescent 3D skull shading for Blue-Eyed Leucistics, bold dark skull caps for Clown, translucent opacity support for Air / Glass / Crystal / Gem morphs, and flipped ventral chin shields for upside-down Spider ("Dinnerbone") snakes.
   - **Tongue, Elevation Shadow & Selection Ring:** Forked tongue flicks from the sculpted rostral tip (`s = 0.98`), contact shadows offset dynamically with `headElevation` during periscoping, and hover/selection outlines wrap both body and open-back skull rim cleanly.

---

## 3. Procedural Comparison Grid (V1 vs. V2 vs. V3 Active)

Original procedural Canvas2D renders comparing **V1**, **V2**, and the active **V3** head style across **Classic Normal**, **Blue-Eyed Leucistic**, and **Albino** paired with `3×` head close-up insets:

![Procedural V1 vs V2 vs V3 Head and Full-Body Comparison](./assets/ball_python_head_grid.png)
