const fs = require('fs');
const path = require('path');

/**
 * Strict allowlist mapping logical app storage keys to deterministic paths under Electron `userData`.
 * - `saves/*.json` is structured cleanly for Steam Auto-Cloud sync (Phase 3).
 * - `backups/*.bak.json`, `settings.json`, and `window.json` stay outside `saves/` so device-local
 *   display settings and backups never pollute Steam Cloud.
 */
const ALLOWED_STORAGE_FILES = {
  morpharium_save_slot_1: { relPath: path.join('saves', 'slot_1.json'), backupRelPath: path.join('backups', 'slot_1.bak.json') },
  morpharium_save_slot_2: { relPath: path.join('saves', 'slot_2.json'), backupRelPath: path.join('backups', 'slot_2.bak.json') },
  morpharium_save_slot_3: { relPath: path.join('saves', 'slot_3.json'), backupRelPath: path.join('backups', 'slot_3.bak.json') },
  morpharium_active_slot: { relPath: path.join('saves', 'active_slot.json'), backupRelPath: null },
  morpharium_render_settings_v1: { relPath: 'settings.json', backupRelPath: null },
  morpharium_mod_packs_v1: { relPath: path.join('mods', 'local_packs.json'), backupRelPath: null },
};

const WINDOW_SETTINGS_FILE = 'window.json';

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

function createDesktopStorageStore(baseDir) {
  const resolveAllowed = (key) => {
    if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(ALLOWED_STORAGE_FILES, key)) {
      return null;
    }
    const entry = ALLOWED_STORAGE_FILES[key];
    return {
      targetPath: path.join(baseDir, entry.relPath),
      backupPath: entry.backupRelPath ? path.join(baseDir, entry.backupRelPath) : null,
    };
  };

  return {
    baseDir,

    loadAllKeys() {
      const out = {};
      for (const key of Object.keys(ALLOWED_STORAGE_FILES)) {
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
        const width = typeof parsed.width === 'number' && Number.isFinite(parsed.width) ? Math.round(parsed.width) : 1280;
        const height = typeof parsed.height === 'number' && Number.isFinite(parsed.height) ? Math.round(parsed.height) : 800;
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
  ALLOWED_STORAGE_FILES,
  createDesktopStorageStore,
};
