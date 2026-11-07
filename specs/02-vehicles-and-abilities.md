# Especificación 02: Modelos de Vehículos y Cajas de Habilidades (`specs/02-vehicles-and-abilities.md`)

> **Módulos Asociados:** `src/config.js`, `src/vehicle.js`, `src/physics.js`, `src/renderer.js`

---

## 1. Modelos de Vehículos Seleccionables

Antes de iniciar cualquier partida en el Lobby, el jugador puede elegir entre **3 clases de vehículos** con perfiles físicos, dimensiones de colisión y geometría visual diferenciados. Por defecto está seleccionado el índice `1` (**Equilibrado — Muscle Car**).

### 1.1. Tabla Comparativa de Estadísticas y Parámetros Físicos

| Parámetro / Propiedad | 1. Pesado (`heavy`) | 2. Equilibrado (`balanced`) | 3. Ligero (`light`) |
| :--- | :---: | :---: | :---: |
| **Nombre del Modelo** | **Camión Blindado** | **Muscle Car** | **Buggy** |
| **Nombre Clave (`codename`)** | `TITAN-X` | `VORTEX GT` | `SPARK-R` |
| **Categoría** | Pesado | Equilibrado | Ligero |
| **Barra UI: Peso** | `95 / 100` | `68 / 100` | `35 / 100` |
| **Barra UI: Velocidad** | `48 / 100` | `78 / 100` | `92 / 100` |
| **Barra UI: Giro** | `42 / 100` | `70 / 100` | `96 / 100` |
| **Masa Física (`mass`)** | `1.65` | `1.10` | `0.72` |
| **Velocidad Punta (`maxSpeed`)** | `355 px/s` | `445 px/s` | `485 px/s` |
| **Velocidad Reversa (`reverseMaxSpeed`)** | `190 px/s` | `230 px/s` | `265 px/s` |
| **Aceleración (`acceleration`)** | `320 px/s²` | `490 px/s²` | `740 px/s²` |
| **Potencia de Freno (`brakePower`)** | `420 px/s²` | `560 px/s²` | `690 px/s²` |
| **Velocidad de Giro (`turnSpeed`)** | `2.25 rad/s` | `3.15 rad/s` | `4.25 rad/s` |
| **Multiplicador Giro en Drift (`driftTurnMultiplier`)** | `1.55x` | `1.65x` | `1.72x` |
| **Agarre Lateral Base (`lateralGrip`)** | `0.84` | `0.89` | `0.93` |
| **Retención en Drift (`driftGrip`)** | `0.965` | `0.955` | `0.945` |
| **Inercia Lineal (`linearDrag`)** | `0.986` | `0.984` | `0.982` |
| **Bono de Empuje (`pushBonus`)** | `1.28x` | `1.08x` | `0.88x` |
| **Vulnerabilidad Base (`knockbackResist`)** | `0.72x` (Resiste golpes) | `1.00x` (Estándar) | `1.38x` (Vuela fácil) |
| **Dimensiones Chasis (`width` × `length`)** | `44 px` × `68 px` | `38 px` × `60 px` | `34 px` × `52 px` |
| **Color Base en Carrusel** | Ámbar (`#f59e0b`) | Rojo (`#ef4444`) | Cian (`#06b6d4`) |

### 1.2. Identidad Visual Procedural (`BumperRenderer.drawCarModel`)
- **Pesado (Camión Blindado):** 6 ruedas industriales (3 por lado), chasis rectangular blindado, cabina reforzada con visor estrecho azul cian, pala frontal de acero (*bullbar*) en punta y torreta circular superior.
- **Equilibrado (Muscle Car):** 4 ruedas deportivas, carrocería con bordes redondeados, doble franja longitudinal de competición, parabrisas oscuro, toma de aire cromada (*Blower V8*) sobresaliendo del capó y alerón trasero.
- **Ligero (Buggy):** 4 neumáticos todoterreno sobredimensionados y expuestos fuera del chasis, carrocería afilada en forma de diamante y jaula antivuelco tubular (*roll cage*) con barras cruzadas.

### 1.3. Paletas de Identificación en Partida (`PLAYER_PALETTES`)
Durante el combate, a cada uno de los 6 competidores (`i = 0..5`) se le asigna una paleta única para distinguirlos claramente en la arena y en el HUD:
1. **Azul:** `#3b82f6`
2. **Rojo:** `#ef4444`
3. **Verde:** `#10b981`
4. **Ámbar:** `#f59e0b`
5. **Violeta:** `#a855f7`
6. **Magenta:** `#ec4899`

---

## 2. Sistema de Cajas de Habilidades

### 2.1. Reglas de Aparición (Spawning) y Recolección
- **Intervalo de aparición (`CRATE_SPAWN_INTERVAL`):** Cada `4.5` segundos (la primera caja de la partida aparece a los `2.0` segundos).
- **Límite simultáneo (`MAX_CRATES_ON_MAP`):** Máximo `4` cajas activas al mismo tiempo en la plataforma.
- **Selección de bloque seguro:** `Map.spawnRandomCrate()` filtra únicamente bloques en estado `'intact'` (nunca spawnea sobre bloques que están parpadeando en `'warning'` ni en el vacío) y verifica una distancia mínima de `75 px` respecto a otras cajas existentes.
- **Caída al vacío:** Si el bloque bajo una caja colapsa antes de que alguien la recoja, la caja entra en estado `falling = true` y se precipita al abismo.
- **Ranura Única (`v.ability`):** Cada vehículo puede almacenar **como máximo 1 habilidad** a la vez. Si un vehículo ya tiene una habilidad en su ranura (`v.ability !== null`), pasa por encima de las cajas sin recogerlas ni destruirlas.

---

### 2.2. Especificación Detallada de las 4 Habilidades

#### 🚀 1. Turbopropulsor (`turbo`)
- **Rol:** Ofensivo / Movilidad.
- **Duración (`duration`):** `1.0` segundo.
- **Color e Icono:** Azul eléctrico (`#38bdf8`) · `🚀`.
- **Efecto Mecánico:**
  1. Al activarse, aplica un impulso instantáneo hacia el vector frontal del vehículo (`speedBoost = +320 px/s`).
  2. Durante `1.0s`, inyecta aceleración adicional continua (`phys.acceleration * 1.65`), eleva el tope de velocidad máxima en `+280 px/s` y **duplica la fuerza de empuje en caso de choque** (`forceMultiplier = 2.0x`), además de incrementar un `+25%` el daño de chatarra infligido.
  3. Renderiza una llama trasera azul animada y partículas de fuego.

#### 💥 2. Onda de Choque (`shockwave`)
- **Rol:** Defensivo / Área (360°).
- **Duración visual (`duration`):** `0.45` segundos (efecto físico instantáneo al pulsar).
- **Color e Icono:** Amarillo energético (`#facc15`) · `💥`.
- **Efecto Mecánico:**
  1. Libera un pulso radial en **360°** con radio `radius = 225 px` alrededor del vehículo emisor.
  2. Para cada rival dentro del radio (excepto si tiene *Ancla Pesada* activa), calcula un factor de atenuación por distancia:
     $$\text{falloff} = 1.0 - \left(\frac{\text{dist}}{225}\right) \times 0.45$$
  3. Inflige daño al Medidor de Chatarra: $\Delta\text{scrap} = \text{round}(22 \times \text{falloff})$ (entre `+12%` y `+22%`) y registra al emisor como `lastAttackerId`.
  4. Empuja radialmente hacia atrás al objetivo con fuerza:
     $$\text{Force} = \left(\frac{680 \times \text{falloff}}{\text{mass}_{\text{target}}}\right) \times \text{Vulnerabilidad}_{\text{target}} \times 0.72$$

#### ⚓ 3. Ancla Pesada (`anchor`)
- **Rol:** Defensivo / Contraataque.
- **Duración (`duration`):** `1.5` segundos.
- **Color e Icono:** Púrpura (`#a855f7`) · `⚓`.
- **Efecto Mecánico:**
  1. Clava inmediatamente el vehículo al suelo durante `1.5s`, fijando su velocidad lineal y angular a cero (`vx = 0`, `vy = 0`, `angularVelocity = 0`).
  2. Mientras está activo, el vehículo es **absolutamente inamovible**: ignora empujes de colisiones, ondas de choque y manchas de aceite.
  3. **Reflejo Doble (`reflectMultiplier = 2.0x`):** Cualquier rival que choque contra un vehículo anclado sale despedido en dirección opuesta con el **doble de su propia fuerza de embestida**:
     $$v_{\text{rebote}} = \max(195, \|\vec{v}_{\text{agresor}}\|) \times 2.0 \times \min\left(1.8, \sqrt{\text{mass}_{\text{agresor}}}\right) \times (0.85 + 0.35 \cdot \text{Vulnerabilidad}_{\text{agresor}})$$
  4. Además, el agresor recibe daño de chatarra (`14 + (strikerSpeed / 25) * strikerMass`) atribuido al vehículo anclado.

#### 🛢️ 4. Mancha de Aceite (`oil`)
- **Rol:** Trampa / Control de zona.
- **Duración del descontrol (`slipDuration`):** `2.0` segundos.
- **Permanencia del charco en el mapa (`puddleLifetime`):** `14.0` segundos (radio `38 px`).
- **Color e Icono:** Verde esmeralda (`#10b981`) · `🛢️`.
- **Efecto Mecánico:**
  1. Deja caer un charco detrás de la parte trasera del vehículo (`0.65 * length` hacia atrás), con un periodo de gracia de `0.8s` para su propio creador.
  2. El primer vehículo que pise el charco consume la trampa y entra en estado `oilSlipTimer = 2.0s`.
  3. Durante esos **2 segundos**, el vehículo **pierde por completo el control de dirección y aceleración**, deslizándose con fricción casi nula (`0.992^(dt * 60)`) en la línea que llevaba (si iba muy lento, recibe un impulso mínimo de `160 px/s` hacia adelante) mientras su carrocería oscila visualmente.
  4. El creador del charco queda registrado como `lastAttackerId` de la víctima durante `6.0s`, adjudicándose el Kill si la víctima se desliza hasta caer al abismo.
