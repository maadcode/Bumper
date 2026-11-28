export type ArchetypeKey = 'light' | 'medium' | 'heavy';

export interface ArchetypeSpec {
  key: ArchetypeKey;
  name: string;
  subtitle: string;
  modelKey: 'car_light' | 'car_medium' | 'car_heavy';
  mass: number;
  radius: number;
  maxSpeed: number;
  accel: number;
  turnSpeed: number;
  lateralFriction: number;
  targetHeight: number;
  accentHex: number;
  accentCss: string;
  statBars: {
    speed: number;
    impact: number;
    handling: number;
  };
}

export const ARCHETYPES: Record<ArchetypeKey, ArchetypeSpec> = {
  light: {
    key: 'light',
    name: 'Ligero',
    subtitle: 'Ágil y veloz',
    modelKey: 'car_light',
    mass: 1.0,
    radius: 1.05,
    maxSpeed: 22.0,
    accel: 38.0,
    turnSpeed: 3.8,
    lateralFriction: 6.0,
    targetHeight: 1.05,
    accentHex: 0x00e5ff,
    accentCss: '#00e5ff',
    statBars: {
      speed: 95,
      impact: 38,
      handling: 95,
    },
  },
  medium: {
    key: 'medium',
    name: 'Intermedio',
    subtitle: 'Balance táctico',
    modelKey: 'car_medium',
    mass: 1.6,
    radius: 1.2,
    maxSpeed: 18.0,
    accel: 29.0,
    turnSpeed: 2.9,
    lateralFriction: 5.5,
    targetHeight: 1.15,
    accentHex: 0xffc400,
    accentCss: '#ffc400',
    statBars: {
      speed: 74,
      impact: 68,
      handling: 72,
    },
  },
  heavy: {
    key: 'heavy',
    name: 'Pesado',
    subtitle: 'Tanque demoledor',
    modelKey: 'car_heavy',
    mass: 2.5,
    radius: 1.4,
    maxSpeed: 14.5,
    accel: 22.0,
    turnSpeed: 2.2,
    lateralFriction: 5.0,
    targetHeight: 1.3,
    accentHex: 0xff3d71,
    accentCss: '#ff3d71',
    statBars: {
      speed: 52,
      impact: 98,
      handling: 48,
    },
  },
};

export const ARCHETYPE_LIST: ArchetypeSpec[] = [
  ARCHETYPES.light,
  ARCHETYPES.medium,
  ARCHETYPES.heavy,
];
