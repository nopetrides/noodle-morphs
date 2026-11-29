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

## 2. Steam Achievements (`12` Achievements)

Create these exact API names in **Steamworks Partner → Stats & Achievements → Achievements** and publish:

| API Name | Display Name | Description |
|---|---|---|
| `ACH_FIRST_CLUTCH` | First Hatch | Hatch your very first clutch of ball python eggs. |
| `ACH_RECESSIVE_PROVE` | Hidden Potential | Prove out a visual recessive morph from Het genetics. |
| `ACH_FIRST_SUPER` | Double Dosage | Hatch or own a homozygous 2× Super codominant morph. |
| `ACH_BEL_COMPLEX` | Blue-Eyed Beauty | Breed or discover a Blue-Eyed Leucistic complex morph. |
| `ACH_DESIGNER_TRIO` | Triple Stack | Own or discover a designer noodle expressing 3 or more visual genes. |
| `ACH_FIRST_SYNTHESIS` | Alchemical Spark | Synthesize your first elemental or mineral fusion morph. |
| `ACH_APEX_GEM` | Apex Crystalline | Synthesize a Tier 5 apex gem (Diamond, Sapphire, Bismuth, or Jade). |
| `ACH_REAL_COLLECTOR` | Botanical Archivist | Discover 15 distinct real-world ball python morphs in the Morphdex. |
| `ACH_ELEMENTAL_MASTER` | Periodic Breeder | Discover 20 distinct custom or elemental morphs in the Morphdex. |
| `ACH_FULL_VIVARIUM` | Cozy Crowd | Display 6 or more noodles exploring your vivarium at the same time. |
| `ACH_FIRST_SALE` | Boutique Breeder | Rehome your first noodle to earn vivarium funds. |
| `ACH_WORKSHOP_PACK` | Community Genetics | Install or create a custom Gene Pack. |

---

## 3. Steam Auto-Cloud Configuration

Configure **Steamworks Partner → Application → Steam Cloud → Auto-Cloud**:

- **Quota:** e.g. `10 MB` per user, `100` files (compact v2 saves are typically `2–20 KB` each).
- **Root:** `WinAppDataRoaming`
- **Subdirectory:** `Noodle Morphs/saves/{64BitSteamID}`
- **Pattern:** `*.json`
- **Recursive:** `false` *(keeps `backups/`, `settings.json`, and `window.json` strictly excluded from Cloud sync so device-specific window/display settings never conflict across PCs or Steam Deck!)*
- **OS Root Override (Linux / SteamOS native, if shipped later):**
  - Original Root: `WinAppDataRoaming`
  - OS: `Linux`
  - New Root: `LinuxXdgConfigHome`
  - Add/Replace Path: `Noodle Morphs/saves/{64BitSteamID}`

---

## 4. When Do You Actually Need to Upload a Build to a Steam Depot?

| Milestone / Feature | Needs Steamworks Partner Config Publish? | Needs Actual SteamPipe Depot Upload? |
|---|---|---|
| Local Electron rendering, FPS, Display Settings, atomic disk saves | No | **No** |
| Local Steam Overlay (`Shift+Tab`) & SDK connection (`1529670`) | Only needs your Steam account owning App `1529670` (granted automatically to partner dev accounts) + local `steam_appid.txt` | **No** |
| Live **Rich Presence** (`Morphing Pastel × Mojave`) & **Achievements** testing | **Yes** — upload `rich_presence.vdf` + create achievement API names + click **Publish** in Steamworks Partner | **No** — works immediately on your local `.exe` once Steamworks Partner config is published! |
| **Steam Workshop** local subscribe / create / upload testing (Phase 4) | **Yes** — enable Steam Workshop in Partner settings + publish | **No** — UGC API works directly from your local `.exe` with `1529670`! |
| **Steam Auto-Cloud** real sync testing, `SteamAPI_RestartAppIfNecessary`, & **Steam Deck / Proton** download testing | **Yes** | **Yes — THIS is the exact point to upload your first private `beta` / `default` depot build via SteamPipe!** |
