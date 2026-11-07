# Especificación 05: Interfaz de Usuario (UI), HUD, Renderizador 2D y Audio (`specs/05-ui-hud-and-audio.md`)

> **Módulos Asociados:** `index.html`, `styles/main.css`, `src/renderer.js`, `src/audio.js`, `src/game.js`

---

## 1. Arquitectura de Pantallas (`index.html` y `styles/main.css`)

La interfaz se compone de un lienzo de juego a pantalla completa (`#arena-canvas`) sobre el que se superponen **4 capas de pantalla** (`.screen-overlay`) controladas por `BumperGame.showScreen(screenName)`:

### 1.1. Pantalla de Inicio / Lobby Minimalista (`#screen-lobby`)
Cumple íntegramente con la sección 6 del GDD:
- **Encabezado:** Logo tipográfico de alto contraste **BUMPER** con subtítulo descriptivo.
- **Campo de Nickname (`#nickname-input`):** Entrada de texto (`maxlength="16"`, valor por defecto `PILOTO_01`), persistido en `sessionStorage` (`bumper_tab_nick`, para permitir distintos nombres por pestaña al probar el multijugador) y `localStorage` (`bumper_nickname`).
- **Selector de Vehículo (Carrusel Visual):**
  - Pestañas rápidas superiores (`.car-tab-btn`) y botones de flecha laterales (`#btn-prev-car`, `#btn-next-car`), además de soporte por teclado (`A`/`D` o `←`/`→`).
  - Lienzo de vista previa en vivo (`#car-preview-canvas` de `180×145 px`) que dibuja el modelo seleccionado rotando continuamente a `0.85 rad/s` sobre un halo luminoso.
  - Panel de información con nombre del modelo, *codename*, descripción táctica y las **3 barras de estadísticas animadas (0 a 100):**
    1. **Peso** (`#stat-bar-weight`)
    2. **Velocidad** (`#stat-bar-speed`)
    3. **Giro** (`#stat-bar-handling`)
- **Botones de Modo de Juego:**
  - `🌐 Multijugador (Online)` (`#btn-mode-online`)
  - `🤖 Solitario (vs 5 Bots)` (`#btn-mode-solo`)
- **Pie de Guía Rápida:** Resumen visual de los controles Tanque/Arcade y de las 4 Cajas de Habilidades con descripciones emergentes (`title`).

### 1.2. Pantalla de Matchmaking Online (`#screen-matchmaking`)
- Muestra el contador regresivo de `10.0s` (`#mm-timer`), barra de progreso animada (`#mm-progress-bar`), estado de la conexión (`#mm-net-mode`) y la cuadrícula de **6 ranuras (`#mm-slots-grid`)** actualizando en vivo quién está conectado (`TÚ`, `JUGADOR ONLINE` o `BOT IA`).
- Incluye botones de acción para iniciar inmediatamente rellenando con bots (`#btn-force-start-mm`) o cancelar y volver al Lobby (`#btn-cancel-matchmaking`).

### 1.3. HUD en Partida (`#screen-hud`)
Diseñado con `pointer-events: none` para no bloquear la vista cenital de la arena:
1. **Barra Superior (`.hud-top-bar`):**
   - **Tiempo (`#hud-timer`):** Reloj regresivo en formato `MM:SS` desde `02:00` hasta `00:00`.
   - **Estado de Plataforma (`#hud-ring-status`):** Píldora central que indica el tamaño actual de la cuadrícula (`MAPA 10x10 · Reducción en Xs`), parpadea en rojo durante la alerta (`¡COLAPSO EN 3.0s!`) o anuncia `ÁREA FINAL: 2x2 BLOQUES`.
   - **En Plataforma (`#hud-alive`):** Contador de vehículos supervivientes (`6 / 6`).
2. **Kill Feed (`#hud-killfeed`):** Esquina superior izquierda; muestra notificaciones de eliminación durante `4.5s`.
3. **Banner Central (`#hud-center-banner`):** Anuncios de cuenta regresiva (`3, 2, 1, ¡A CHOCAR!`), alertas de desplome del anillo exterior y avisos de victoria/eliminación.
4. **Lista de Competidores (`#hud-rivals-list`):** Panel lateral derecho con tarjetas en vivo para los 6 vehículos mostrando color, nombre, etiqueta (`[TÚ]`, `[BOT]`, `[ONLINE]`), contador de Kills (`💀`), clase de auto y porcentaje actual de Chatarra (o puesto de eliminación `#X`).
5. **Dashboard Inferior del Jugador (`.hud-bottom-dashboard`):**
   - **Tarjeta del Medidor de Chatarra (0% – 200%):** Porcentaje numérico grande (`#hud-scrap-value`), barra de progreso con cambio de color dinámico (`<75%` cian/verde, `75%-139%` ámbar, `>=140%` rojo crítico), diagnóstico de tracción (`#hud-scrap-status`) e indicador luminoso `DRIFT [ESPACIO]` (`#hud-drift-badge`).
   - **Tarjeta de Ranura Única de Habilidad (`#hud-ability-box`):** Muestra `📦 Ranura Vacía` o el icono, nombre, borde coloreado y estado activo (con cuenta atrás en segundos para *Turbopropulsor* y *Ancla Pesada*) de la habilidad equipada.

### 1.4. Pantalla de Fin / Post-Partida (`#screen-gameover`)
Cumple íntegramente con la sección 6 del GDD:
- **Banner de Resultado (`#gameover-banner`):**
  - `"¡Victoria!"` (estilo verde neón `.victory`) si el jugador quedó en el puesto `#1` sin caer al abismo.
  - `"Eliminado (Puesto #X de 6)"` (estilo rojo `.defeat`) en caso contrario.
- **Resumen Rápido de 3 Métricas (`.summary-stats-grid`):**
  1. **Autos empujados al vacío (Kills)** (`#summary-kills`).
  2. **Tiempo sobrevivido** (`#summary-time`, formateado en segundos o minutos/segundos).
  3. **Daño por choque infligido (%)** (`#summary-damage`, suma total de porcentaje de chatarra causado a los rivales).
- **Botones de Flujo Rápido:**
  - `🔄 Jugar de nuevo` (`#btn-play-again`): Repite en 1 clic el último modo jugado (`lastGameMode`) con el mismo vehículo seleccionado.
  - `🏠 Menú Principal` (`#btn-main-menu`): Regresa a `#screen-lobby` para cambiar de vehículo, nickname o modo de juego.

---

## 2. Renderizador Cenital 2D y Cámara (`src/renderer.js`)

### 2.1. Escalado Adaptativo y *Screen Shake*
- `BumperRenderer` soporta pantallas de alta densidad (`devicePixelRatio` hasta `2x`).
- En cada fotograma calcula un factor de escala automático (`scale` entre `0.45` y `1.08`) en función de la dimensión menor de la ventana (`Math.min(width, height)`) para garantizar que la cuadrícula completa de `920×920 px` sea siempre visible en cualquier resolución.
- Soporta sacudida de cámara (`triggerShake(amount)`) ante colisiones fuertes, reflejos de *Ancla Pesada* y desplomes de anillos del mapa.

### 2.2. Orden de Capas de Pintado (*Painter's Algorithm*)
1. Fondo radial del abismo profundo (`#0f172a` $\to$ `#020409`), cuadrícula lejana y 85 partículas estelares flotantes (`voidStars`).
2. Bloques en estado `'falling'` (escalándose y rotando hacia el fondo del vacío).
3. Sombra abismal y acantilado 3D inferior de la plataforma activa (`cliffDepth = 22 px`).
4. Bloques activos (`'intact'` y `'warning'`) con biseles metálicos, remaches o alerta roja `⚠`, más el borde perimetral de peligro.
5. Huellas de neumáticos (`skidMarks`) y charcos viscosos de `Mancha de Aceite` (`oilPuddles`).
6. Cajas de Habilidades (`crates`) con animación senoidal de flotación (`bobPhase`) y resplandor (`shadowBlur`).
7. Anillos expansivos de `Onda de Choque` (`shockwaves`).
8. Vehículos recién eliminados cayendo al abismo (`fallingAnim < 1`).
9. Vehículos vivos en la plataforma y sus etiquetas flotantes superiores (`drawVehicleHUD`: nombre, `%` de chatarra, icono de habilidad equipada y alertas `¡BORDE!`, `¡RESBALANDO!`, `⚓ ANCLADO`).
10. Sistema de partículas (`particles`) y textos flotantes emergentes de impacto (`floatingTexts`, p. ej. `+18%`, `¡REBOTE x2!`, `¡ELIMINADO!`).

---

## 3. Sistema de Audio Sintetizado (`src/audio.js`)

`BumperAudio` genera todos los sonidos del juego de forma procedural mediante la **Web Audio API**, controlado por un botón global `#btn-toggle-audio` (`🔊 Sonido: ON` / `🔇 Sonido: OFF`):

| Método | Evento Disparador | Síntesis Acústica |
| :--- | :--- | :--- |
| `playCrash(intensity)` | Colisión entre vehículos | Buffer de ruido blanco con decaimiento exponencial + filtro `bandpass` + oscilador `triangle` grave (*sub-thump* de `135 Hz` a `32 Hz`). |
| `playAnchorReflect()` | Choque contra *Ancla Pesada* | Barrido `sawtooth` descendente (`520 Hz` $\to$ `110 Hz`) combinado con `playCrash(1.6)`. |
| `playPickup()` | Recoger Caja / Cambiar auto | Arpegio ascendente de 4 notas `sine` (`C5, E5, G5, C6`). |
| `playAbility(type)` | Activar habilidad (`E`/`Shift`) | **Turbo:** rugido `sawtooth` (`110` $\to$ `480 Hz`). **Shockwave:** pulso `sine` (`340` $\to$ `42 Hz`). **Anchor:** doble golpe `square` grave. **Oil:** chapoteo `triangle` (`260` $\to$ `90 Hz`). |
| `playDriftScreech()` | Derrape con `Espacio` | Oscilador `sawtooth` de alta frecuencia (`720–860 Hz`) con filtro `bandpass` estrecho (`Q = 6`). |
| `playOilSlip()` | Pisar *Mancha de Aceite* | Modulación `sine` resbaladiza (`320` $\to$ `620` $\to$ `240 Hz`). |
| `playFallElimination()` | Caída al abismo (100% fuera) | Caída tonal `sine` prolongada (`580 Hz` $\to$ `75 Hz` en `0.65s`). |
| `playRingWarning()` | Alerta roja del anillo (3s) | Bip de alarma `square` bitonal (`440 Hz` / `330 Hz`). |
| `playRingCollapse()` | Desplome del anillo exterior | Estruendo grave `sawtooth` (`95 Hz` $\to$ `28 Hz` en `0.55s`). |
| `playCountdownBeep(isGo)` | Cuenta regresiva `3, 2, 1, ¡YA!` | Pulso `triangle` a `440 Hz` (`3, 2, 1`) y `880 Hz` (`¡A CHOCAR!`). |
| `playMatchEnd(isVictory)` | Pantalla de Fin | Fanfarria ascendente mayor en victoria (`C5-E5-G5-C6`) o descendente menor en derrota (`G4-F4-Eb4-C4`). |
