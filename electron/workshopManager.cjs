const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_PACK_JSON_BYTES = 2 * 1024 * 1024; // 2 MB strict cap for untrusted pack JSON
const MAX_PREVIEW_PNG_BYTES = 1024 * 1024; // 1 MB Steam UGC preview image limit
const WORKSHOP_ID_RE = /^\d{1,20}$/;

// Steam ISteamUGC EItemState bitmask flags
const ITEM_STATE_SUBSCRIBED = 1;
const ITEM_STATE_INSTALLED = 4;
const ITEM_STATE_NEEDS_UPDATE = 8;
const ITEM_STATE_DOWNLOADING = 16;
const ITEM_STATE_DOWNLOAD_PENDING = 32;

const QUERY_TYPE_MAP = {
  popular: 0, // UGCQueryType.RankedByVote
  recent: 1, // UGCQueryType.RankedByPublicationDate
  trend: 3, // UGCQueryType.RankedByTrend
  subscribed: 12, // UGCQueryType.RankedByTotalUniqueSubscriptions
};

const VISIBILITY_MAP = {
  public: 0, // Public
  friends: 1, // FriendsOnly
  private: 2, // Private
  unlisted: 3, // Unlisted
};

function sanitizeWorkshopId(raw) {
  if (typeof raw === 'bigint') {
    const s = raw.toString();
    return WORKSHOP_ID_RE.test(s) ? s : null;
  }
  if (typeof raw === 'string' && WORKSHOP_ID_RE.test(raw.trim())) {
    return raw.trim();
  }
  return null;
}

function findPackJsonInFolder(folder) {
  if (!folder || !fs.existsSync(folder)) return null;
  const resolvedRoot = path.resolve(folder);
  const canonical = path.join(resolvedRoot, 'pack.json');
  if (fs.existsSync(canonical)) {
    return canonical;
  }
  const entries = fs.readdirSync(resolvedRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) {
      const candidate = path.resolve(resolvedRoot, entry.name);
      if (candidate.startsWith(resolvedRoot + path.sep)) {
        return candidate;
      }
    }
  }
  return null;
}

function readPackJsonSafe(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    throw new Error('Workshop pack entry is not a regular file.');
  }
  if (stat.size > MAX_PACK_JSON_BYTES) {
    throw new Error(`Workshop pack exceeds 2 MB safety limit (${stat.size} bytes).`);
  }
  return fs.readFileSync(filePath, 'utf8');
}

function toSafeNumber(val) {
  if (typeof val === 'bigint') return Number(val);
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return 0;
}

function mapWorkshopItemToCatalog(item, subscribedSet) {
  if (!item || item.publishedFileId === undefined || item.publishedFileId === null) return null;
  const workshopId = item.publishedFileId.toString();
  return {
    workshopId,
    title: typeof item.title === 'string' ? item.title : `Workshop Pack #${workshopId}`,
    description: typeof item.description === 'string' ? item.description : '',
    authorSteamId64:
      item.owner && item.owner.steamId64 !== undefined ? item.owner.steamId64.toString() : null,
    timeCreated: toSafeNumber(item.timeCreated),
    timeUpdated: toSafeNumber(item.timeUpdated),
    tags: Array.isArray(item.tags) ? item.tags.filter((t) => typeof t === 'string') : [],
    upvotes: toSafeNumber(item.numUpvotes),
    downvotes: toSafeNumber(item.numDownvotes),
    subscriptions: toSafeNumber(item.statistics && item.statistics.numSubscriptions),
    previewUrl: typeof item.previewUrl === 'string' ? item.previewUrl : null,
    url:
      typeof item.url === 'string' && item.url.startsWith('https://steamcommunity.com/')
        ? item.url
        : `https://steamcommunity.com/sharedfiles/filedetails/?id=${workshopId}`,
    isSubscribed: subscribedSet.has(workshopId),
  };
}

function createWorkshopManager({ getSteamClient, getAppId, openExternalUrl }) {
  function getActiveAppId(client) {
    try {
      if (client && client.utils && typeof client.utils.getAppId === 'function') {
        const id = client.utils.getAppId();
        if (Number.isInteger(id) && id > 0) return id;
      }
    } catch {
      // Fall back to configured AppID
    }
    return getAppId();
  }

  function getSubscribedIdSet(client) {
    const out = new Set();
    if (!client || !client.workshop) return out;
    try {
      const ids = client.workshop.getSubscribedItems();
      for (const id of ids) {
        const clean = sanitizeWorkshopId(id);
        if (clean) out.add(clean);
      }
    } catch {
      // Ignore transient Steamworks errors
    }
    return out;
  }

  async function syncSubscribedPacks() {
    const client = getSteamClient();
    if (!client || !client.workshop) {
      return { ok: false, available: false, items: [], error: 'Steam Workshop is not connected.' };
    }

    try {
      const rawIds = client.workshop.getSubscribedItems();
      const entries = [];
      for (const rawId of rawIds) {
        const workshopId = sanitizeWorkshopId(rawId);
        if (!workshopId) continue;
        const bigId = BigInt(workshopId);
        let state = ITEM_STATE_SUBSCRIBED;
        try {
          state = Number(client.workshop.state(bigId)) || 0;
        } catch {
          state = 0;
        }

        const isInstalled = Boolean(state & ITEM_STATE_INSTALLED);
        const needsUpdate = Boolean(state & ITEM_STATE_NEEDS_UPDATE);
        const downloading = Boolean(
          (state & ITEM_STATE_DOWNLOADING) || (state & ITEM_STATE_DOWNLOAD_PENDING)
        );

        if ((!isInstalled || needsUpdate) && !downloading) {
          try {
            client.workshop.download(bigId, false);
          } catch {
            // Non-fatal; Steam client may already be queuing download
          }
        }

        let folder = null;
        let packJson = null;
        let error = null;

        if (isInstalled) {
          try {
            const info = client.workshop.installInfo(bigId);
            if (info && typeof info.folder === 'string' && info.folder.length > 0) {
              folder = info.folder;
              const jsonPath = findPackJsonInFolder(folder);
              if (jsonPath) {
                packJson = readPackJsonSafe(jsonPath);
              } else {
                error = 'No pack.json found in subscribed Workshop folder.';
              }
            }
          } catch (err) {
            error = err && err.message ? err.message : String(err);
          }
        }

        entries.push({
          workshopId,
          installed: isInstalled,
          needsUpdate,
          downloading,
          packJson,
          error,
        });
      }

      return { ok: true, available: true, items: entries };
    } catch (err) {
      return {
        ok: false,
        available: true,
        items: [],
        error: err && err.message ? err.message : String(err),
      };
    }
  }

  async function browseWorkshop(opts) {
    const client = getSteamClient();
    if (!client || !client.workshop) {
      return {
        ok: false,
        available: false,
        items: [],
        totalResults: 0,
        page: 1,
        error: 'Steam Workshop is not connected.',
      };
    }

    const req = opts && typeof opts === 'object' ? opts : {};
    const page = Math.max(1, Math.min(50, Math.round(Number(req.page) || 1)));
    const sortKey = typeof req.sort === 'string' ? req.sort : 'popular';
    const queryType =
      Object.prototype.hasOwnProperty.call(QUERY_TYPE_MAP, sortKey)
        ? QUERY_TYPE_MAP[sortKey]
        : QUERY_TYPE_MAP.popular;
    const searchText =
      typeof req.searchText === 'string' ? req.searchText.trim().slice(0, 80) : '';
    const appId = getActiveAppId(client);

    try {
      const subscribedSet = getSubscribedIdSet(client);
      const queryConfig = {
        cachedResponseMaxAge: 45,
        includeLongDescription: false,
        ...(searchText ? { searchText } : {}),
      };
      // UGCType.Items = 0
      const res = await client.workshop.getAllItems(page, queryType, 0, appId, appId, queryConfig);
      const items = Array.isArray(res && res.items)
        ? res.items
            .map((item) => mapWorkshopItemToCatalog(item, subscribedSet))
            .filter(Boolean)
        : [];
      return {
        ok: true,
        available: true,
        items,
        totalResults: toSafeNumber(res && res.totalResults),
        page,
      };
    } catch (err) {
      return {
        ok: false,
        available: true,
        items: [],
        totalResults: 0,
        page,
        error: err && err.message ? err.message : String(err),
      };
    }
  }

  async function subscribeItem(rawWorkshopId) {
    const client = getSteamClient();
    if (!client || !client.workshop) {
      return { ok: false, error: 'Steam Workshop is not connected.' };
    }
    const workshopId = sanitizeWorkshopId(rawWorkshopId);
    if (!workshopId) {
      return { ok: false, error: 'Invalid Steam Workshop item ID.' };
    }
    try {
      const bigId = BigInt(workshopId);
      await client.workshop.subscribe(bigId);
      try {
        client.workshop.download(bigId, true);
      } catch {
        // Download may already be scheduled by Steam
      }
      return { ok: true, workshopId };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  async function unsubscribeItem(rawWorkshopId) {
    const client = getSteamClient();
    if (!client || !client.workshop) {
      return { ok: false, error: 'Steam Workshop is not connected.' };
    }
    const workshopId = sanitizeWorkshopId(rawWorkshopId);
    if (!workshopId) {
      return { ok: false, error: 'Invalid Steam Workshop item ID.' };
    }
    try {
      await client.workshop.unsubscribe(BigInt(workshopId));
      return { ok: true, workshopId };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  }

  async function publishPack(payload) {
    const client = getSteamClient();
    if (!client || !client.workshop) {
      return { ok: false, error: 'Steam Workshop is not connected.' };
    }
    if (!payload || typeof payload !== 'object') {
      return { ok: false, error: 'Invalid Workshop publish payload.' };
    }

    const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 128) : '';
    const description =
      typeof payload.description === 'string' ? payload.description.trim().slice(0, 4000) : '';
    const changeNote =
      typeof payload.changeNote === 'string' ? payload.changeNote.trim().slice(0, 500) : '';
    const packJson = typeof payload.packJson === 'string' ? payload.packJson : '';
    if (title.length < 2) {
      return { ok: false, error: 'Workshop title must be at least 2 characters.' };
    }
    if (!packJson || Buffer.byteLength(packJson, 'utf8') > MAX_PACK_JSON_BYTES) {
      return { ok: false, error: 'Pack JSON is empty or exceeds the 2 MB upload limit.' };
    }

    // Sanity-parse JSON before staging to disk
    let parsedPack;
    try {
      parsedPack = JSON.parse(packJson);
    } catch {
      return { ok: false, error: 'Pack JSON could not be parsed.' };
    }
    if (!parsedPack || typeof parsedPack !== 'object' || !Array.isArray(parsedPack.loci)) {
      return { ok: false, error: 'Pack JSON must contain a valid loci array.' };
    }

    const visKey = typeof payload.visibility === 'string' ? payload.visibility : 'public';
    const visibility = Object.prototype.hasOwnProperty.call(VISIBILITY_MAP, visKey)
      ? VISIBILITY_MAP[visKey]
      : VISIBILITY_MAP.public;

    const tags = Array.isArray(payload.tags)
      ? payload.tags
          .filter((t) => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 32))
          .slice(0, 8)
      : ['Gene Pack'];
    if (tags.length === 0) tags.push('Gene Pack');

    const existingId = sanitizeWorkshopId(payload.existingWorkshopId);
    const appId = getActiveAppId(client);
    const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noodle-morphs-ugc-'));
    const contentDir = path.join(stagingDir, 'content');
    fs.mkdirSync(contentDir, { recursive: true });

    try {
      // Write clean pack.json into UGC content folder
      fs.writeFileSync(path.join(contentDir, 'pack.json'), packJson, 'utf8');

      // Optional 512x512 preview PNG (must be <= 1 MB per Steam Workshop rules)
      let previewPath;
      if (typeof payload.previewPngDataUrl === 'string' && payload.previewPngDataUrl.startsWith('data:image/png;base64,')) {
        const b64 = payload.previewPngDataUrl.slice('data:image/png;base64,'.length);
        const pngBuf = Buffer.from(b64, 'base64');
        if (pngBuf.length > 0 && pngBuf.length <= MAX_PREVIEW_PNG_BYTES) {
          previewPath = path.join(stagingDir, 'preview.png');
          fs.writeFileSync(previewPath, pngBuf);
        }
      }

      let itemId;
      let needsAgreement = false;
      if (existingId) {
        itemId = BigInt(existingId);
      } else {
        const created = await client.workshop.createItem(appId);
        itemId = created.itemId;
        needsAgreement = Boolean(created.needsToAcceptAgreement);
      }

      const updateDetails = {
        title,
        description,
        changeNote: changeNote || (existingId ? 'Updated gene pack' : 'Initial publish'),
        contentPath: contentDir,
        ...(previewPath ? { previewPath } : {}),
        tags,
        visibility,
      };

      const updated = await client.workshop.updateItem(itemId, updateDetails, appId);
      const finalId = (updated && updated.itemId ? updated.itemId : itemId).toString();
      const needsToAcceptAgreement =
        needsAgreement || Boolean(updated && updated.needsToAcceptAgreement);

      return {
        ok: true,
        workshopId: finalId,
        needsToAcceptAgreement,
        itemUrl: `https://steamcommunity.com/sharedfiles/filedetails/?id=${finalId}`,
        agreementUrl: 'https://steamcommunity.com/sharedfiles/workshoplegalagreement',
      };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : String(err),
      };
    } finally {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        // Ignore temp cleanup failure
      }
    }
  }

  function openWorkshopOverlay(opts) {
    const client = getSteamClient();
    const req = opts && typeof opts === 'object' ? opts : {};
    const appId = getActiveAppId(client);
    const cleanId = sanitizeWorkshopId(req.workshopId);

    let url = `https://steamcommunity.com/app/${appId}/workshop/`;
    if (req.legalAgreement) {
      url = 'https://steamcommunity.com/sharedfiles/workshoplegalagreement';
    } else if (cleanId) {
      url = `https://steamcommunity.com/sharedfiles/filedetails/?id=${cleanId}`;
    }

    try {
      if (client && client.overlay && typeof client.overlay.activateToWebPage === 'function') {
        client.overlay.activateToWebPage(url);
        return { ok: true, url };
      }
    } catch {
      // Fall back to external browser if overlay is unavailable
    }
    if (typeof openExternalUrl === 'function') {
      openExternalUrl(url);
      return { ok: true, url };
    }
    return { ok: false, url, error: 'Steam Overlay is not available.' };
  }

  return {
    syncSubscribedPacks,
    browseWorkshop,
    subscribeItem,
    unsubscribeItem,
    publishPack,
    openWorkshopOverlay,
  };
}

module.exports = {
  createWorkshopManager,
  sanitizeWorkshopId,
  MAX_PACK_JSON_BYTES,
  MAX_PREVIEW_PNG_BYTES,
};
