import './style.css';
import { GameEngine } from './core/GameEngine';
import { attachDebugBridge } from './core/DebugBridge';
import { HudController } from './ui/HudController';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const hudRoot = document.getElementById('hud-root') as HTMLElement | null;

if (!canvas || !hudRoot) {
  throw new Error('Missing #game-canvas or #hud-root in index.html');
}

const engine = new GameEngine(canvas);
const hud = new HudController(hudRoot, engine);
attachDebugBridge(engine);
engine.start();

window.addEventListener('beforeunload', () => {
  hud.dispose();
  engine.dispose();
});
