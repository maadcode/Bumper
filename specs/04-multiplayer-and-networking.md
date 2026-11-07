# Especificación 04: Arquitectura Multijugador, Matchmaking y Resiliencia (`specs/04-multiplayer-and-networking.md`)

> **Módulos Asociados:** `src/network.js`, `server.js`, `src/game.js`

---

## 1. Arquitectura de Red de Triple Transporte

Para garantizar que el modo **Multijugador (Online)** funcione en cualquier entorno (misma computadora entre pestañas, red local LAN o internet global) sin configuración manual por parte del usuario, `BumperNetwork` (`src/network.js`) emite y recibe paquetes simultáneamente a través de **3 canales de transporte** con deduplicación por `msgId`:

| Canal de Transporte | Alcance | Implementación Técnica | Función Principal |
| :--- | :--- | :--- | :--- |
| **1. `BroadcastChannel`** | Misma PC (Multi-pestaña) | Canal nativo `bumper_online_arena_v1` | Latencia `0 ms` para pruebas y juego multijugador entre pestañas o ventanas del mismo navegador. |
| **2. `WebSocket` (RFC 6455)** | Red Local (LAN) / Servidor | `server.js` (Node.js nativo sin dependencias) | Sincronización de baja latencia entre distintos navegadores o dispositivos en la misma red y caché de estado de sala (`roomStateCache`). |
| **3. `WebRTC DataChannel`** | Internet Global (P2P) | `PeerJS` (`GLOBAL_LOBBY_HOST_ID = 'bumper-arena-global-lobby-v1'`) con servidores STUN de Google | Conexión P2P directa a través de internet; si el ID de Host global está libre, el primer jugador actúa como *Relay/Host P2P* y los demás se conectan como clientes. |

---

## 2. Flujo de Matchmaking (Regla de los 10 Segundos + Relleno con Bots)

1. **Inicio de Búsqueda (`startMatchmaking`):**
   - El jugador ingresa a `#screen-matchmaking` con su `nickname` y `modelId` seleccionado.
   - Se inicia un temporizador de `timeoutSeconds = 10.0` segundos (`MATCHMAKING_TIMEOUT`) y se emiten latidos `LOBBY_HEARTBEAT` cada `350 ms`.
2. **Elección Determinista del Host de Sala (`recomputeHost`):**
   - Todos los jugadores humanos que se unen a la sala se ordenan por su marca de tiempo de ingreso (`joinedAt`) y, en caso de empate, lexicográficamente por su `peerId`.
   - El jugador en la posición `[0]` es designado como **Host** (`isHost = true`) y define el identificador de sala `roomId = 'room_' + hostId`.
3. **Condiciones de Arranque de la Partida:**
   - **Sala Llena (`6/6` humanos):** En cuanto `lobbyPlayers.length >= 6`, el Host inicia la partida inmediatamente (`filledWithBots = false`).
   - **Tiempo Límite Alcanzado (`10.0s`):** Si transcurren los 10 segundos y hay menos de 6 jugadores humanos, `finishMatchmakingAsHost(true)` rellena automáticamente los espacios vacíos con Bots (`bot_online_X`) asignándoles nombres únicos de `BOT_NAMES` y modelos balanceados hasta completar exactamente **6 competidores**.
   - **Inicio Rápido Manual:** El jugador también dispone del botón `#btn-force-start-mm` (*"⚡ Iniciar Ya (Rellenar con Bots)"*) para disparar `forceStartNow()` antes de que se cumplan los 10 segundos.

---

## 3. Protocolo de Mensajes en Tiempo Real

Todos los paquetes JSON incluyen `{ type, senderId, msgId, ... }`:

| Tipo de Mensaje (`type`) | Emisor $\to$ Receptor | Contenido (`Payload`) | Propósito |
| :--- | :--- | :--- | :--- |
| `LOBBY_JOIN` / `LOBBY_HEARTBEAT` | Todos $\leftrightarrow$ Todos | `{ peer: { id, name, modelId, joinedAt }, hostId, elapsedTime }` | Descubrimiento de jugadores en sala de espera y sincronización del reloj de 10s. |
| `LOBBY_LEAVE` | Cliente $\to$ Todos | `{ peerId }` | Notifica que un jugador canceló la búsqueda y libera su ranura en el matchmaking. |
| `MATCH_START` | Host $\to$ Clientes | `{ roomId, hostId, roster, filledWithBots }` | Inicia la partida con la lista definitiva de 6 vehículos (humanos + bots). |
| `PLAYER_INPUT` | Cliente $\to$ Host | `{ roomId, peerId, input: { throttle, steer, handbrake, useAbility } }` | Envía el estado de teclado del jugador remoto al Host autoritativo en cada frame. |
| `WORLD_STATE` | Host $\to$ Clientes | `{ roomId, state: { matchTimeRemaining, map, vehicles } }` | Estado autoritativo completo del mapa, cajas, charcos y los 6 vehículos. |
| `GAME_EVENT` | Host $\to$ Clientes | `{ roomId, event: { kind: 'ELIMINATED' \| 'RING_WARNING' \| 'RING_COLLAPSE', ... } }` | Dispara efectos audiovisuales inmediatos, anuncios de anillo y mensajes del *Kill Feed*. |
| `REJOIN_REQUEST` | Cliente $\to$ Host / Servidor | `{ roomId, peerId }` | Solicita el último `WORLD_STATE` tras recargar la página (`F5`) o reconectar el WebSocket. |

---

## 4. Sincronización, Persistencia ante Recargas (`F5`) y Migración de Host (*Failover*)

### 4.1. Interpolación en Clientes (`applyAuthoritativeWorldState`)
- Para evitar tirones visuales en los clientes remotos al recibir `WORLD_STATE`, las coordenadas $(x, y)$ de cada vehículo se interpolan suavemente con factor `0.55` por actualización:
  $$x_{\text{local}} \leftarrow x_{\text{local}} + (x_{\text{remoto}} - x_{\text{local}}) \times 0.55$$
- Si la discrepancia supera `120 px` (o al restaurar sesión tras recargar), se aplica un ajuste directo (*snap*).

### 4.2. Comportamiento de Jugadores Desconectados Temporalmente
- Si un jugador humano remoto deja de enviar `PLAYER_INPUT` durante más de `450 ms` (por ejemplo, mientras recarga la página), el Host pone sus controles en neutro (`throttle = 0, steer = 0, handbrake = false`), pero **su vehículo permanece físicamente sobre la plataforma**.
- Esto permite que los demás jugadores o los bots puedan seguir chocándolo o empujándolo al vacío de forma realista.

### 4.3. Migración Automática de Host (*Failover* en `< 420 ms`)
- En cada fotograma de una partida online, los clientes ejecutan `Network.checkHostAlive(dt)`.
- Si transcurren más de **420 ms** sin recibir un paquete `WORLD_STATE` del Host actual, el cliente asume instantáneamente el rol de Host (`this.isHost = true`), tomando el control de las físicas, del temporizador de reducción del mapa y de la IA de los bots sin interrumpir la partida.
- **Resolución de *Split-Brain* (Dos Hosts Simultáneos):** Si el antiguo Host vuelve a conectarse y ambos emiten `WORLD_STATE`, el protocolo resuelve el conflicto de forma determinista conservando como único Host a quien tenga la partida más avanzada (`menor matchTimeRemaining`) o, a igual tiempo ($\Delta \le 0.25\text{s}$), el `peerId` lexicográficamente menor.

### 4.4. Persistencia de Sesión ante Recargas (`F5`)
1. `BumperNetwork` almacena el `bumper_peer_id` en `sessionStorage` para que la pestaña conserve la propiedad de su vehículo al recargar.
2. `BumperGame` guarda una instantánea completa (`bumper_active_match_v1`) cada `0.4s` y en el evento `beforeunload`.
3. Al recargar la página (`F5`), `tryRestoreActiveMatchSession()` reconstruye el mapa y los 6 vehículos sin pasar por el Lobby, envía `REJOIN_REQUEST` al Host (o recupera la caché `roomStateCache` del servidor WebSocket `server.js`) y continúa la partida exactamente donde iba (o muestra la pantalla de fin si el vehículo fue eliminado durante la recarga).
