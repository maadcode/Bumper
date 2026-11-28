import { createStore } from 'zustand/vanilla';
import type { ArchetypeKey } from '../config/archetypes';
import { GAME_CONFIG } from '../config/gameConfig';

export type GamePhase = 'MENU' | 'PLAYING' | 'VICTORY' | 'GAME_OVER';
export type PowerUpType = 'GRENADE' | 'TURBO' | 'ANCHOR';
export type ActiveBuffType = 'TURBO' | 'ANCHOR';

export interface GameState {
  phase: GamePhase;
  selectedArchetype: ArchetypeKey;
  aliveCount: number;
  totalCount: number;
  shrinkTimer: number;
  shrinkStage: number;
  maxShrinkStage: number;
  currentHalfExtent: number;
  isShrinkWarning: boolean;
  equippedPowerUp: PowerUpType | null;
  activePowerUp: ActiveBuffType | null;
  activePowerUpTimer: number;
  activePowerUpDuration: number;
  collisionCount: number;
  playerEliminations: number;
  powerUpsUsed: number;
  survivalTime: number;
  playerSpeed: number;
  winnerName: string | null;
  eliminationReason: string | null;
  isMuted: boolean;

  setPhase: (phase: GamePhase) => void;
  setSelectedArchetype: (archetype: ArchetypeKey) => void;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => void;
  patchState: (partial: Partial<GameState>) => void;
  resetMatchState: (archetype: ArchetypeKey) => void;
}

export const gameStore = createStore<GameState>((set) => ({
  phase: 'MENU',
  selectedArchetype: 'medium',
  aliveCount: GAME_CONFIG.TOTAL_CARS,
  totalCount: GAME_CONFIG.TOTAL_CARS,
  shrinkTimer: GAME_CONFIG.SHRINK_INTERVAL,
  shrinkStage: 0,
  maxShrinkStage: GAME_CONFIG.MAX_SHRINK_STAGE,
  currentHalfExtent: GAME_CONFIG.INITIAL_HALF_EXTENT,
  isShrinkWarning: false,
  equippedPowerUp: null,
  activePowerUp: null,
  activePowerUpTimer: 0,
  activePowerUpDuration: 5.0,
  collisionCount: 0,
  playerEliminations: 0,
  powerUpsUsed: 0,
  survivalTime: 0,
  playerSpeed: 0,
  winnerName: null,
  eliminationReason: null,
  isMuted: false,

  setPhase: (phase) => set({ phase }),
  setSelectedArchetype: (selectedArchetype) => set({ selectedArchetype }),
  setMuted: (isMuted) => set({ isMuted }),
  toggleMuted: () => set((s) => ({ isMuted: !s.isMuted })),
  patchState: (partial) => set(partial),
  resetMatchState: (archetype) =>
    set({
      phase: 'PLAYING',
      selectedArchetype: archetype,
      aliveCount: GAME_CONFIG.TOTAL_CARS,
      totalCount: GAME_CONFIG.TOTAL_CARS,
      shrinkTimer: GAME_CONFIG.SHRINK_INTERVAL,
      shrinkStage: 0,
      maxShrinkStage: GAME_CONFIG.MAX_SHRINK_STAGE,
      currentHalfExtent: GAME_CONFIG.INITIAL_HALF_EXTENT,
      isShrinkWarning: false,
      equippedPowerUp: null,
      activePowerUp: null,
      activePowerUpTimer: 0,
      activePowerUpDuration: 5.0,
      collisionCount: 0,
      playerEliminations: 0,
      powerUpsUsed: 0,
      survivalTime: 0,
      playerSpeed: 0,
      winnerName: null,
      eliminationReason: null,
    }),
}));
