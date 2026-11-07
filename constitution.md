# Constitución del Proyecto: BUMPER

> **Versión:** 1.0.0  
> **Tipo de Proyecto:** Videojuego Web 2D (Top-Down Vehicular Arena Brawler)  
> **Estado:** Producción / Activo  

Esta **Constitución** define los principios innegociables de arquitectura, estándares técnicos, reglas de negocio del dominio de juego y restricciones operativas que rigen el desarrollo y mantenimiento de **BUMPER**. Cualquier nueva funcionalidad, refactorización o corrección de errores debe cumplir estrictamente con este documento.

---

## 1. Visión e Identidad del Producto

**BUMPER** es un videojuego de combate vehicular en 2D con vista cenital (*top-down*) y estilo *Arena Brawler*. En cada partida, **exactamente 6 vehículos** compiten simultáneamente sobre una plataforma suspendida en el vacío (cuadrícula de 10x10 bloques sin muros de contención) en rondas rápidas de máximo **2 minutos (120 segundos)**.

El núcleo jugable se fundamenta en:
1. **Física de Inercia y Masa:** Los autos nunca se detienen en seco; el impacto depende de la velocidad actual, la masa del chasis y los modificadores activos.
2. **Medidor de Chatarra (0% – 200%):** En lugar de puntos de vida tradicionales (HP), recibir impactos incrementa el porcentaje de chatarra, degradando la tracción lateral y multiplicando la fuerza de lanzamiento recibida (*knockback*).
3. **Condición Única de Eliminación y Victoria:** Un vehículo es eliminado instantáneamente cuando el **100% de su chasis** cruza el borde de la plataforma activa hacia el abismo (sin reapariciones). Gana el último vehículo en pie (*Last Man Standing*).

---

## 2. Principios Arquitectónicos Innegociables

### 2.1. Cero Dependencias de Servidor y Cliente Vanilla
- **Backend (`server.js`):** Debe mantenerse **100% libre de dependencias externas (`node_modules`)**. Utiliza exclusivamente módulos nativos de Node.js (`http`, `fs`, `path`, `crypto`, `os`) para servir archivos estáticos e implementar el protocolo WebSocket RFC 6455 nativo.
- **Frontend (`src/*.js`, `index.html`, `styles/main.css`):** Arquitectura en **Vanilla JavaScript (ES6+)** sin *bundlers* ni *frameworks* pesados. Todos los módulos se exponen bajo el espacio de nombres global `window.Bumper`.
- **Degradación Elegante de CDN:** La única librería externa opcional en el cliente es `PeerJS` (cargada vía CDN en `index.html`) para salas WebRTC P2P en internet. Si no hay conexión a internet o el CDN falla, el juego debe seguir funcionando sin errores usando `WebSocket` (LAN/Local) y `BroadcastChannel` (misma máquina).

### 2.2. Cero Activos Multimedia Externos (Renderizado y Audio Procedural)
- **Gráficos 100% Canvas 2D Procedurales (`src/renderer.js`):** Prohibido depender de hojas de *sprites* externas (`.png`, `.jpg`) para vehículos, bloques, habilidades o partículas. Todos los modelos (`heavy`, `balanced`, `light`), efectos de iluminación, sombras abismales y partículas deben dibujarse mediante primitivas vectoriales del contexto 2D.
- **Audio 100% Sintetizado (`src/audio.js`):** Prohibido depender de archivos `.mp3` o `.wav`. Todos los efectos de sonido (impactos metálicos, derrapes, alertas de anillo, habilidades y fanfarrias) se sintetizan en tiempo real usando la **Web Audio API** (`AudioContext`, osciladores, buffers de ruido blanco y filtros biquad).

### 2.3. Configuración Centralizada (`Single Source of Truth`)
- Ninguna constante mágica de balanceo (masas, velocidades, tiempos de reducción del mapa, radios de habilidades, duración de estados alterados o paletas) debe escribirse directamente (*hardcoded*) dentro de la lógica de físicas, IA o red.
- Todo parámetro de diseño debe residir en `window.Bumper.Config` (`src/config.js`).

### 2.4. Arquitectura Multijugador Híbrida y Resiliente (Triple Transporte + Failover)
- **Triple Capa de Transporte (`src/network.js`):** Todo paquete de red se emite simultáneamente por:
  1. `BroadcastChannel` (`bumper_online_arena_v1`) para latencia cero entre pestañas locales.
  2. `WebSocket` nativo (`server.js`) para red de área local (LAN) y caché de estado de sala.
  3. `WebRTC DataChannel` (`PeerJS`) para juego P2P a través de internet.
- **Modelo Host Autoritativo con Migración Instantánea (*Failover*):**
  - El nodo Host ejecuta la simulación física autoritativa, la IA de los bots y el temporizador del mapa, emitiendo paquetes `WORLD_STATE` y `GAME_EVENT`.
  - Los nodos Clientes envían entradas (`PLAYER_INPUT`) e interpolan suavemente las posiciones recibidas.
  - Si el Host deja de emitir paquetes por más de **420ms** (cierre de pestaña, corte o recarga), el cliente activo asume automáticamente el rol de Host sin congelar la partida, los bots ni las colisiones.
- **Persistencia ante Recargas (`F5`):** El estado de la sesión activa se guarda periódicamente (cada 0.4s y en `beforeunload`) en `sessionStorage` (`bumper_active_match_v1`). Al recargar la página en mitad de una partida, el cliente restaura la partida sin volver al lobby y solicita resincronización (`REJOIN_REQUEST`).

---

## 3. Reglas Fundamentales del Dominio de Juego

1. **Controles Tipo Tanque/Arcade (`src/vehicle.js`, `src/game.js`):**
   - Independientes de la cámara: `W`/`↑` acelera hacia el frente del chasis, `S`/`↓` frena o da reversa.
   - **Restricción de Giro:** `A`/`D` o `←`/`→` **solo giran el vehículo si está en movimiento** (`totalSpeed > 12`), invirtiendo el sentido cuando va en clara reversa (`forwardSpeed < -20`).
   - **Derrape / Freno de Mano (`Espacio`):** Al mantener el acelerador, multiplica la velocidad de giro (`driftTurnMultiplier`) conservando el momento lineal; al soltar el acelerador, actúa como freno de emergencia de alta fricción para evitar caer al vacío.
2. **Geometría Exacta de Colisión y Eliminación (`src/physics.js`, `src/map.js`):**
   - Las colisiones entre vehículos utilizan **SAT (Separating Axis Theorem)** sobre cajas orientadas (**OBB**).
   - La eliminación en el borde se verifica combinando el muestreo de **9 puntos del chasis** (4 esquinas, 4 puntos medios de arista y el centro) sobre bloques sólidos (`intact` o `warning`) más una intersección analítica **OBB vs AABB** de la plataforma activa. Solo cuando `overlapsPlatform === false` y `supportedPoints === 0` (100% fuera) se elimina el vehículo.
3. **Atribución de Eliminaciones (Kills):**
   - Cada vehículo registra `lastAttackerId` y un temporizador `lastHitTimer` de **6.0 segundos** (`KILL_CREDIT_TIMEOUT`) tras recibir un impacto, onda de choque o pisar una mancha de aceite rival. Si cae al vacío antes de que expire dicho temporizador, el agresor suma `+1 Kill`.
4. **Prioridad Táctica de la IA (`src/ai.js`):**
   - **Prioridad #1 Inquebrantable:** Supervivencia y retorno al centro seguro del mapa (excluyendo tanto los bloques ya caídos como el anillo exterior en estado `warning`), usando freno de mano, reversa de emergencia o habilidades defensivas (`anchor`, `turbo`) si la inercia proyectada a `0.45s` lo acerca al abismo.
   - **Prioridad #2:** Recolección de cajas de habilidades seguras y embestida táctica hacia rivales con mayor porcentaje de chatarra.
5. **Bucle de Simulación en Segundo Plano:**
   - Para evitar que el navegador pause la partida cuando el Host cambia de pestaña, el bucle principal (`requestAnimationFrame`) está respaldado por un `setInterval` a `33ms` (~30 FPS) activo cuando `document.hidden === true`.

---

## 4. Estructura de Módulos y Responsabilidades

| Archivo | Espacio de Nombres | Responsabilidad Única |
| :--- | :--- | :--- |
| `server.js` | Node.js Backend | Servidor HTTP estático + Servidor WebSocket RFC 6455 con caché de estado (`roomStateCache`) para reconexiones. |
| `index.html` | DOM / UI | Estructura semántica de las 4 vistas (`#screen-lobby`, `#screen-matchmaking`, `#screen-hud`, `#screen-gameover`) y lienzos Canvas. |
| `styles/main.css` | CSS3 | Sistema de diseño oscuro/neón abismal, diseño adaptable y animaciones de interfaz. |
| `src/config.js` | `Bumper.Config` | Constantes globales de partida, estadísticas y físicas de los 3 vehículos, las 4 habilidades, nombres de bots y paletas. |
| `src/audio.js` | `Bumper.Audio` | Sintetizador Web Audio API para todos los efectos de sonido arcade y control de silencio (*Mute*). |
| `src/map.js` | `Bumper.Map` | Gestión de la cuadrícula 10x10, colapso de anillos hasta 2x2, soporte de chasis (SAT OBB-AABB), cajas, charcos de aceite y derrapes. |
| `src/vehicle.js` | `Bumper.Vehicle` | Estado físico del vehículo, cinemática tanque/arcade, derrape, medidor de chatarra (0-200%) y ejecución de habilidades. |
| `src/physics.js` | `Bumper.Physics` | Resolución de colisiones OBB-OBB (SAT), cálculo de impulsos, reflejo de Ancla Pesada, Onda de Choque, recolección de ítems y eliminaciones. |
| `src/ai.js` | `Bumper.AI` | Toma de decisiones autónoma de los bots con prioridad de navegación hacia el centro seguro. |
| `src/network.js` | `Bumper.Network` | Matchmaking de 10s, relleno con bots, sincronización multi-transporte, detección de caída de Host (*Failover*) y *Rejoin*. |
| `src/renderer.js` | `Bumper.Renderer`, `Bumper.ParticleSystem` | Renderizado cenital 2D del abismo, bloques, los 3 modelos de vehículos, HUD flotante sobre autos y sistema de partículas/textos. |
| `src/game.js` | `Bumper.App` (`BumperGame`) | Orquestador principal de estados de partida, bucle de tiempo, entradas de teclado, persistencia en `sessionStorage` y actualización del DOM. |

---

## 5. Convenciones de Código y Calidad

- **Idioma:** Comentarios, documentación, especificaciones y textos de interfaz de usuario deben estar íntegramente en **español**. Identificadores de código (clases, métodos y variables) utilizan `camelCase` o `PascalCase` en inglés técnico claro.
- **Rendimiento y Memoria (60 FPS):** Evitar asignaciones masivas en el bucle de renderizado; limitar arreglos de efectos efímeros (p. ej. máximo 260 marcas de derrape `skidMarks` y máximo 4 cajas simultáneas `MAX_CRATES_ON_MAP`).
- **Seguridad en Servidor:** Validar siempre las rutas estáticas servidas en `server.js` (`filePath.startsWith(ROOT)`) para impedir ataques de *Directory Traversal*.
