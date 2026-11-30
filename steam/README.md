# Noodle Morphs — Steamworks Partner Configuration (AppID `1529670`)

This folder holds ready-to-upload Steamworks Partner templates for **Noodle Morphs** (AppID **`1529670`**).
**Security rule:** Never commit Steamworks Web API keys, publisher tokens, or SteamPipe login credentials here.

---

## 1. Rich Presence Localization (`steam/rich_presence.vdf`)

Upload `steam/rich_presence.vdf` in **Steamworks Partner → App Admin (`1529670`) → Community → Rich Presence Localization**, then publish your Steamworks changes.

Tokens set by the game at runtime:
- `#Status_Title` → `"On Title Screen"`
- `#Status_GeneStudio` → `"Designing in Gene Studio"`
- `#Status_Morphing` → `"Morphing %sire% × %dam%"` *(automatically condensed to stay crisp inside Steam's narrow Friends List, e.g. `"Morphing Super Pastel +3 × Banana +2"`)*
- `#Status_Paused` → `"Tending %snakes% noodles · %morphs% morphs"`

---

## 2. Steam Achievements (`12` Achievements + Ready-to-Upload CSV & Icons)

- **Bulk Import CSVs (upload both):**
  1. `steam/1529670-achievements-definitions.csv` — achievement API names, permissions, and spoiler flags (`ACH_APEX_GEM` is marked `spoiler=true`).
  2. `steam/1529670-achievements-localization.csv` — English display names & descriptions (`api_name,field,english`, 2 rows per achievement; required to clear Steamworks' *"Missing string in English"* notice).
- **256×256 Game-Rendered Icons:** Every achievement has a 256×256 color icon (`steam/achievements/<API_NAME>.png`) rendered directly from the game's Canvas2D engine. Regenerate anytime after tweaking morph art via `npm run steam:render-icons`.

| API Name | Display Name | Description | Spoiler |
|---|---|---|---|
| `ACH_FIRST_CLUTCH` | First Hatch | Hatch your very first clutch of ball python eggs. | No |
| `ACH_RECESSIVE_PROVE` | Hidden Potential | Prove out a visual recessive morph from Het genetics. | No |
| `ACH_FIRST_SUPER` | Double Dosage | Hatch or own a homozygous 2× Super codominant morph. | No |
| `ACH_BEL_COMPLEX` | Blue-Eyed Beauty | Breed or discover a Blue-Eyed Leucistic complex morph. | No |
| `ACH_DESIGNER_TRIO` | Triple Stack | Own or discover a designer noodle expressing 3 or more visual genes. | No |
| `ACH_FIRST_SYNTHESIS` | Alchemical Spark | Synthesize your first elemental or mineral fusion morph. | No |
| `ACH_APEX_GEM` | Apex Crystalline | Synthesize a Tier 5 apex gem (Diamond, Sapphire, Bismuth, or Jade). | Yes |
| `ACH_REAL_COLLECTOR` | Botanical Archivist | Discover 15 distinct real-world ball python morphs in the Morphdex. | No |
| `ACH_ELEMENTAL_MASTER` | Periodic Breeder | Discover 20 distinct custom or elemental morphs in the Morphdex. | No |
| `ACH_FULL_VIVARIUM` | Cozy Crowd | Display 6 or more noodles exploring your vivarium at the same time. | No |
| `ACH_FIRST_SALE` | Boutique Breeder | Rehome your first noodle to earn vivarium funds. | No |
| `ACH_WORKSHOP_PACK` | Community Genetics | Install or create a custom Gene Pack. | No |

---

## 3. Steam Auto-Cloud Configuration

Configure **Steamworks Partner → Application → Steam Cloud → Auto-Cloud**:

- **Quota:** e.g. `10 MB` per user, `100` files (compact v2 saves are typically `2–20 KB` each).
- **Root:** `WinAppDataRoaming`
- **Subdirectory:** `noodle-morphs/saves/{64BitSteamID}`
- **Pattern:** `*.json`
- **Recursive:** `false` *(keeps `backups/`, `settings.json`, and `window.json` strictly excluded from Cloud sync so device-specific window/display settings never conflict across PCs or Steam Deck!)*
- **OS Root Override (Linux / SteamOS native, if shipped later):**
  - Original Root: `WinAppDataRoaming`
  - OS: `Linux`
  - New Root: `LinuxXdgConfigHome`
  - Add/Replace Path: `noodle-morphs/saves/{64BitSteamID}`

---

## 4. Steam Workshop & Community Gene Packs (`electron/workshopManager.cjs`)

Enable Steam Workshop in **Steamworks Partner → App Admin (`1529670`) → Application → Steam Workshop**:
- **Workshop Type:** Regular Workshop (ISteamUGC)
- **Recommended Tags:** `Gene Pack`, `Custom Morphs`, `Synthesis`, `Elemental`, `Realistic`
- **File Quota:** `10 MB` per item is plenty (the client enforces a `2 MB` cap on `pack.json` and `1 MB` on `preview.png`).
- **UGC Format:** Every published Workshop item contains a sandboxed, schema-validated `pack.json` (zero executable JavaScript) plus an auto-rendered `512×512` `preview.png` showcase thumbnail.
- **Runtime Behavior:**
  - On desktop launch (`src/main.tsx`), subscribed Workshop items are synced automatically via `workshopManager.syncSubscribedPacks()` and reconciled into `modPacks.ts` (`source: 'workshop'`).
  - Inside **Gene Packs & Workshop Studio** (`ModPacksModal.tsx`), desktop players can browse/search/sort Community Gene Packs, subscribe/unsubscribe with instant sync, open items or the Steam Workshop Legal Agreement in Steam Overlay, and publish or push updates to their local Gene Studio packs in one click.

---

## 5. SteamPipe Windows Depot Packaging

Keep SteamPipe build scripts (`app_build_*.vdf`, `depot_build_*.vdf`) and any `steamcmd` credentials **outside** this public repository (e.g., in a sibling local folder next to the repo).

### Build & Upload Workflow
1. Build the unpacked Windows x64 folder:
   ```powershell
   npm run pack:win
   ```
   Output: `release/win-unpacked/Noodle Morphs.exe`.
2. Upload via `steamcmd` using your local external `app_build_1529670.vdf` (pointing `ContentRoot` to `release/win-unpacked` and excluding `steam_appid.txt`, `*.pdb`, and `*.map`).
3. In **Steamworks Partner → SteamPipe → Builds**, promote the uploaded build to `default` or a private `beta` branch.

---

## 6. When Do You Actually Need to Upload a Build to a Steam Depot?

| Milestone / Feature | Needs Steamworks Partner Config Publish? | Needs Actual SteamPipe Depot Upload? |
|---|---|---|
| Local Electron rendering, FPS, Display Settings, atomic disk saves | No | **No** |
| Local Steam Overlay (`Shift+Tab`) & SDK connection (`1529670`) | Only needs your Steam account owning App `1529670` (granted automatically to partner dev accounts) + local `steam_appid.txt` | **No** |
| Live **Rich Presence** (`Morphing Pastel × Mojave`) & **Achievements** testing | **Yes** — upload `rich_presence.vdf` + create achievement API names + click **Publish** in Steamworks Partner | **No** — works immediately on your local `.exe` once Steamworks Partner config is published! |
| **Steam Workshop** local subscribe / create / upload testing (Phase 4) | **Yes** — enable Steam Workshop in Partner settings + publish | **No** — UGC API works directly from your local `.exe` with `1529670`! |
| **Steam Auto-Cloud** real sync testing, `SteamAPI_RestartAppIfNecessary`, & **Steam Deck / Proton** download testing | **Yes** | **Yes — THIS is the exact point to upload your first private `beta` / `default` depot build via SteamPipe!** |
