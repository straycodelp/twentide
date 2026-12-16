import { DmApp } from './dm/DmApp.tsx';
import { PlayerApp } from './player/PlayerApp.tsx';

export function App() {
  return window.twentide ? <DmApp bridge={window.twentide} /> : <PlayerApp />;
}
