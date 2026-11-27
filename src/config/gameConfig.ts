import type { ArchetypeKey } from './archetypes';

export const GAME_CONFIG = {
  // Arena 12x12 modular tiles (42m x 42m)
  GRID_SIZE: 12,
  TILE_SIZE: 3.5,
  TILE_THICKNESS: 0.85,
  INITIAL_HALF_EXTENT: 21.0,
  SHRINK_INTERVAL: 12.0,
  SHRINK_WARNING_TIME: 3.0,
  MAX_SHRINK_STAGE: 5,

  // Physics
  MAX_DT: 0.05,
  GRAVITY: 28.0,
  ELIMINATED_Y: -8.0,
  COAST_DRAG: 1.05,
  REVERSE_SPEED_RATIO: 0.65,
  BRAKE_MULT: 1.45,
  HIT_STUN_DURATION: 0.28,
  HIT_STUN_FRICTION_MULT: 0.3,
  RESTITUTION_BASE: 1.45,
  RESTITUTION_TURBO: 1.75,
  MIN_BOUNCE_DELTA_V: 4.5,

  // Power-Ups
  POWERUP_INITIAL_DELAY: 2.0,
  POWERUP_SPAWN_INTERVAL: 5.5,
  POWERUP_MAX_ACTIVE: 3,
  POWERUP_SAFE_RATIO: 0.72,
  POWERUP_PICKUP_RADIUS: 1.65,

  // Grenade
  GRENADE_EXTRA_FORWARD_SPEED: 14.0,
  GRENADE_UP_SPEED: 8.0,
  GRENADE_GRAVITY: 20.0,
  GRENADE_FUSE_TIME: 1.0,
  GRENADE_OWNER_IMMUNITY_TIME: 0.25,
  GRENADE_BLAST_RADIUS: 6.5,
  GRENADE_MAX_IMPULSE: 24.0,

  // Turbo & Anchor
  TURBO_DURATION: 5.0,
  TURBO_SPEED_MULT: 1.65,
  TURBO_ACCEL_MULT: 2.0,
  ANCHOR_DURATION: 5.0,
  ANCHOR_MASS_MULT: 4.5,
  ANCHOR_KNOCKBACK_TAKEN: 0.15, // 85% resistance
  ANCHOR_TURN_MULT: 0.85,

  // Competitors
  TOTAL_CARS: 6,
  SPAWN_RADIUS: 13.0,
  LAST_ATTACKER_MEMORY: 4.0,

  // Bot AI
  BOT_EDGE_DANGER_MARGIN: 4.5,

  // Camera
  CAMERA_BASE_FOV: 58,
  CAMERA_MAX_FOV: 73,
  CAMERA_DISTANCE: 10.5,
  CAMERA_HEIGHT: 6.4,
  CAMERA_LOOK_AHEAD: 3.4,
} as const;

export const PLAYER_STYLE = {
  name: 'Tú',
  colorHex: 0x00e5ff,
  ringHex: 0x00ffff,
} as const;

export interface BotRosterEntry {
  name: string;
  archetype: ArchetypeKey;
  colorHex: number;
}

export const BOT_ROSTER: BotRosterEntry[] = [
  { name: 'Viper', archetype: 'light', colorHex: 0xff6b35 },
  { name: 'Titan', archetype: 'heavy', colorHex: 0xff2a85 },
  { name: 'Blaze', archetype: 'medium', colorHex: 0x39ff14 },
  { name: 'Nova', archetype: 'light', colorHex: 0xa855f7 },
  { name: 'Bruiser', archetype: 'heavy', colorHex: 0xffb703 },
];
