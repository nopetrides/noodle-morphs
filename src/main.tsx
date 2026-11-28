import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { hydratePlatformBeforeRender } from './platform/bridge';

void hydratePlatformBeforeRender().finally(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});
