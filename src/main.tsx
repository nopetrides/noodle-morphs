import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { reconcileWorkshopModPacks } from './game/modPacks';
import {
  getPlatformCapabilities,
  hydratePlatformBeforeRender,
  syncSteamWorkshopSubscribed,
} from './platform/bridge';

async function bootApp(): Promise<void> {
  await hydratePlatformBeforeRender();
  if (getPlatformCapabilities().workshop) {
    try {
      const res = await syncSteamWorkshopSubscribed();
      if (res.ok && res.available) {
        reconcileWorkshopModPacks(res.items, true);
      }
    } catch {
      // Non-fatal: subscribed Workshop packs can always be synced later from Gene Packs modal
    }
  }
}

void bootApp().finally(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});
