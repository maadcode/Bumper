/**
 * BUMPER - Configuración central del juego, vehículos, mapa y habilidades
 */
window.Bumper = window.Bumper || {};

window.Bumper.Config = {
  // Configuración general de partida
  MATCH_MAX_DURATION: 120, // 2 minutos máximo (120 segundos)
  TOTAL_VEHICLES: 6,       // 6 vehículos simultáneos en la arena
  MATCHMAKING_TIMEOUT: 10, // 10 segundos máximo antes de rellenar con bots

  // Configuración del Mapa (Cuadrícula 10x10)
  GRID_SIZE: 10,           // 10x10 bloques
  TILE_SIZE: 92,           // Tamaño en píxeles de mundo de cada bloque (920x920 total)
  SHRINK_INTERVAL: 20,     // Cada 20 segundos se inicia reducción del anillo exterior
  SHRINK_WARNING_TIME: 3,  // Parpadea en rojo durante 3 segundos antes de desplomarse
  MIN_GRID_SIZE: 2,        // Se reduce hasta dejar un cuadro de 2x2 al final (4 reducciones: 10->8->6->4->2)

  // Medidor de Chatarra (0% - 200%)
  MIN_SCRAP: 0,
  MAX_SCRAP: 200,

  // Atribución de eliminación (Kills)
  KILL_CREDIT_TIMEOUT: 6.0, // Segundos durante los cuales el último agresor recibe el Kill si el rival cae al vacío

  // Cajas de Habilidades
  CRATE_SPAWN_INTERVAL: 4.5, // Segundos entre spawns de cajas
  MAX_CRATES_ON_MAP: 4,      // Máximo de cajas simultáneas en la plataforma
  CRATE_RADIUS: 20,

  // Modelos de Autos (Seleccionables antes de jugar)
  VEHICLES: [
    {
      id: 'heavy',
      name: 'Camión Blindado',
      codename: 'TITAN-X',
      category: 'Pesado',
      tagline: 'Masa colosal y fuerza de empuje devastadora.',
      description: 'Masa alta, velocidad punta baja, aceleración lenta. Empuja con mucha fuerza y resiste embestidas, pero si patina cerca del borde le cuesta recuperarse.',
      // Barras de estadísticas para la UI (0 - 100)
      stats: {
        weight: 95,
        speed: 48,
        handling: 42
      },
      // Parámetros físicos reales
      physics: {
        mass: 1.65,             // Masa alta
        maxSpeed: 355,          // Velocidad punta baja
        reverseMaxSpeed: 190,
        acceleration: 320,      // Aceleración lenta
        brakePower: 420,
        turnSpeed: 2.25,        // Radio de giro amplio
        driftTurnMultiplier: 1.55,
        lateralGrip: 0.84,      // Le cuesta más recuperar tracción lateral si patina
        driftGrip: 0.965,       // Conserva mucho momento lineal al derrapar
        linearDrag: 0.986,
        pushBonus: 1.28,        // Empuja con mucha fuerza
        knockbackResist: 0.72,  // Resiste embestidas
        width: 44,
        length: 68
      },
      colors: {
        primary: '#f59e0b',     // Ámbar industrial blindado
        secondary: '#78350f',
        accent: '#fef3c7',
        glow: 'rgba(245, 158, 11, 0.5)'
      }
    },
    {
      id: 'balanced',
      name: 'Muscle Car',
      codename: 'VORTEX GT',
      category: 'Equilibrado',
      tagline: 'Potencia V8 versátil para embestir de frente.',
      description: 'Masa media, buena velocidad punta y aceleración estándar. El más versátil para embestir de frente y adaptarse a cualquier situación.',
      stats: {
        weight: 68,
        speed: 78,
        handling: 70
      },
      physics: {
        mass: 1.10,             // Masa media
        maxSpeed: 445,          // Buena velocidad punta
        reverseMaxSpeed: 230,
        acceleration: 490,      // Aceleración estándar
        brakePower: 560,
        turnSpeed: 3.15,        // Giro equilibrado
        driftTurnMultiplier: 1.65,
        lateralGrip: 0.89,
        driftGrip: 0.955,
        linearDrag: 0.984,
        pushBonus: 1.08,
        knockbackResist: 1.0,
        width: 38,
        length: 60
      },
      colors: {
        primary: '#ef4444',     // Rojo carmesí competitivo
        secondary: '#7f1d1d',
        accent: '#fee2e2',
        glow: 'rgba(239, 68, 68, 0.5)'
      }
    },
    {
      id: 'light',
      name: 'Buggy',
      codename: 'SPARK-R',
      category: 'Ligero',
      tagline: 'Aceleración instantánea y giro ultracerrado.',
      description: 'Masa baja (vuela fácil si lo chocan), pero aceleración instantánea y el mejor radio de giro. Diseñado para esquivar ataques y recolectar ítems rápido.',
      stats: {
        weight: 35,
        speed: 92,
        handling: 96
      },
      physics: {
        mass: 0.72,             // Masa baja
        maxSpeed: 485,          // Alta agilidad / velocidad
        reverseMaxSpeed: 265,
        acceleration: 740,      // Aceleración instantánea
        brakePower: 690,
        turnSpeed: 4.25,        // El mejor radio de giro
        driftTurnMultiplier: 1.72,
        lateralGrip: 0.93,      // Gran agarre normal para esquivar
        driftGrip: 0.945,
        linearDrag: 0.982,
        pushBonus: 0.88,
        knockbackResist: 1.38,  // Vuela fácil si lo chocan
        width: 34,
        length: 52
      },
      colors: {
        primary: '#06b6d4',     // Cian eléctrico
        secondary: '#164e63',
        accent: '#cffafe',
        glow: 'rgba(6, 182, 212, 0.5)'
      }
    }
  ],

  // Las 4 Habilidades (Cajas de Habilidades)
  ABILITIES: {
    turbo: {
      id: 'turbo',
      name: 'Turbopropulsor',
      type: 'Ofensivo / Movilidad',
      duration: 1.0,            // 1 segundo de duración
      forceMultiplier: 2.0,     // Duplica la fuerza de empuje en caso de choque
      speedBoost: 320,          // Impulso explosivo hacia adelante
      color: '#38bdf8',
      icon: '🚀',
      shortDesc: 'Impulso explosivo por 1s. Duplica (x2) la fuerza de empuje al chocar.'
    },
    shockwave: {
      id: 'shockwave',
      name: 'Onda de Choque',
      type: 'Defensivo / Área',
      duration: 0.45,           // Efecto instantáneo con animación de pulso 360°
      radius: 225,              // Radio del pulso 360°
      pushForce: 680,           // Fuerza base de empuje radial
      scrapDamage: 22,          // % de chatarra añadido a los rivales alcanzados
      color: '#facc15',
      icon: '💥',
      shortDesc: 'Pulso en 360° que empuja hacia atrás a todos los vehículos cercanos.'
    },
    anchor: {
      id: 'anchor',
      name: 'Ancla Pesada',
      type: 'Defensivo',
      duration: 1.5,            // Clava el auto al suelo por 1.5 segundos
      reflectMultiplier: 2.0,   // Cualquiera que te choque rebotará con el doble de su propia fuerza
      color: '#a855f7',
      icon: '⚓',
      shortDesc: 'Inmóvil e inamovible por 1.5s. Quien te choque rebota con el doble de su fuerza.'
    },
    oil: {
      id: 'oil',
      name: 'Mancha de Aceite',
      type: 'Trampa',
      duration: 0.2,
      slipDuration: 2.0,        // Pierde el control de dirección durante 2 segundos
      puddleLifetime: 14.0,     // Tiempo que permanece el charco en el mapa
      puddleRadius: 38,
      color: '#10b981',
      icon: '🛢️',
      shortDesc: 'Deja un charco detrás. El rival que lo pise pierde dirección por 2s.'
    }
  },

  // Nombres y paletas para los Bots / Rivales
  BOT_NAMES: [
    'KRAKEN_99',
    'VALKIRIA',
    'NITRO_REX',
    'CHAPA_LOCA',
    'OMEGA_DRIFT',
    'TORMENTA_V8',
    'TURBO_FURY',
    'BLITZ_ZERO',
    'FERRUM_X',
    'VORTEX_KID'
  ],

  PLAYER_PALETTES: [
    { primary: '#3b82f6', secondary: '#1e3a8a', accent: '#dbeafe', label: 'Azul' },
    { primary: '#ef4444', secondary: '#7f1d1d', accent: '#fee2e2', label: 'Rojo' },
    { primary: '#10b981', secondary: '#064e3b', accent: '#d1fae5', label: 'Verde' },
    { primary: '#f59e0b', secondary: '#78350f', accent: '#fef3c7', label: 'Ámbar' },
    { primary: '#a855f7', secondary: '#4c1d95', accent: '#f3e8ff', label: 'Violeta' },
    { primary: '#ec4899', secondary: '#831843', accent: '#fce7f3', label: 'Magenta' }
  ]
};
