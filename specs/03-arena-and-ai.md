# Especificación 03: El Mapa Dinámico e Inteligencia Artificial de Bots (`specs/03-arena-and-ai.md`)

> **Módulos Asociados:** `src/map.js`, `src/ai.js`, `src/config.js`

---

## 1. Estructura del Mapa (Cuadrícula 10x10 en el Vacío)

### 1.1. Geometría y Coordenadas del Mundo
- **Tamaño de la cuadrícula (`GRID_SIZE`):** `10` filas × `10` columnas (`100` bloques en total).
- **Tamaño de cada bloque (`TILE_SIZE`):** `92 px` × `92 px`.
- **Dimensiones iniciales de la plataforma:** `920 px` × `920 px`, centrada en el origen de coordenadas `(0, 0)`, abarcando desde `-460 px` hasta `+460 px` en los ejes X e Y.
- **Bordes:** Los 4 lados dan directamente al abismo sin muros de contención.

### 1.2. Anillos Concéntricos (`ringIndex`)
Cada bloque `(row, col)` pertenece a uno de los 5 anillos concéntricos de la plataforma, calculado mediante:
$$\text{ringIndex} = \min(\text{row}, \text{col}, 9 - \text{row}, 9 - \text{col})$$

| Índice de Anillo (`ringIndex`) | Área de Plataforma Activa | Dimensiones en Píxeles | Bloques en el Anillo | Estado al Final de la Partida |
| :---: | :---: | :---: | :---: | :--- |
| **Anillo 0** (Exterior inicial) | `10x10` (100 bloques) | `920 × 920 px` | 36 bloques | Se desploma en el 1.er colapso |
| **Anillo 1** | `8x8` (64 bloques) | `736 × 736 px` | 28 bloques | Se desploma en el 2.do colapso |
| **Anillo 2** | `6x6` (36 bloques) | `552 × 552 px` | 20 bloques | Se desploma en el 3.er colapso |
| **Anillo 3** | `4x4` (16 bloques) | `368 × 368 px` | 12 bloques | Se desploma en el 4.to colapso |
| **Anillo 4** (Centro final) | **`2x2` (4 bloques)** | **`184 × 184 px`** | **4 bloques** | **Permanente (`MIN_GRID_SIZE: 2`)** |

---

## 2. Ciclo de Reducción Progresiva (Cada 20s + 3s de Alerta)

El mapa se reduce progresivamente mediante una máquina de estados por anillo (`intact` $\to$ `warning` $\to$ `falling` $\to$ `void`):

1. **Fase Estable (`SHRINK_INTERVAL = 20s`):**
   - El temporizador `shrinkTimer` cuenta regresivamente desde `20.0s` hasta `0.0s`.
2. **Fase de Advertencia (`SHRINK_WARNING_TIME = 3s`):**
   - Al llegar `shrinkTimer` a `0`, se activa `warningActive = true` durante `3.0` segundos.
   - Todos los bloques del anillo exterior actual (`ringIndex === currentRing`) cambian a estado `'warning'`, parpadean en rojo intenso con vibración (`shakeX`, `shakeY`), muestran el icono `⚠` y disparan una señal sonora cada segundo (`playRingWarning`) junto al banner central `⚠ ¡ANILLO EXTERIOR EN PELIGRO! (3s)`.
   - Durante estos 3 segundos los bloques aún sostienen físicamente a los vehículos, pero la IA ya los considera zona peligrosa y los evita.
3. **Fase de Desplome (`falling` $\to$ `void`):**
   - Al cumplirse los 3 segundos de parpadeo rojo, `collapseRing(currentRing)` pasa los bloques a `'falling'`, incrementa `currentRing++` y reinicia `shrinkTimer = 20s`.
   - Los bloques caen visualmente hacia el abismo (`fallProgress` de `0` a `1` en ~0.68s) y dejan de ofrecer soporte físico instantáneamente.
   - Una vez que `currentRing === 4` (cuadro central de **2x2 bloques**), no se producen más reducciones.

### Cronograma Exacto de una Partida de 120 Segundos
- `02:00` (`t = 0s`): Inicio en plataforma **10x10**.
- `01:40` (`t = 20s`): Parpadeo rojo del Anillo 0 (3s).
- `01:37` (`t = 23s`): Colapso #1 $\to$ Plataforma se reduce a **8x8**.
- `01:17` (`t = 43s`): Parpadeo rojo del Anillo 1 (3s).
- `01:14` (`t = 46s`): Colapso #2 $\to$ Plataforma se reduce a **6x6**.
- `00:54` (`t = 66s`): Parpadeo rojo del Anillo 2 (3s).
- `00:51` (`t = 69s`): Colapso #3 $\to$ Plataforma se reduce a **4x4**.
- `00:31` (`t = 89s`): Parpadeo rojo del Anillo 3 (3s).
- `00:28` (`t = 92s`): Colapso #4 $\to$ Plataforma alcanza el área mínima final de **2x2** durante los últimos 28 segundos.

---

## 3. Algoritmo de Soporte del Chasis (`Map.checkChassisSupport`)

Para cumplir con la regla de que un vehículo solo es eliminado cuando el **100% de su chasis** cruza el borde hacia el abismo:
1. Se obtienen las 4 esquinas rotadas del vehículo (`corners`) y se generan **9 puntos de muestreo**: las 4 esquinas, los 4 puntos medios de cada lado del chasis y el centro $(x, y)$.
2. Se verifica cuántos de esos 9 puntos están sobre un bloque con estado `'intact'` o `'warning'` (`supportedPoints`), calculando `supportRatio = supportedPoints / 9`.
3. Además, se ejecuta el test analítico `obbOverlapsAABB(corners, activeBounds)` usando el Teorema del Eje Separador (SAT) entre el rectángulo rotado del auto y el cuadrado activo de la plataforma.
4. El vehículo **solo se declara eliminado** cuando `overlapsPlatform === false` y `supportedPoints === 0`.

---

## 4. Inteligencia Artificial de los Bots (`src/ai.js`)

Los bots operan tanto en el modo **Solitario (1 vs 5 Bots)** como rellenando espacios vacíos en **Multijugador Online**. Su controlador (`Bumper.AI.updateBot`) evalúa el entorno en cada fotograma siguiendo una jerarquía estricta de prioridades:

### 4.1. Prioridad #1 Absoluta: Navegación hacia el Centro Seguro
1. **Cálculo de Límites Seguros Anticipados:**
   - El bot consulta `map.getActiveBounds(true)` pasando `excludeWarning = true`. Esto significa que, en cuanto el anillo exterior empieza a parpadear en rojo (3s antes de caer), **los bots ya consideran ese anillo como abismo** y se retiran inmediatamente hacia el anillo interior.
   - Define un radio seguro con margen de seguridad: `safeRadius = Math.max(70, safeBounds.halfSpan - 58)`.
2. **Predicción de Inercia Futura:**
   - Proyecta dónde estará el bot dentro de `0.45` segundos según su velocidad actual:
     $$\text{predX} = x + v_x \cdot 0.45, \quad \text{predY} = y + v_y \cdot 0.45$$
   - Si la posición actual o la posición predicha superan el umbral seguro (`inDangerZone = true`), el bot aborta cualquier persecución o búsqueda de cajas y fija su objetivo en el centro `(0, 0)`.
3. **Maniobras de Salvamento al Borde:**
   - Si su vector de velocidad lo empuja hacia afuera (`x * vx + y * vy > 3500`), activa el **Freno de Mano (`wantHandbrake = true`)**.
   - Si está mirando hacia el abismo en zona de peligro (`Math.abs(angleDiff) > 2.15`) a baja velocidad frontal, mete **Reversa de Emergencia (`throttle = -1`)** invirtiendo el volante para alinear la cola hacia el centro.
   - Si posee **Ancla Pesada** y se desliza rápidamente hacia el borde aún dentro de la plataforma, la activa para frenar en seco (`vx = 0, vy = 0`).
   - Si posee **Turbopropulsor** y ya está mirando hacia el centro (`Math.abs(angleDiff) < 0.45`), lo activa para escapar del borde.

### 4.2. Prioridad #2: Recolección de Cajas y Combate Táctico
Cuando el bot se encuentra seguro dentro de `safeRadius`:
1. **Movimiento Orbital en el Centro:** Para evitar que los bots se detengan o se apilen en el punto `(0, 0)`, su punto de referencia central describe una órbita suave (`centerTargetX`, `centerTargetY`) desfasada según el índice del bot (`botIndex`).
2. **Recolección de Cajas de Habilidades:**
   - Si su ranura de habilidad está vacía (`!bot.ability`), busca la caja más cercana que esté dentro de `safeRadius * 0.92` a menos de `340 px`.
   - Los bots que conducen el **Buggy (`light`)** aplican un factor de ponderación `0.55` (frente a `0.85` de otros modelos) para priorizar aún más la recolección rápida de ítems, tal como especifica el GDD.
3. **Selección y Embestida de Rivales:**
   - Evalúa a todos los vehículos vivos que no estén al filo extremo del abismo (`otherMaxCoord <= safeRadius * 1.04`) y elige al objetivo con menor puntuación `score = distancia - other.scrap * 0.65` (priorizando rivales cercanos y con **alto porcentaje de chatarra**).
   - Pondera la coordenada del objetivo con un sesgo hacia el centro (`centerBias` de `0.18` a `0.45`) para embestir sin suicidarse fuera del escenario.
4. **Uso Táctico de Habilidades Ofensivas/Defensivas (`shouldUseAbility`):**
   - **Turbopropulsor:** Lo dispara si tiene a un rival alineado al frente (`dot > 0.88`, distancia entre `70` y `240 px`) y la trayectoria proyectada (`+180 px`) permanece dentro del radio seguro.
   - **Onda de Choque:** La activa cuando hay cualquier rival vivo (no anclado) a menos de `175 px`.
   - **Ancla Pesada:** La activa como contraataque si detecta que un rival a menos de `135 px` se aproxima hacia él a alta velocidad (`otherSpeed > 240` y velocidad de aproximación `> 200 px/s`).
   - **Mancha de Aceite:** La suelta cuando detecta un rival a menos de `210 px`.
