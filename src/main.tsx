import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';

// The canvas bakes text (room signs, labels) into cached sprites, so wait for the display face
// first (briefly: if it can't load, the fallback face is used rather than blocking the game).
const fontsReady = Promise.race([
  Promise.all([document.fonts.load('32px "Lilita One"'), document.fonts.load('800 16px "Nunito"')]),
  new Promise((resolve) => setTimeout(resolve, 1500)),
]).catch(() => undefined);

void fontsReady.then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
