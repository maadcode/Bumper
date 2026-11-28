# Vertical Tickets: Bumper Cars Arena (Track 3D-Web)

---

### Ticket 0: Configurar proyecto Vite + Three.js, Arena Base, 3Cs Greybox, Físicas XZ y Telemetría
- **Objetivo Jugable:** El usuario puede abrir la app, elegir un arquetipo (`light`, `medium`, `heavy`), conducir el auto Greybox por la arena de 42x42m con cámara dinámica en 3ra persona, chocar contra bordes virtuales o caer al vacío (`-Y`), mientras `window.__DEBUG_GAME__` reporta telemetría en tiempo real.
- **Dependencias:** Ninguna.
- **Archivos / Escenas / Assets involucrados:**
  - `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`
  - `src/main.ts`, `src/style.css`
  - `src/config/archetypes.ts`, `src/config/gameConfig.ts`
  - `src/state/gameStore.ts`
  - `src/assets/ProceduralMeshes.ts`, `src/assets/AssetLoader.ts`
  - `src/physics/PhysicsEngine.ts`
  - `src/entities/CarEntity.ts`, `src/entities/ArenaManager.ts`
  - `src/core/InputManager.ts`, `src/core/CameraRig.ts`, `src/core/GameEngine.ts`, `src/core/DebugBridge.ts`
- **Verificación de Telemetría / Playtest (Gherkin):**
  - **DADO** que el juego está en estado `PLAYING` tras seleccionar un arquetipo
  - **CUANDO** se mantiene presionada la tecla `W` durante `1.0s`
  - **ENTONCES** `__DEBUG_GAME__.getPlayer().z` disminuye (avance hacia `-Z`), `speed > 5` y hay 0 errores de consola.
- **Subagente asignado:** `gameplay-threejs`

---

### Ticket 1: Implementar Core Loop Completo, 5 Bots IA FSM, 3 Power-Ups, Encogimiento, HUD y Audio Inicial
- **Objetivo Jugable:** Partida completa de 1 jugador contra 5 bots con IA (`SURVIVE`, `COLLECT`, `ATTACK`), colisiones elásticas con chispas (`ParticlePool`) y camera shake, encogimiento de arena cada `12s` con alerta de `3s`, los 3 power-ups (`Granada`, `Turbo`, `Ancla`), HUD minimalista completo, pantalla de Victoria / Derrota con reinicio rápido y efectos SFX básicos.
- **Dependencias:** Ticket 0.
- **Archivos / Escenas / Assets involucrados:**
  - `src/entities/PowerUpManager.ts`, `src/entities/ParticlePool.ts`
  - `src/ai/BotController.ts`
  - `src/ui/HudController.ts`
  - `src/audio/sfx.ts` (stub/inicial o integración con módulo SFX)
  - `src/core/GameEngine.ts`, `src/physics/PhysicsEngine.ts`, `src/core/DebugBridge.ts`
- **Verificación de Telemetría / Playtest (Gherkin):**
  - **DADO** que el juego está en estado `PLAYING` con `aliveCount === 6`
  - **CUANDO** se teletransporta al jugador fuera de `currentHalfExtent` o se eliminan los 5 bots vía `__DEBUG_GAME__.triggerEvent('eliminate_bots')`
  - **ENTONCES** el estado transiciona a `GAME_OVER` o `VICTORY` respectivamente y la UI muestra el botón de reinicio.
- **Subagente asignado:** `gameplay-threejs`

---

### Ticket 2: Pipeline de Arte 3D (`.glb` Blender Headless) y Audio Procedural Web Audio API (`sfx.ts`)
- **Objetivo Jugable:** Modelos 3D estilizados low-poly normalizados en `public/models/*.glb` (3 autos chocones con parachoques envolventes, 3 power-ups y proyectil granada) alineados a `asset-manifest.json` (`1u = 1m`, frente `-Z`, pivotes exactos), más el sintetizador completo de audio Web Audio API en `src/audio/sfx.ts` sin dependencias externas.
- **Dependencias:** Paralelo a Tickets 0-1 (usa `asset-manifest.json`).
- **Archivos / Escenas / Assets involucrados:**
  - `public/models/car_light.glb`
  - `public/models/car_medium.glb`
  - `public/models/car_heavy.glb`
  - `public/models/powerup_grenade.glb`
  - `public/models/powerup_turbo.glb`
  - `public/models/powerup_anchor.glb`
  - `public/models/proj_grenade.glb`
  - `src/audio/sfx.ts`
- **Verificación de Telemetría / Playtest (Gherkin):**
  - **DADO** el contrato `asset-manifest.json`
  - **CUANDO** Blender 3.2 headless genera y normaliza los `.glb` y se verifica el módulo `src/audio/sfx.ts`
  - **ENTONCES** cada `.glb` cumple dimensiones, pivote y frente `-Z`, y `sfx.ts` exporta todos los sonidos del manifiesto con desbloqueo seguro de `AudioContext`.
- **Subagente asignado:** `tech-artist-3d`

---

### Ticket 3: Integración Final de Assets `.glb`, Iluminación 3 Puntos, Vacío Estilizado y Pulido de Nivel
- **Objetivo Jugable:** La arena luce visualmente acabada con iluminación direccional + sombras suaves + luces de acento, cielo/vacío estilizado con partículas/rejilla de profundidad, integración limpia de los `.glb` (con colores distintivos por competidor, aro marcador del jugador y fallback procedural seguro) y build de producción limpio (`pnpm run build`).
- **Dependencias:** Tickets 1 y 2.
- **Archivos / Escenas / Assets involucrados:**
  - `src/assets/AssetLoader.ts`
  - `src/entities/ArenaManager.ts`
  - `src/entities/CarEntity.ts`, `src/entities/PowerUpManager.ts`
  - `src/core/GameEngine.ts`
- **Verificación de Telemetría / Playtest (Gherkin):**
  - **DADO** que `public/models/*.glb` están presentes
  - **CUANDO** se ejecuta `pnpm run build` y arranca la escena
  - **ENTONCES** los `.glb` cargan sin errores 404 ni rotaciones invertidas, el build compila con 0 errores TypeScript y la arena muestra iluminación, cuadrícula y anillo de advertencia rojo.
- **Subagente asignado:** `level-designer`

---

### Ticket 4: Playtest Automatizado End-to-End con Playwright y Auditoría Visual
- **Objetivo Jugable:** Batería automatizada Playwright que valida pantalla de inicio, selección de los 3 arquetipos, conducción (`WASD`), colisiones entre autos, activación de `Granada`, `Turbo` y `Ancla`, encogimiento de arena tras alerta, `GAME_OVER`, `VICTORY`, reinicio, FPS y auditoría visual de screenshots.
- **Dependencias:** Ticket 3.
- **Archivos / Escenas / Assets involucrados:**
  - Scripts de test E2E temporales/automatizados (o suite Playwright verificada)
  - Evidencias en screenshots (guardadas en ruta ignorada o verificadas y limpiadas si corresponde)
- **Verificación de Telemetría / Playtest (Gherkin):**
  - **DADO** el servidor dev corriendo con `pnpm run dev --host`
  - **CUANDO** Playwright ejecuta el recorrido completo de partida
  - **ENTONCES** 0 errores de consola/red, todos los estados (`MENU`, `PLAYING`, `GAME_OVER`, `VICTORY`) funcionan, las capturas visuales se ven limpias y el framerate se mantiene estable.
- **Subagente asignado:** `qa-playtester`

---

### Ticket 5: Auditoría Final de Código, Memoria, Object Pooling y Físicas 60 FPS
- **Objetivo Jugable:** Revisión en modo solo lectura de todo el código fuente para garantizar ausencia de allocations en el loop 60 FPS, cumplimiento estricto de `asset-manifest.json`, correcta limpieza de memoria y calidad de arquitectura modular.
- **Dependencias:** Ticket 4.
- **Subagente asignado:** `game-code-reviewer`
