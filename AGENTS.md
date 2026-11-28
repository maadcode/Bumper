# AGENTS.md — Directrices de Ingeniería para Bumper Cars Arena

Este documento define las reglas técnicas, contratos de arquitectura y convenciones de trabajo que cualquier agente o colaborador debe respetar al modificar este repositorio.

---

## 1. Arquitectura y Stack

- **Track:** `3D-Web` puro (**Vite + TypeScript + Three.js + Zustand**).
- **Sin motores de física externos:** No introducir Rapier, Cannon ni Ammo.js. Toda la simulación física reside en `src/physics/PhysicsEngine.ts` mediante vectores en el plano `XZ` y gravedad en `-Y`.
- **UI desacoplada del render 3D:** El estado global vive en `src/state/gameStore.ts` (Zustand) y la interfaz HTML/CSS en `src/ui/HudController.ts`. No mezclar manipulación directa del DOM dentro de `PhysicsEngine` o entidades 3D.
- **Audio 100% procedural:** Todo SFX se genera con Web Audio API en `src/audio/sfx.ts` según las claves declaradas en `asset-manifest.json`. No agregar archivos `.mp3`/`.wav` pesados salvo requerimiento explícito.

---

## 2. Contrato de Escala, Ejes y Assets (`asset-manifest.json`)

Todo modelo 3D (`.glb` en `public/models/` o malla procedural en `src/assets/ProceduralMeshes.ts`) debe cumplir estrictamente:

- **Escala:** `1 unidad = 1 metro`.
- **Orientación:** Frente hacia `-Z` (`yaw = 0` apunta a `(0, 0, -1)`), arriba hacia `+Y`.
- **Pivotes:**
  - `bottom-center` para vehículos (`car_light`, `car_medium`, `car_heavy`).
  - `center` para power-ups y proyectiles (`powerup_grenade`, `powerup_turbo`, `powerup_anchor`, `proj_grenade`).
- **Fallback obligatorio:** `src/assets/AssetLoader.ts` debe mantener compatibilidad con los fallbacks de `src/assets/ProceduralMeshes.ts` por si algún `.glb` falla al cargar.
- Si se agregan o modifican arquetipos o assets, mantener sincronizados `asset-manifest.json`, `src/config/archetypes.ts` y `src/config/gameConfig.ts`.

---

## 3. Reglas de Rendimiento (60 FPS y Zero-GC)

- **Cero asignaciones en el Game Loop:** Dentro de `GameEngine.update()`, `PhysicsEngine.step()`, `BotController.update()` y `CameraRig.update()` está **prohibido** instanciar `new THREE.Vector3()`, `new THREE.Quaternion()`, `new THREE.Matrix4()`, arrays temporales o closures por frame. Reutiliza variables primitivas o scratch objects pre-asignados.
- **Delta Time acotado:** Mantener `dt` limitado (ej. `Math.min(dt, 0.05)`) para evitar saltos físicos al cambiar de pestaña.
- **Object Pooling:** Las partículas de chispas, explosiones y estela de turbo deben usar `InstancedMesh` pre-asignado en `src/entities/ParticlePool.ts`.
- **Gestión de memoria:** Al reiniciar partida o destruir entidades, asegurar la limpieza/reutilización de geometrías, materiales y listeners de eventos.

---

## 4. Telemetría y Playtesting Automatizado (`__DEBUG_GAME__`)

- `src/core/DebugBridge.ts` expone `window.__DEBUG_GAME__` de forma síncrona para pruebas E2E con Playwright (`tests/e2e/playtest.mjs`).
- **No romper ni eliminar** los métodos existentes de `window.__DEBUG_GAME__`:
  - Lectura: `getState()`, `getFps()`, `getPlayer()`, `getArena()`, `getBots()`, `getAliveCount()`, `getPowerUps()`, `getCollisionCount()`.
  - Acciones deterministas: `selectArchetype(type)`, `startGame(type?)`, `restartGame()`, `teleportPlayer(x, y, z)`, `triggerEvent(type, payload?)`.
- Cualquier nueva mecánica (ej. nuevo power-up o modo de arena) debe exponerse en `DebugBridge.ts` y cubrirse en `tests/e2e/playtest.mjs`.

---

## 5. Flujo de Trabajo, Paquetes y Git

- **Gestor de paquetes obligatorio:** Usar siempre **`pnpm`** (`pnpm install`, `pnpm add`, `pnpm typecheck`, `pnpm build`, `pnpm dev`). Prohibido usar `npm`.
- **Validación pre-commit:** Antes de dar por terminada cualquier tarea, ejecutar:
  - `pnpm typecheck` (`tsc --noEmit`)
  - `pnpm build` (`tsc && vite build`)
  - Y si se modificó gameplay, físicas, UI o assets, validar con `node tests/e2e/playtest.mjs` contra el servidor local (`pnpm dev --host`).
- **Conventional Commits:** Usar formato `<type>(<scope>): <summary>` en imperativo, minúsculas, máximo 72 caracteres y sin punto final (`feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `chore`).
- **Commits atómicos:** Un cambio lógico por commit; no mezclar refactors no relacionados ni archivos temporales (`qa-screenshots/`, `dist/`, `.env*`).
