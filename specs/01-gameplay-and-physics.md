# Especificación 01: Mecánicas de Juego, Controles y Motor de Físicas (`specs/01-gameplay-and-physics.md`)

> **Módulos Asociados:** `src/vehicle.js`, `src/physics.js`, `src/game.js`, `src/config.js`

---

## 1. Bucle de Simulación y Reglas de Partida

### 1.1. Parámetros Generales de Ronda
- **Competidores simultáneos (`TOTAL_VEHICLES`):** `6` vehículos por partida.
- **Duración máxima (`MATCH_MAX_DURATION`):** `120` segundos (2 minutos).
- **Cuenta regresiva inicial (`countdownTimer`):** `3.0` segundos antes de habilitar el movimiento (`3` -> `2` -> `1` -> `¡A CHOCAR!`).
- **Disposición inicial (Spawn):** Los 6 vehículos aparecen distribuidos uniformemente en un círculo de radio `spawnRadius = 255 px` alrededor del centro `(0, 0)`, orientados directamente hacia el centro de la arena (`angle = angleFromCenter + Math.PI`).

### 1.2. Paso de Tiempo (`dt`) y Ejecución en Segundo Plano
- El bucle principal se ejecuta mediante `requestAnimationFrame` calculando `dt` en segundos, acotado a `[0.001, 0.05]` segundos para evitar saltos físicos ante caídas de *frames*.
- **Protección contra pestaña oculta:** Un `setInterval` de `33ms` (~30 FPS) verifica `if (document.hidden && this.state !== 'lobby')` y ejecuta `stepSimulation()`, garantizando que la simulación del Host nunca se congele si el jugador minimiza o cambia de pestaña.

---

## 2. Sistema de Control Tipo "Tanque / Arcade"

El control es relativo a la orientación actual del vehículo (`this.angle` en radianes, donde `0` apunta a la derecha) e independiente de la cámara:

| Acción | Teclas Asignadas | Estado en `vehicle.input` | Comportamiento Físico |
| :--- | :--- | :--- | :--- |
| **Acelerar** | `W` o `Flecha Arriba` (`ArrowUp`) | `throttle = +1` | Incrementa la velocidad frontal (`forwardSpeed += acceleration * dt`). |
| **Frenar / Reversa** | `S` o `Flecha Abajo` (`ArrowDown`) | `throttle = -1` | Si avanza (`forwardSpeed > 15`), aplica potencia de frenado (`brakePower * dt`). Si ya frenó, acelera en reversa (`acceleration * 0.72 * dt`) hasta `-reverseMaxSpeed`. |
| **Girar Izquierda** | `A` o `Flecha Izquierda` (`ArrowLeft`) | `steer = -1` | Gira en sentido antihorario **solo si el vehículo está en movimiento** (`totalSpeed > 12`). |
| **Girar Derecha** | `D` o `Flecha Derecha` (`ArrowRight`) | `steer = +1` | Gira en sentido horario **solo si el vehículo está en movimiento** (`totalSpeed > 12`). |
| **Freno de Mano / Drift** | `Barra Espaciadora` (`Space`) | `handbrake = true` | **Modo Dual:** Derrape cerrado si se mantiene el acelerador; freno de emergencia en seco si se suelta el acelerador. |
| **Activar Habilidad** | `E`, `ShiftLeft` o `ShiftRight` | `useAbility = true` | Consume y ejecuta instantáneamente la habilidad almacenada en la ranura única. |

### 2.1. Ley de Giro en Movimiento
El vehículo **no puede rotar sobre su propio eje estando detenido**:
1. Umbral mínimo de velocidad para girar: `minSpeedToTurn = 12` px/s.
2. Factor de progresividad al arrancar:
   $$\text{movementFactor} = \min\left(1.0, \frac{\text{totalSpeed} - 12}{75}\right)$$
3. Inversión automática en reversa: Si `forwardSpeed < -20`, el sentido de giro se invierte (`reverseDir = -1`).
4. Velocidad angular aplicada:
   $$\Delta \theta = \text{steer} \times (\text{turnSpeed} \times \text{movementFactor} \times \text{reverseDir}) \times \Delta t$$

### 2.2. Mecánica Dual de Freno de Mano / Derrape (`Barra Espaciadora`)
1. **Derrape Ofensivo / Evasivo (`handbrake === true` y `throttle > 0`):**
   - Multiplica la velocidad de giro por `phys.driftTurnMultiplier` (`1.55x` a `1.72x` según el auto).
   - Conserva el impulso lineal (`lateralSpeed` se atenúa suavemente con `phys.driftGrip`) y transfiere progresivamente la magnitud de la velocidad total hacia el nuevo vector frontal (`driftRedirect`), permitiendo girar cerradamente sin perder velocidad.
   - Genera huellas de neumáticos (`skidMarks`), chispas naranjas y sonido de chirrido si `totalSpeed > 95`.
2. **Frenado de Emergencia al Borde (`handbrake === true` y `throttle <= 0`):**
   - Cuando un vehículo falla una embestida cerca del abismo y suelta el acelerador mientras presiona `Espacio`, tanto `forwardSpeed` como `lateralSpeed` se multiplican por `0.91^(dt * 60)`, clavando los frenos para evitar caer por su propia inercia.

---

## 3. Física de Inercia y Medidor de Chatarra (0% – 200%)

### 3.1. Descomposición Vectorial de la Inercia
En cada fotograma, el vector de velocidad global $(v_x, v_y)$ se proyecta sobre los ejes locales del vehículo:
- Vector frontal: $\vec{F} = (\cos\theta, \sin\theta)$
- Vector lateral derecho: $\vec{R} = (-\sin\theta, \cos\theta)$
- Velocidad frontal: $v_{\text{fwd}} = \vec{v} \cdot \vec{F}$
- Velocidad lateral (deslizamiento): $v_{\text{lat}} = \vec{v} \cdot \vec{R}$

Los vehículos nunca se detienen instantáneamente:
- Cuando `throttle === 0`, la velocidad frontal se reduce gradualmente por resistencia aerodinámica/rodadura: $v_{\text{fwd}} \leftarrow v_{\text{fwd}} \times \text{linearDrag}^{(\Delta t \cdot 60)}$ (donde `linearDrag` está entre `0.982` y `0.986`).
- Si un choque o el *Turbopropulsor* hacen que el vehículo supere su velocidad punta (`maxSpeed`), el exceso se amortigua suavemente con factor `0.92^(dt * 60)` sin cortar de golpe el impulso recibido.

### 3.2. Efectos Físicos del Medidor de Chatarra (`scrap`: `0%` a `200%`)
El Medidor de Chatarra sustituye a la barra de salud y altera dos propiedades físicas clave:

1. **Pérdida de Tracción Lateral (`scrapTractionPenalty`):**
   $$\text{scrapTractionPenalty} = \left(\frac{\text{scrap}}{200}\right) \times 0.45$$
   A mayor porcentaje de chatarra, el amortiguador lateral se aproxima a `0.975`, haciendo que el vehículo patine lateralmente durante más tiempo tras recibir un golpe o tomar una curva.

2. **Multiplicador de Vulnerabilidad al Empuje (`getKnockbackVulnerability`):**
   $$\text{Vulnerabilidad} = \left(1.0 + \frac{\text{scrap}}{100} \times 1.25\right) \times \text{knockbackResist}$$
   - A **0% de chatarra:** factor base `1.0x` (modulado por `knockbackResist` del modelo).
   - A **100% de chatarra:** factor `2.25x`.
   - A **200% de chatarra (Máximo):** factor `3.50x`.

---

## 4. Detección y Resolución de Colisiones (SAT OBB)

### 4.1. Detección Exacta con Cajas Orientadas (OBB)
Cada vehículo se modela como una caja orientada (*Oriented Bounding Box*) de dimensiones `length` $\times$ `width` rotada según su ángulo $\theta$.
- `Physics.testOBBCollision(v1, v2)` proyecta las 4 esquinas de ambos vehículos sobre los 4 ejes normales ($\vec{F}_1, \vec{R}_1, \vec{F}_2, \vec{R}_2$) aplicando el **Teorema del Eje Separador (SAT)**.
- Si hay intersección en los 4 ejes, devuelve el vector normal de colisión $(n_x, n_y)$ de `v1` hacia `v2` y la profundidad de penetración (`overlap`).
- La separación posicional reparte el desplazamiento en proporción inversa a las masas de los vehículos (o mueve únicamente al vehículo no anclado si el otro tiene *Ancla Pesada* activa).

### 4.2. Cálculo de Impacto, Daño de Chatarra y Lanzamiento
En un choque estándar entre `v1` y `v2`:
1. **Fuerza bruta de embestida (`rawImpact`):**
   $$\text{rawImpact}_1 = \left(\max(\text{approach}_1, 0.65 \cdot \|\vec{v}_1\|) + 75\right) \times \text{mass}_1 \times \text{atkMult}_1$$
   Donde $\text{atkMult}_1 = \text{pushBonus} \times (\text{turboTimer} > 0 \ ? \ 2.0 : 1.0)$.
2. **Incremento del Medidor de Chatarra:**
   $$\Delta \text{scrap}_2 = \max\left(2, \text{round}\left(\frac{\text{rawImpact}_1}{52} \times (\text{turbo}_1 \ ? \ 1.25 : 1.0)\right)\right)$$
   *(Si el vehículo no estaba embistiendo activamente hacia la normal de impacto, el daño se reduce al 50%).*
   El daño de chatarra se aplica **antes** de calcular el impulso de salida, de modo que el nuevo porcentaje ya amplifica el lanzamiento.
3. **Impulso de lanzamiento (`push`):**
   $$\text{push}_{1 \to 2} = \left(\frac{\text{rawImpact}_1}{\text{mass}_2}\right) \times 0.62 \times \text{Vulnerabilidad}_2$$
   $$\vec{v}_2' = 0.45 \cdot \vec{v}_2 + \vec{n} \cdot \text{push}_{1 \to 2}$$

---

## 5. Eliminación, Atribución de Kills y Condiciones de Fin de Partida

### 5.1. Regla del 100% del Chasis Fuera de la Plataforma
Un vehículo **no** es eliminado por asomar medio auto fuera del borde:
- Mientras al menos una fracción de su OBB se solape con el área activa de la plataforma (`support.isEliminated === false`), el auto sigue vivo y muestra la alerta flotante `¡BORDE!` si su soporte baja del `78%`.
- En el instante en que el **100% del chasis** cruza al vacío (`overlapsPlatform === false` y `supportedPoints === 0`), `Physics.eliminateVehicle()` lo marca como `eliminated = true` y le asigna su puesto (`eliminationOrder = aliveBefore`, desde `#6` hasta `#2`).

### 5.2. Ventana de Atribución de Kill (`KILL_CREDIT_TIMEOUT = 6.0s`)
- Cada vez que un vehículo `A` golpea a un vehículo `B` (por colisión directa, *Ancla Pesada*, *Onda de Choque* o *Mancha de Aceite*), `B` registra:
  - `B.lastAttackerId = A.id`
  - `B.lastHitTimer = 6.0` segundos (va descontándose con `dt`).
- Si `B` cae al vacío mientras `lastHitTimer > 0`, `A` recibe `+1 Kill` (`A.kills += 1`) y el *Kill Feed* anuncia: `"A empujó al vacío a B"`.
- Si `lastHitTimer === 0`, se considera caída por fallo propio de inercia: `"B cayó solo al abismo"`.

### 5.3. Condiciones de Fin de Ronda y Desempate
1. **Eliminación del Jugador Local:** Si el vehículo del jugador humano cae al vacío, la partida local pasa al estado `ending` (1.05s de transición) y muestra la Pantalla de Fin con su puesto exacto (`Eliminado (Puesto #X de 6)`).
2. **Victoria por *Last Man Standing*:** Cuando solo queda `1` vehículo vivo en la plataforma (`alive.length <= 1`), se le asigna `eliminationOrder = 1` y finaliza la ronda con `"¡Victoria!"`.
3. **Fin por Límite de Tiempo (120s):** Si el reloj llega a `00:00` con más de 1 vehículo en la plataforma, `resolveTimeLimitEnd()` ordena a los supervivientes por:
   - **Menor porcentaje de Chatarra** (`a.scrap - b.scrap`).
   - En caso de empate en Chatarra, **mayor cantidad de Kills** (`b.kills - a.kills`).
