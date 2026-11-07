# Especificación Técnica General y Matriz GDD vs. Implementación (`specs/00-overview.md`)

> **Proyecto:** BUMPER — Combate Vehicular 2D Arena Brawler  
> **Versión:** 1.0.0  

---

## 1. Resumen del Sistema

**BUMPER** es un videojuego *Arena Brawler* vehicular en 2D con vista cenital (*top-down*). En cada partida compiten **6 vehículos** sobre una plataforma cuadrada de **10x10 bloques** suspendida sobre el abismo, sin muros de contención. El objetivo único es ser el último vehículo sobre la plataforma (*Last Man Standing*) en partidas rápidas de máximo **120 segundos (2 minutos)**.

---

## 2. Matriz de Auditoría: GDD Inicial vs. Código Implementado

Al analizar el código fuente actual frente al GDD original, **el 100% de los requerimientos originales están implementados con exactitud**, y además el código introduce **extensiones de resiliencia, red, audio y desempate** que fortalecen la experiencia jugable:

| Sección del GDD | Requerimiento Original | Implementación Real y Variaciones / Mejoras en el Código | Archivo(s) Fuente |
| :--- | :--- | :--- | :--- |
| **1. Modos de Juego** | **Solitario:** 1 jugador vs 5 Bots (prioridad al centro seguro).<br>**Multijugador:** 6 jugadores (relleno con bots tras 10s). | Implementado exactamente (`TOTAL_VEHICLES: 6`, `MATCHMAKING_TIMEOUT: 10`).<br>**Mejora:** Añade botón *"⚡ Iniciar Ya (Rellenar con Bots)"* en la pantalla de matchmaking para no obligar a esperar los 10s si el usuario desea iniciar de inmediato, y arquitectura **Triple Transporte** (`BroadcastChannel` + `WebSocket` + `WebRTC PeerJS`). | `src/config.js`<br>`src/network.js`<br>`src/game.js` |
| **2. Objetivo y Eliminación** | *Last Man Standing*. Eliminado cuando el **100% del chasis** cruza el borde al abismo. Sin *respawn*. | Implementado mediante muestreo de 9 puntos del chasis + teorema de ejes separadores (**SAT OBB vs AABB**).<br>**Adición (Desempate por Tiempo):** Si se agotan los 120s y quedan varios vehículos vivos, `resolveTimeLimitEnd()` desempata otorgando el puesto #1 a quien tenga **menor % de Chatarra** y, en segundo lugar, **más Kills**. | `src/map.js`<br>`src/physics.js`<br>`src/game.js` |
| **3. Controles** | `W`/`↑` Acelerar, `S`/`↓` Frenar/Reversa, `A`-`D`/`←`-`→` Girar (solo en movimiento), `Espacio` Freno de mano/Drift, `E`/`Shift` Habilidad. | Implementado exactamente. El volante solo actúa si `totalSpeed > 12` px/s e invierte el sentido en reversa (`forwardSpeed < -20`).<br>**Detalle Físico Dual de `Espacio`:** Con acelerador presionado (`throttle > 0`) ejecuta *Drift* multiplicando el giro y redirigiendo el momento lineal; sin acelerador (`throttle <= 0`) aplica frenado de emergencia de alta fricción (`0.91` por frame) para salvarse al borde del abismo. | `src/vehicle.js`<br>`src/game.js` |
| **4. Mecánica del Jugador** | Física de inercia (velocidad + masa), Medidor de Chatarra (`0% - 200%`), vulnerabilidad por fallo y ranura única de habilidad. | Implementado exactamente (`MIN_SCRAP: 0`, `MAX_SCRAP: 200`).<br>**Fórmulas Exactas:** El multiplicador de empuje recibido sube de `1.0x` (0%) a `3.5x` (200%), y la penalización de tracción lateral reduce hasta un `45%` el agarre a 200% de chatarra. Además emite humo gris (>80%) o rojo (>150%). | `src/vehicle.js`<br>`src/physics.js` |
| **5.A. Modelos de Autos** | **Pesado** (Camión blindado), **Equilibrado** (Muscle Car), **Ligero** (Buggy). | Implementados con nombres clave (`TITAN-X`, `VORTEX GT`, `SPARK-R`), estadísticas de UI (`weight`, `speed`, `handling`), dimensiones OBB distintas y renderizado vectorial diferenciado (6 ruedas y pala frontal en Pesado; franjas V8 en Equilibrado; jaula antivuelco y ruedas expuestas en Ligero). | `src/config.js`<br>`src/renderer.js` |
| **5.B. El Mapa** | Cuadrícula **10x10** sin muros. Cada **20s** el anillo exterior parpadea en rojo **3s** y cae, hasta quedar en **2x2**. | Implementado exactamente (`GRID_SIZE: 10`, `TILE_SIZE: 92` -> `920x920 px`, `SHRINK_INTERVAL: 20`, `SHRINK_WARNING_TIME: 3`, `MIN_GRID_SIZE: 2`). Realiza 4 reducciones (`10x10 -> 8x8 -> 6x6 -> 4x4 -> 2x2`) en los segundos 23, 46, 69 y 92 de la partida. | `src/config.js`<br>`src/map.js` |
| **5.C. Cajas de Habilidades** | **Turbopropulsor** (1s, empuje x2), **Onda de Choque** (360°), **Ancla Pesada** (1.5s, rebote x2), **Mancha de Aceite** (2s sin control). | Implementadas las 4 habilidades con aparición cada `4.5s` (máximo 4 cajas simultáneas en bloques intactos).<br>**Interacción Especial:** Un vehículo con *Ancla Pesada* activa es inmune al empuje de la *Onda de Choque* (`¡INAMOVIBLE!`) y al resbalón de la *Mancha de Aceite*. | `src/config.js`<br>`src/vehicle.js`<br>`src/physics.js` |
| **6. Pantallas UI** | **Inicio:** Logo, Nickname, Carrusel con 3 barras, 2 botones de modo.<br>**Fin:** Banner Victoria/Puesto #X de 6, Kills, Tiempo, Daño %, Jugar de nuevo y Menú Principal. | Implementadas íntegramente.<br>**Adiciones:**<br>1. Pantalla intermedia `#screen-matchmaking` con grilla de 6 slots en vivo.<br>2. HUD en partida (`#screen-hud`) con *Kill Feed*, lista lateral de los 6 competidores y etiquetas sobre cada vehículo.<br>3. Sintetizador de audio Web Audio API (`src/audio.js`) con botón Mute.<br>4. Persistencia ante recargas `F5` (`sessionStorage`) y migración automática de Host (*Failover*). | `index.html`<br>`styles/main.css`<br>`src/game.js`<br>`src/audio.js` |

---

## 3. Índice de Especificaciones del Proyecto

La documentación técnica detallada se organiza en los siguientes documentos dentro del directorio `specs/`:

1. [`specs/00-overview.md`](./00-overview.md) — Visión general, arquitectura de módulos y matriz comparativa GDD vs. Código.
2. [`specs/01-gameplay-and-physics.md`](./01-gameplay-and-physics.md) — Especificación matemática del motor físico, controles Tanque/Arcade, derrape, colisiones OBB (SAT), Medidor de Chatarra y condiciones de eliminación/victoria.
3. [`specs/02-vehicles-and-abilities.md`](./02-vehicles-and-abilities.md) — Catálogo detallado de los 3 modelos de vehículos, parámetros físicos, diseño visual procedural y mecánicas de las 4 Cajas de Habilidades.
4. [`specs/03-arena-and-ai.md`](./03-arena-and-ai.md) — Especificación de la cuadrícula dinámica 10x10, cronograma de reducción a 2x2, algoritmo de soporte de chasis y árbol de decisión táctico de los Bots (IA).
5. [`specs/04-multiplayer-and-networking.md`](./04-multiplayer-and-networking.md) — Protocolo de red multi-transporte (BroadcastChannel, WebSocket RFC 6455, WebRTC PeerJS), matchmaking de 10s, migración automática de Host (*Failover*) y persistencia ante recargas (`F5`).
6. [`specs/05-ui-hud-and-audio.md`](./05-ui-hud-and-audio.md) — Flujo de las 4 pantallas de interfaz, componentes del HUD en tiempo real, cámara adaptativa, sistema de partículas y síntesis de sonido con Web Audio API.

---

## 4. Diagrama de Arquitectura de Módulos

```mermaid
flowchart TD
    subgraph Backend ["Servidor Node.js (Cero Dependencias)"]
        SRV["server.js<br/>HTTP Estático + WebSocket RFC 6455<br/>roomStateCache"]
    end

    subgraph Frontend ["Cliente Web (window.Bumper)"]
        CFG["src/config.js<br/>Bumper.Config"]
        GAME["src/game.js<br/>Bumper.App (Controlador Principal)"]
        MAP["src/map.js<br/>Bumper.Map (Cuadrícula 10x10 -> 2x2)"]
        VEH["src/vehicle.js<br/>Bumper.Vehicle (Inercia, Drift, Chatarra)"]
        PHY["src/physics.js<br/>Bumper.Physics (SAT OBB, Impactos, Kills)"]
        AI["src/ai.js<br/>Bumper.AI (Navegación Centro Seguro)"]
        NET["src/network.js<br/>Bumper.Network (BC + WS + WebRTC P2P)"]
        RND["src/renderer.js<br/>Bumper.Renderer + ParticleSystem"]
        AUD["src/audio.js<br/>Bumper.Audio (Web Audio Synth)"]
    end

    CFG --> GAME
    CFG --> MAP
    CFG --> VEH
    CFG --> PHY
    CFG --> AI
    CFG --> NET

    GAME --> MAP
    GAME --> VEH
    GAME --> PHY
    GAME --> AI
    GAME --> NET
    GAME --> RND
    GAME --> AUD

    PHY --> VEH
    PHY --> MAP
    PHY --> AUD
    NET <--> SRV
```
