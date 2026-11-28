/**
 * Central Steamworks application configuration for Noodle Morphs desktop builds.
 *
 * NOTE: A Steam AppID is a public store/SDK identifier (safe to commit).
 * NEVER store Steamworks Web API keys, publisher tokens, or SteamPipe credentials here.
 */
const PRODUCTION_STEAM_APP_ID = 1529670;

/**
 * Keep `false` during pre-depot local `.exe` testing so unpacked builds run directly
 * without bouncing back to the Steam client. Flip to `true` once the Steam depot is live
 * and ready for final SteamPipe release packaging.
 */
const ENFORCE_STEAM_RESTART_IN_RELEASE = false;

module.exports = {
  PRODUCTION_STEAM_APP_ID,
  ENFORCE_STEAM_RESTART_IN_RELEASE,
};
