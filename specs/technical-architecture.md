# Technical Architecture: Bumper Cars Arena

## 1. Visión General y Stack Tecnológico
- **Track:** `3D-Web` (Pure **Vite + TypeScript + Three.js**, sin Rapier ni Cannon, sin React/R3F overhead).
- **Gestión de Estado y HUD:** Estado tipado centralizado con **Zustand (`zustand/vanilla`)** o Store observable desacoplado + capa **DOM/HTML/CSS HUD** (`src/ui/HudController.ts`) para respuesta instantánea a 60 FPS sin re-renders pesados.
- **Modo de Red:** `single-player` (1 jugador humano + 5 bots con IA FSM local).
- **Físicas:** Motor arcade vectorial 100% custom en el plano `XZ` con gravedad en `-Y` al salir de los límites activos de la plataforma.

---

## 2. Estructura de Directorios (Arquitectura Modular Limpia)
```text
BumperPrueba/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── asset-manifest.json
├── public/
│   └── models/                    # Modelos .glb normalizados por Blender 3.2 headless
│       ├── car_light.glb
│       ├── car_medium.glb
│       ├── car_heavy.glb
│       ├── powerup_grenade.glb
│       ├── powerup_turbo.glb
│       ├── powerup_anchor.glb
│       └── proj_grenade.glb
└── src/
    ├── main.ts                    # Entry point: inicializa GameEngine, UI y DebugBridge
    ├── style.css                  # Estilos arcade neón minimalistas para HUD y pantallas
    ├── config/
    │   ├── archetypes.ts          # Parámetros de Ligero, Intermedio, Pesado (masa, vel, radio)
    │   └── gameConfig.ts          # Constantes de arena, tiempos (12s/3s/5s), físicas y bots
    ├── state/
    │   └── gameStore.ts           # Estado global: MENU | PLAYING | VICTORY | GAME_OVER, HUD data
    ├── audio/
    │   └── sfx.ts                 # Síntesis Web Audio API (sin archivos externos)
    ├── assets/
    │   ├── AssetLoader.ts         # Carga GLB vía GLTFLoader con fallback procedural seguro
    │   └── ProceduralMeshes.ts    # Geometrías primitivas estilizadas (Greybox & Fallback)
    ├── physics/
    │   └── PhysicsEngine.ts       # Físicas vectoriales XZ, drift, knockback elástico y caída -Y
    ├── entities/
    │   ├── CarEntity.ts           # Representación 3D + estado físico/habilidades de un auto
    │   ├── ArenaManager.ts        # Cuadrícula modular 12x12 (42m x 42m), parpadeo 3s y caída
    │   ├── PowerUpManager.ts      # Spawns seguros, recolección, granadas, onda expansiva y ancla
    │   └── ParticlePool.ts        # Object Pooling (InstancedMesh) para chispas y fuego Turbo
    ├── ai/
    │   └── BotController.ts       # Máquina de Estados Finitos (SURVIVE -> COLLECT -> ATTACK)
    ├── core/
    │   ├── InputManager.ts        # Teclado (WASD / Flechas / Espacio) sin GC
    │   ├── CameraRig.ts           # 3ra persona dinámica, lerp, FOV por velocidad y camera shake
    │   ├── GameEngine.ts          # Bucle fijo/clamp dt, orquestación de subsistemas y render
    │   └── DebugBridge.ts         # API window.__DEBUG_GAME__ para QA automatizado
    └── ui/
        └── HudController.ts       # Pantalla inicio (3 arquetipos), HUD partida, Victoria/Derrota
```

---

## 3. Contratos de Escala, Ejes y Arquetipos

### Sistema de Coordenadas (Contrato `asset-manifest.json`)
- **Escala:** `1 unidad = 1 metro`.
- **Frente del Vehículo:** `-Z` (`yaw = 0` apunta hacia `(0, 0, -1)`).
- **Arriba:** `+Y`.
- **Vectores Direccionales (Cero asignaciones por frame):**
  - `forwardX = -Math.sin(yaw)`, `forwardZ = -Math.cos(yaw)`
  - `rightX = Math.cos(yaw)`, `rightZ = -Math.sin(yaw)`

### Especificación de Arquetipos
| Arquetipo | Key | Masa (`kg` norm.) | Radio (`m`) | Vel. Máx (`m/s`) | Acel. (`m/s²`) | Giro (`rad/s`) | Fricción Lat. |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Ligero (Ágil)** | `light` | `1.0` | `1.05` | `22.0` | `38.0` | `3.8` | `6.0` |
| **Intermedio** | `medium` | `1.6` | `1.20` | `18.0` | `29.0` | `2.9` | `5.5` |
| **Pesado (Tanque)** | `heavy` | `2.5` | `1.40` | `14.5` | `22.0` | `2.2` | `5.0` |

---

## 4. Diseño del Motor Físico Arcade Vectorial (`PhysicsEngine.ts`)

1. **Integración con `dt` acotado (`Math.min(dt, 0.05)`):**
   - Evita saltos al perder foco de pestaña.
2. **Movimiento y Drift en Plano XZ:**
   - Descomposición de velocidad `(vx, vz)` en componentes `forwardSpeed` y `lateralSpeed`.
   - Empuje del motor: `forwardSpeed += throttle * accel * turboAccelMult * dt`.
   - Límite de velocidad *solo para empuje propio* (no trunca impulsos de knockback superiores a `maxSpeed`, permitiendo lanzamientos espectaculares).
   - Fricción lateral (`lateralSpeed *= Math.exp(-effectiveLateralFriction * dt)`). Durante `knockbackTimer > 0`, `effectiveLateralFriction` se reduce al 30% durante `0.28s` para conservar la inercia del golpe lateral.
3. **Colisión Elástica entre Autos (Círculo-Círculo XZ):**
   - Para cada par `(A, B)` ambos en estado `'ACTIVE'`:
     - Si `dist < rA + rB`, separar por penetración inversamente proporcional a `effectiveMass`.
     - Masa efectiva: `car.mass * (car.activePowerUp === 'ANCHOR' ? 4.5 : 1.0)`.
     - Velocidad relativa normal `vn = (vBx - vAx)*nx + (vBz - vAz)*nz`.
     - Si `vn < 0`:
       - Coeficiente de restitución elástica exagerado `e = 1.45` (sube a `1.75` si alguno tiene `TURBO` activo).
       - Impulso escalar `j = -(1 + e) * vn / (1/mA + 1/mB)` con piso arcade mínimo `minImpulse = 4.5 * (1/mA + 1/mB)^-1` (acotado) para que todo roce genere rebote dinámico.
       - Si un auto tiene `ANCHOR` activo, su delta de velocidad recibido se atenúa al `15%` y el atacante recibe el rebote completo.
       - Se disparan chispas en el punto medio, sonido `collision` (pitch proporcional a `|vn|`) y `cameraRig.addShake(...)` si participa el jugador.
4. **Detección de Borde y Caída al Vacío (`-Y`):**
   - Si un auto `'ACTIVE'` cumple `Math.abs(x) > arena.currentHalfExtent || Math.abs(z) > arena.currentHalfExtent`:
     - Pasa a estado `'FALLING'`, pierde control de tracción, aplica gravedad `vy -= 28.0 * dt` y rotación de caída (`pitch`/`roll`), suena `fall`.
     - Al alcanzar `y <= -8.0`, pasa a `'ELIMINATED'`.

---

## 5. Arena Modular y Encogimiento (`ArenaManager.ts`)
- **Dimensiones:** Cuadrícula de `12 x 12` losetas cuadradas de `3.5m x 3.5m` (`42m x 42m` totales, `initialHalfExtent = 21.0m`).
- **Ciclo de Encogimiento (cada `12.0s`, máx. 5 etapas hasta `3.5m`):**
  - Etapas: `21.0m -> 17.5m -> 14.0m -> 10.5m -> 7.0m -> 3.5m` (`7m x 7m` mínimo final).
  - **Ventana de Alerta (`shrinkTimer <= 3.0s`):** El anillo perimetral a punto de desprenderse parpadea intensamente en rojo emisivo y emite un beep cada segundo (`arena_warning`).
  - **Desprendimiento (`shrinkTimer <= 0`):** El anillo pasa a estado `'FALLING'` (losetas caen con gravedad y giro hacia el vacío), `currentHalfExtent` se actualiza al nuevo anillo interior, los bordes luminosos se ajustan al nuevo perímetro y suena `arena_shrink`.

---

## 6. Power-Ups y Habilidades (`PowerUpManager.ts`)
- Spawn cada `5.5s` (máximo `3` simultáneos en arena) dentro de `[-0.72 * currentHalfExtent, +0.72 * currentHalfExtent]`.
- Un auto con `equippedPowerUp === null` recolecta al entrar en radio `1.65m`.
- Uso con `Space` (1 uso por pickup):
  1. **`GRENADE`:** Lanza proyectil `proj_grenade` hacia `-Z` con arco parabólico (`vForward = carSpeed + 14`, `vy = 8`, `g = -20`). Detona tras `1.0s` o al impactar piso/otro auto (excluyendo al lanzador los primeros `0.25s` y de la onda propia). Genera esfera expansiva hasta radio `6.5m`, impulso radial de hasta `24 m/s / mass` y partículas.
  2. **`TURBO` (`5.0s`):** `1.65x` maxSpeed, `2.0x` aceleración, `1.25x` restitución de impacto, estela continua de fuego/chispas desde `ParticlePool`.
  3. **`ANCHOR` (`5.0s`):** `4.5x` masa efectiva, `85%` resistencia al knockback, `0.85x` velocidad de giro, modelo/aura de ancla flotando sobre el auto.

---

## 7. Rendimiento 60 FPS y Gestión de Memoria
- **Zero-GC Game Loop:** Ninguna instancia `new THREE.Vector3()`, `new THREE.Quaternion()` o closures en `GameEngine.update()`. Todos los cálculos usan variables primitivas o scratch vectors privados a nivel de módulo/instancia.
- **Object Pooling (`ParticlePool.ts`):** `InstancedMesh` pre-asignado (ej. `240` instancias) para chispas de choque, explosiones y fuego del Turbo, actualizando matrices con un único `Matrix4` reutilizable.
- **Cleanup:** Dispose explícito de geometrías/materiales al reiniciar o destruir, y unificación de listeners.

---

## 8. Telemetría y Contrato de QA (`DebugBridge.ts`)
`window.__DEBUG_GAME__` expone de forma síncrona:
- `getState()`, `getFps()`, `getPlayer()`, `getArena()`, `getBots()`, `getAliveCount()`, `getPowerUps()`, `getCollisionCount()`
- Acciones deterministas para Playtest: `selectArchetype(type)`, `startGame(type?)`, `restartGame()`, `teleportPlayer(x, y, z)`, `triggerEvent(type, payload?)`.
