import type { ArchetypeKey } from '../config/archetypes';
import { gameStore, type GameState, type PowerUpType } from '../state/gameStore';
import type { GameEngine } from './GameEngine';

export interface DebugPlayerTelemetry {
  id: number;
  name: string;
  archetype: ArchetypeKey;
  status: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  speed: number;
  equippedPowerUp: PowerUpType | null;
  activePowerUp: 'TURBO' | 'ANCHOR' | null;
  activePowerUpTimer: number;
}

export interface DebugBotTelemetry extends DebugPlayerTelemetry {
  aiState: string;
}

export interface DebugArenaTelemetry {
  currentHalfExtent: number;
  shrinkStage: number;
  maxShrinkStage: number;
  shrinkTimer: number;
  isWarning: boolean;
  activeTilesCount: number;
  fallingTilesCount: number;
}

export interface DebugGameBridge {
  getState: () => GameState;
  getFps: () => number;
  getPlayer: () => DebugPlayerTelemetry | null;
  getArena: () => DebugArenaTelemetry;
  getBots: () => DebugBotTelemetry[];
  getAliveCount: () => number;
  getPowerUps: () => {
    pickups: Array<{ id: number; type: PowerUpType; x: number; z: number }>;
    projectiles: Array<{ ownerId: number; x: number; y: number; z: number; fuse: number }>;
  };
  getCollisionCount: () => number;
  selectArchetype: (type: ArchetypeKey) => void;
  startGame: (type?: ArchetypeKey) => void;
  restartGame: (type?: ArchetypeKey) => void;
  teleportPlayer: (x: number, y: number, z: number) => void;
  triggerEvent: (type: string, payload?: unknown) => void;
}

declare global {
  interface Window {
    __DEBUG_GAME__?: DebugGameBridge;
  }
}

export function attachDebugBridge(engine: GameEngine): void {
  window.__DEBUG_GAME__ = {
    getState: () => gameStore.getState(),
    getFps: () => engine.getFps(),
    getPlayer: () => engine.getDebugPlayer(),
    getArena: () => engine.getDebugArena(),
    getBots: () => engine.getDebugBots(),
    getAliveCount: () => engine.getAliveCount(),
    getPowerUps: () => engine.getDebugPowerUps(),
    getCollisionCount: () => gameStore.getState().collisionCount,
    selectArchetype: (type) => engine.selectArchetype(type),
    startGame: (type) => engine.startGame(type),
    restartGame: (type) => engine.startGame(type),
    teleportPlayer: (x, y, z) => engine.teleportPlayer(x, y, z),
    triggerEvent: (type, payload) => engine.handleDebugEvent(type, payload),
  };
}
