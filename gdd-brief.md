# GDD Brief: Bumper Cars Arena

## 1. High Concept & Fantasía del Jugador
**Bumper Cars Arena** es un Battle Royale vehicular arcade en 3D donde 1 jugador humano y 5 bots con IA se enfrentan sobre una plataforma cuadrada flotante que se encoge progresivamente cada 12 segundos. El jugador elige entre tres arquetipos de autos chocones estilizados (Ligero, Intermedio, Pesado), recolecta power-ups tácticos (Granada, Turbo, Ancla) y utiliza físicas de choque elásticas exageradas para lanzar a sus rivales al vacío y coronarse como el último auto en pie.

---

## 2. Track Elegido
- **Track:** `3D-Web` (Three.js + TypeScript + Vite + Zustand/UI HTML limpia).
- **Nota de Ingeniería:** Físicas arcade 100% custom basadas en vectores en el plano XZ (velocidad, aceleración, fricción, masa, impulso y momento lineal) con gravedad en Y al salir del borde, evitando librerías externas pesadas de física (sin Rapier/Cannon) para garantizar un control total sobre el rebote elástico ("knockback") y la respuesta inmediata.

---

## 3. Modo de Red / Interacción
- **Modo:** `single-player` (1 jugador humano + 5 bots controlados por IA local con Máquina de Estados Finitos).

---

## 4. Las 3Cs (Character, Camera, Controls) y Reglas Físicas
- **Character (3 Arquetipos de Autos Chocones):**
  - Geometría estilizada hecha con primitivas 3D (chasis, cabina, ruedas y parachoques envolventes luminosos/metálicos visibles), escalados a `1 unidad = 1 metro`, frente `-Z`, arriba `+Y`.
  - **Ligero (Ágil):** Alta velocidad máxima, aceleración y giro rápido, masa baja (`1.0`). Empuja poco y recibe mayor knockback.
  - **Intermedio (Equilibrado):** Balance entre velocidad, control y masa (`1.6`).
  - **Pesado (Tanque):** Menor velocidad máxima y giro pesado, masa alta (`2.5`). Gran fuerza de impacto y alta resistencia al empuje.
- **Camera:**
  - Tercera persona dinámica detrás del auto del jugador con suavizado (`lerp`), seguimiento de orientación y ligera inclinación/FOV dinámico según la velocidad, más *camera shake* en colisiones y explosiones.
- **Controls:**
  - `W` / `Flecha Arriba`: Acelerar.
  - `S` / `Flecha Abajo`: Frenar / Reversa.
  - `A` / `D` o `Flecha Izquierda` / `Flecha Derecha`: Girar.
  - `Espacio`: Activar habilidad equipada (1 uso).
- **Reglas Físicas:**
  - Movimiento en plano `XZ` con fricción lateral (drift controlado) y fricción lineal.
  - Colisión entre autos (círculo/cápsula en XZ): intercambio de momento lineal basado en velocidad relativa y masas, aplicando un rebote elástico exagerado (*knockback*), partículas de chispas, sonido metálico y *camera shake*.
  - Gravedad en `-Y` + rotación de caída cuando el centro de masa de un auto cruza los límites actuales de la arena.

---

## 5. Core Loop, Condición de Victoria/Derrota y HUD
- **Core Loop (30 segundos de diversión):**
  1. Seleccionar arquetipo (Ligero / Intermedio / Pesado) en la pantalla inicial.
  2. Conducir por la arena, esquivar bordes y recolectar power-ups flotantes.
  3. Embestir rivales o usar habilidades (`Granada`, `Turbo`, `Ancla`) para expulsarlos fuera de la plataforma.
  4. Adaptarse a la reducción de la arena cada 12s (tras 3s de parpadeo rojo de advertencia y desprendimiento/encogimiento del borde).
- **Condición de Victoria:** Ser el último auto restante sobre la arena (`aliveCount === 1` y el jugador sigue vivo).
- **Condición de Derrota:** El centro de masa del auto del jugador sale de los límites de la arena y cae al vacío.
- **HUD Minimalista:**
  - Contador de autos restantes (`X / 6`).
  - Temporizador regresivo hasta la próxima reducción de arena (`12s`, con alerta visual en los últimos `3s`).
  - Indicador de habilidad equipada y barra de duración de `5s` cuando `Turbo` o `Ancla` están activos.
  - Pantalla de Victoria / Derrota con estadísticas breves y botón de reinicio rápido (con opción de cambiar arquetipo).

---

## 6. Lista Preliminar de Assets (3D) y SFX para el MVP
- **Modelos 3D (Primitivas Estilizadas Procedurales en Three.js):**
  - 3 Arquetipos de autos chocones con parachoques visibles y colores distintivos.
  - Plataforma de arena modular / cuadrícula con bordes luminosos y bloques exteriores que se desprenden o contraen.
  - 3 Power-ups flotantes y rotatorios (Granada, Rayo/Turbo, Ancla) + modelo de proyectil Granada + esfera de onda expansiva + icono/modelo de Ancla siguiendo al auto.
  - Sistemas de partículas ligeros (pool): chispas de choque, estela de fuego del Turbo.
- **SFX Procedurales (Web Audio API, cero archivos externos):**
  - Choque metálico (variación de pitch según fuerza de impacto).
  - Explosión de Granada.
  - Activación y zumbido de Turbo.
  - Activación de Ancla (golpe grave metálico).
  - Alerta de reducción de arena (beep de advertencia).
  - Caída al vacío (pitch descendente).

---

## 7. Alcance del Greybox MVP (In-Scope Día 1 vs. Fase 2)
- **In-Scope Día 1 (MVP Completo):**
  - Selector de 3 arquetipos previo a la partida.
  - Arena cuadrada elevada con cuadrícula, vacío estilizado, encogimiento cada 12s con alerta de 3s.
  - Físicas vectoriales custom + colisiones con knockback, chispas y camera shake.
  - 3 Habilidades completas (`Granada`, `Turbo`, `Ancla`) con spawns periódicos en zonas seguras.
  - 5 Bots con IA FSM (Supervivencia > Recolección > Ataque + uso lógico de habilidades).
  - HUD completo, audio procedural Web Audio API, iluminación direccional con sombras suaves y materiales metálicos/toon.
  - Telemetría `__DEBUG_GAME__` para QA automatizado con Playwright.
- **Fase 2 (Fuera de alcance inicial):**
  - Multijugador en red (Colyseus), múltiples mapas con rampas o trampas móviles, skins desbloqueables.
