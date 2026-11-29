const fs = require('fs');
const path = require('path');

/**
 * Strict allowlist mapping logical app storage keys to deterministic paths under Electron `userData`.
 * - Save slots live under `saves/<userScope>/*.json` (where `userScope` is `{64BitSteamID}` when Steam
 *   is active, or `local` offline) so Steam Auto-Cloud syncs per-account cleanly on shared PCs.
 * - `backups/<userScope>/*.bak.json`, `settings.json`, and `window.json` stay outside `saves/` so
 *   device-specific display settings and rotating backups never pollute Steam Cloud.
 */
const SAVE_SLOT_KEY_MAP = {
  morpharium_save_slot_1: { file: 'slot_1.json', backupFile: 'slot_1.bak.json' },
  morpharium_save_slot_2: { file: 'slot_2.json', backupFile: 'slot_2.bak.json' },
  morpharium_save_slot_3: { file: 'slot_3.json', backupFile: 'slot_3.bak.json' },
  morpharium_active_slot: { file: 'active_slot.json', backupFile: null },
};

const GLOBAL_KEY_MAP = {
  morpharium_render_settings_v1: path.join('settings.json'),
  morpharium_mod_packs_v1: path.join('mods', 'local_packs.json'),
};

const WINDOW_SETTINGS_FILE = 'window.json';
const STEAM_ID64_RE = /^\d{15,22}$/;

function sanitizeUserScope(steamId64) {
  if (typeof steamId64 === 'string' && STEAM_ID64_RE.test(steamId64.trim())) {
    return steamId64.trim();
  }
  return 'local';
}

function ensureParentDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function writeFileAtomic(targetPath, content, backupPath) {
  ensureParentDir(targetPath);
  if (backupPath && fs.existsSync(targetPath)) {
    try {
      ensureParentDir(backupPath);
      fs.copyFileSync(targetPath, backupPath);
    } catch {
      // Non-fatal: proceed with atomic save even if backup copy fails
    }
  }
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

/**
 * One-time non-destructive migration from Phase 2's flat `saves/slot_*.json` (or `saves/local/`)
 * into `saves/<steamId64>/` if the user-scoped directory has no save slots yet.
 */
function migrateFlatSavesIfNeeded(baseDir, userScope) {
  const scopedSavesDir = path.join(baseDir, 'saves', userScope);
  const hasScopedSlot = Object.values(SAVE_SLOT_KEY_MAP).some((entry) =>
    fs.existsSync(path.join(scopedSavesDir, entry.file))
  );
  if (hasScopedSlot) return;

  const candidateDirs = [path.join(baseDir, 'saves')];
  if (userScope !== 'local') {
    candidateDirs.push(path.join(baseDir, 'saves', 'local'));
  }

  for (const srcDir of candidateDirs) {
    const hasLegacySlot = Object.values(SAVE_SLOT_KEY_MAP).some((entry) =>
      fs.existsSync(path.join(srcDir, entry.file))
    );
    if (!hasLegacySlot) continue;

    fs.mkdirSync(scopedSavesDir, { recursive: true });
    for (const entry of Object.values(SAVE_SLOT_KEY_MAP)) {
      const srcPath = path.join(srcDir, entry.file);
      const dstPath = path.join(scopedSavesDir, entry.file);
      if (fs.existsSync(srcPath) && !fs.existsSync(dstPath)) {
        try {
          fs.copyFileSync(srcPath, dstPath);
        } catch {
          // Ignore individual copy errors
        }
      }
    }
    break;
  }
}

function createDesktopStorageStore(baseDir, steamId64 = null) {
  const userScope = sanitizeUserScope(steamId64);
  migrateFlatSavesIfNeeded(baseDir, userScope);

  const resolveAllowed = (key) => {
    if (typeof key !== 'string') return null;
    if (Object.prototype.hasOwnProperty.call(SAVE_SLOT_KEY_MAP, key)) {
      const entry = SAVE_SLOT_KEY_MAP[key];
      return {
        targetPath: path.join(baseDir, 'saves', userScope, entry.file),
        backupPath: entry.backupFile
          ? path.join(baseDir, 'backups', userScope, entry.backupFile)
          : null,
      };
    }
    if (Object.prototype.hasOwnProperty.call(GLOBAL_KEY_MAP, key)) {
      return {
        targetPath: path.join(baseDir, GLOBAL_KEY_MAP[key]),
        backupPath: null,
      };
    }
    return null;
  };

  const allAllowedKeys = [...Object.keys(SAVE_SLOT_KEY_MAP), ...Object.keys(GLOBAL_KEY_MAP)];

  return {
    baseDir,
    userScope,
    savesDir: path.join(baseDir, 'saves', userScope),

    loadAllKeys() {
      const out = {};
      for (const key of allAllowedKeys) {
        const resolved = resolveAllowed(key);
        if (!resolved || !fs.existsSync(resolved.targetPath)) continue;
        try {
          out[key] = fs.readFileSync(resolved.targetPath, 'utf8');
        } catch {
          // Skip unreadable files cleanly
        }
      }
      return out;
    },

    writeKey(key, value) {
      const resolved = resolveAllowed(key);
      if (!resolved || typeof value !== 'string') return false;
      // Guard against runaway payloads (> 16 MiB)
      if (Buffer.byteLength(value, 'utf8') > 16 * 1024 * 1024) return false;
      writeFileAtomic(resolved.targetPath, value, resolved.backupPath);
      return true;
    },

    deleteKey(key) {
      const resolved = resolveAllowed(key);
      if (!resolved) return false;
      try {
        if (fs.existsSync(resolved.targetPath)) {
          fs.unlinkSync(resolved.targetPath);
        }
        return true;
      } catch {
        return false;
      }
    },

    loadWindowSettings() {
      const filePath = path.join(baseDir, WINDOW_SETTINGS_FILE);
      if (!fs.existsSync(filePath)) return null;
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (!parsed || typeof parsed !== 'object') return null;
        const mode = parsed.mode === 'borderless' ? 'borderless' : 'windowed';
        const width =
          typeof parsed.width === 'number' && Number.isFinite(parsed.width)
            ? Math.round(parsed.width)
            : 1280;
        const height =
          typeof parsed.height === 'number' && Number.isFinite(parsed.height)
            ? Math.round(parsed.height)
            : 800;
        return { mode, width, height };
      } catch {
        return null;
      }
    },

    saveWindowSettings(settings) {
      if (!settings || typeof settings !== 'object') return false;
      const normalized = {
        mode: settings.mode === 'borderless' ? 'borderless' : 'windowed',
        width: Math.max(960, Math.min(7680, Math.round(Number(settings.width) || 1280))),
        height: Math.max(600, Math.min(4320, Math.round(Number(settings.height) || 800))),
      };
      const filePath = path.join(baseDir, WINDOW_SETTINGS_FILE);
      writeFileAtomic(filePath, JSON.stringify(normalized, null, 2), null);
      return true;
    },
  };
}

module.exports = {
  SAVE_SLOT_KEY_MAP,
  GLOBAL_KEY_MAP,
  createDesktopStorageStore,
};
