# Bumper Cars Arena

Videojuego **Battle Royale vehicular arcade en 3D** para navegador (`3D-Web`). Compite contra 5 bots con IA sobre una plataforma cuadrada flotante que se encoge progresivamente cada 12 segundos, recolecta power-ups tácticos y usa físicas de choque elásticas exageradas para lanzar a tus rivales al vacío.

---

## Características Principales

- **3 Arquetipos de Autos Chocones:**
  - **Ligero (`light`):** Alta velocidad máxima (`22.0 m/s`), aceleración y giro ágil (`3.8 rad/s`), masa baja (`1.0`).
  - **Intermedio (`medium`):** Balance entre velocidad (`18.0 m/s`), control y masa (`1.6`).
  - **Pesado (`heavy`):** Tanque resistente con masa alta (`2.5`), gran fuerza de impacto y alta resistencia al empuje.
- **Motor Físico Arcade Vectorial Custom:** Físicas 100% propias en el plano `XZ` (`PhysicsEngine.ts`) con drift controlado, intercambio de momento lineal, rebote elástico exagerado (*knockback*) y gravedad en `-Y` al cruzar los límites de la arena.
- **Arena Dinámica Modular:** Cuadrícula `12x12` de losetas (`42m x 42m`) que se reduce cada `12s` (hasta `7m x 7m`) con `3s` de alerta visual en rojo emisivo y desprendimiento físico de los bordes.
- **Power-Ups Tácticos:**
  - **Granada (`GRENADE`):** Proyectil parabólico con onda expansiva radial.
  - **Turbo (`TURBO`):** Impulso de velocidad, aceleración y mayor fuerza de choque durante `5s` con estela de fuego.
  - **Ancla (`ANCHOR`):** Aumenta la masa efectiva (`4.5x`) y otorga `85%` de resistencia al knockback durante `5s`.
- **5 Bots con IA FSM:** Máquina de estados finitos (`SURVIVE -> COLLECT -> ATTACK`) con evasión de bordes y uso lógico de habilidades.
- **Audio Procedural:** Efectos de sonido sintetizados en tiempo real mediante Web Audio API (`src/audio/sfx.ts`), sin archivos de audio externos.
- **Assets 3D con Fallback Seguro:** Modelos `.glb` normalizados en `public/models/` cargados vía `GLTFLoader` con geometrías procedurales de respaldo en `src/assets/ProceduralMeshes.ts`.

---

## Controles

| Tecla | Acción |
| :--- | :--- |
| `W` / `Flecha Arriba` | Acelerar |
| `S` / `Flecha Abajo` | Frenar / Reversa |
| `A` / `D` o `Flecha Izquierda` / `Derecha` | Girar |
| `Espacio` | Activar habilidad equipada (1 uso por pickup) |

---

## Stack Tecnológico

- **Motor 3D:** [Three.js](https://threejs.org/) (`^0.174.0`)
- **Lenguaje:** TypeScript (`^5.9.3`)
- **Bundler:** Vite (`^6.4.6`)
- **Estado:** Zustand (`^5.0.3`) + HUD DOM/CSS desacoplado
- **Playtesting E2E:** Playwright (`tests/e2e/playtest.mjs`)

---

## Estructura del Proyecto

```text
Bumper/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── asset-manifest.json            # Contrato de escala, ejes y assets 3D/audio
├── gdd-brief.md                   # Game Design Document resumido
├── specs/
│   ├── technical-architecture.md  # Diseño técnico y fórmulas físicas
│   └── tickets.md                 # Desglose de tickets del proyecto
├── public/
│   └── models/                    # Modelos .glb (autos, power-ups y proyectil)
├── tests/
│   └── e2e/
│       └── playtest.mjs           # Suite automatizada E2E con Playwright
└── src/
    ├── main.ts                    # Punto de entrada
    ├── style.css                  # Estilos del HUD y pantallas
    ├── ai/
    │   └── BotController.ts       # IA FSM de los bots
    ├── assets/
    │   ├── AssetLoader.ts         # Cargador GLB con fallback procedural
    │   └── ProceduralMeshes.ts    # Primitivas 3D estilizadas
    ├── audio/
    │   └── sfx.ts                 # Síntesis Web Audio API
    ├── config/
    │   ├── archetypes.ts          # Configuración de Light, Medium y Heavy
    │   └── gameConfig.ts          # Constantes globales de arena y físicas
    ├── core/
    │   ├── CameraRig.ts           # Cámara 3ra persona con lerp, FOV dinámico y shake
    │   ├── DebugBridge.ts         # API window.__DEBUG_GAME__ para QA
    │   ├── GameEngine.ts          # Bucle principal y orquestación
    │   └── InputManager.ts        # Gestión de teclado
    ├── entities/
    │   ├── ArenaManager.ts        # Cuadrícula 12x12 y lógica de encogimiento
    │   ├── CarEntity.ts           # Entidad de auto (jugador y bots)
    │   ├── ParticlePool.ts        # Pool InstancedMesh para chispas y turbo
    │   └── PowerUpManager.ts      # Spawns, recolección y ejecución de habilidades
    ├── physics/
    │   └── PhysicsEngine.ts       # Físicas vectoriales XZ, colisiones y caída -Y
    ├── state/
    │   └── gameStore.ts           # Store Zustand (MENU | PLAYING | VICTORY | GAME_OVER)
    └── ui/
        └── HudController.ts       # Renderizado del HUD, selector y pantallas finales
```

---

## Instalación y Uso

Este proyecto utiliza **pnpm** como gestor de paquetes.

### 1. Instalar dependencias
```bash
pnpm install
```

### 2. Iniciar servidor de desarrollo
```bash
pnpm dev
```
Abre la URL local indicada por Vite (por defecto `http://localhost:5173/`).

### 3. Verificación de tipos y build de producción
```bash
pnpm typecheck
pnpm build
```

### 4. Previsualizar build de producción
```bash
pnpm preview
```

### 5. Ejecutar Playtest E2E (Playwright)
Con el servidor de desarrollo corriendo en `http://localhost:5173/` (o definiendo `E2E_BASE_URL`):
```bash
node tests/e2e/playtest.mjs
```

---

## Documentación de Diseño y Arquitectura

- [GDD Brief](gdd-brief.md) — Concepto, Core Loop, 3Cs y alcance del MVP.
- [Arquitectura Técnica](specs/technical-architecture.md) — Estructura modular, fórmulas del motor físico y telemetría.
- [Manifiesto de Assets](asset-manifest.json) — Contrato de dimensiones, pivotes y claves de SFX.
