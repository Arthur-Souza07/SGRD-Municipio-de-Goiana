import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/500.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';
import { registerSW } from 'virtual:pwa-register';

if ('serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    const escopoAplicacao = new URL(import.meta.env.BASE_URL, location.origin).href;
    void navigator.serviceWorker
      .getRegistrations()
      .then((registros) =>
        Promise.all(
          registros
            .filter((registro) => registro.scope === escopoAplicacao)
            .map((registro) => registro.unregister()),
        ),
      )
      .catch((erro: unknown) => {
        console.warn('[PWA] Não foi possível remover o service worker de desenvolvimento.', erro);
      });
  } else {
    registerSW({
      onNeedRefresh() {
        if (confirm('Nova versão disponível. Atualizar agora?')) {
          window.location.reload();
        }
      },
      onOfflineReady() {
        console.log('[PWA] Aplicação pronta para uso offline');
      },
    });
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
