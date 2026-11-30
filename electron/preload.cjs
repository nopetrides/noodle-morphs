const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('noodleMorphsDesktop', {
  getCapabilities: () => ipcRenderer.invoke('desktop:get-capabilities'),
  getDiagnostics: () => ipcRenderer.invoke('desktop:get-diagnostics'),
  getWindowSettings: () => ipcRenderer.invoke('desktop:get-window-settings'),
  setWindowSettings: (next) => ipcRenderer.invoke('desktop:set-window-settings', next),
  storageLoadAll: () => ipcRenderer.invoke('desktop:storage-load-all'),
  storageWrite: (key, value) => ipcRenderer.invoke('desktop:storage-write', key, value),
  storageDelete: (key) => ipcRenderer.invoke('desktop:storage-delete', key),
  openSteamOverlay: () => ipcRenderer.invoke('desktop:open-steam-overlay'),
  steamUnlockAchievement: (achievementId) =>
    ipcRenderer.invoke('desktop:steam-unlock-achievement', achievementId),
  steamSetRichPresence: (payload) =>
    ipcRenderer.invoke('desktop:steam-set-rich-presence', payload),
  steamShowFloatingTextInput: (rect) =>
    ipcRenderer.invoke('desktop:steam-show-text-input', rect),
  workshopSyncSubscribed: () => ipcRenderer.invoke('desktop:workshop-sync-subscribed'),
  workshopBrowse: (opts) => ipcRenderer.invoke('desktop:workshop-browse', opts),
  workshopSubscribe: (workshopId) => ipcRenderer.invoke('desktop:workshop-subscribe', workshopId),
  workshopUnsubscribe: (workshopId) =>
    ipcRenderer.invoke('desktop:workshop-unsubscribe', workshopId),
  workshopPublishPack: (payload) => ipcRenderer.invoke('desktop:workshop-publish', payload),
  workshopOpenOverlay: (opts) => ipcRenderer.invoke('desktop:workshop-open-overlay', opts),
  setTargetFps: (fps) => ipcRenderer.send('desktop:set-target-fps', fps),
  setOverlayKeepAlive: (active) => ipcRenderer.send('desktop:set-overlay-keepalive', active),
  onAppSuspend: (listener) => {
    if (typeof listener !== 'function') return () => {};
    const wrapped = () => listener();
    ipcRenderer.on('desktop:app-suspend', wrapped);
    return () => ipcRenderer.removeListener('desktop:app-suspend', wrapped);
  },
  quitApp: () => ipcRenderer.invoke('desktop:quit'),
});
