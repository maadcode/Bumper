/**
 * BUMPER - Sistema de Matchmaking y Sincronización Multijugador en Tiempo Real
 * Soporta 3 capas simultáneas de transporte:
 * 1) Internet Global P2P (WebRTC DataChannels + STUN de Google vía PeerJS) -> Jugar por Internet entre distintas casas/redes sin configurar servidores.
 * 2) Servidor WebSocket (server.js) -> Jugar a través de un servidor alojado en la nube (Render/Railway/Glitch/ngrok) o Red Local.
 * 3) BroadcastChannel -> Jugar entre pestañas o ventanas en la misma PC incluso sin conexión a Internet.
 * Si el matchmaking tarda más de 10 segundos, los espacios vacíos se rellenan con Bots.
 */
window.Bumper = window.Bumper || {};

const GLOBAL_LOBBY_HOST_ID = 'bumper-arena-global-lobby-v1';

class BumperNetwork {
  constructor() {
    this.channel = null;
    this.ws = null;
    this.wsConnected = false;

    // Estado WebRTC P2P por Internet
    this.peer = null;
    this.p2pConnections = new Map(); // peerId -> DataConnection
    this.p2pConnected = false;
    this.p2pStatusText = 'Conectando a sala global...';

    this.localPeerId = 'peer_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    this.joinedAt = 0;

    this.inMatchmaking = false;
    this.inOnlineMatch = false;
    this.isHost = true;
    this.hostId = this.localPeerId;
    this.roomId = null;

    this.elapsedTime = 0;
    this.timeoutSeconds = window.Bumper.Config.MATCHMAKING_TIMEOUT; // 10 segundos
    this.lobbyPlayers = [];

    this.onUpdateCallback = null;
    this.onCompleteCallback = null;
    this.onRemoteInputCallback = null;
    this.onWorldStateCallback = null;
    this.onGameEventCallback = null;

    this.announceInterval = null;
    this.recentMsgIds = new Set();

    this.initTransports();
  }

  initTransports() {
    // 1. BroadcastChannel (instantáneo en la misma PC)
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel('bumper_online_arena_v1');
        this.channel.onmessage = (event) => this.onRawMessage(event.data);
      } catch (e) {
        this.channel = null;
      }
    }

    // 2. WebSocket (si se sirve desde server.js en local o en un servidor en la nube)
    if (typeof WebSocket !== 'undefined' && window.location && window.location.protocol.startsWith('http')) {
      this.connectWebSocket();
    }
  }

  connectWebSocket() {
    try {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}`;
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => {
        this.wsConnected = true;
      };

      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          this.onRawMessage(data);
        } catch (e) {}
      };

      this.ws.onclose = () => {
        this.wsConnected = false;
      };

      this.ws.onerror = () => {
        this.wsConnected = false;
      };
    } catch (e) {
      this.wsConnected = false;
    }
  }

  // 3. WebRTC P2P Global por Internet (con servidores STUN públicos para atravesar routers/NAT)
  initInternetP2P() {
    this.cleanupP2P();

    if (typeof window.Peer === 'undefined') {
      this.p2pStatusText = this.wsConnected
        ? '🌐 Servidor WebSocket Activo'
        : '💻 Modo Local (Multi-Ventana)';
      return;
    }

    this.p2pStatusText = '🌍 Conectando a Lobby Global por Internet...';

    const iceConfig = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' }
      ]
    };

    try {
      // Intentar abrir la sala global en Internet como Host
      const hostPeer = new window.Peer(GLOBAL_LOBBY_HOST_ID, { config: iceConfig });
      this.peer = hostPeer;

      hostPeer.on('open', () => {
        if (!this.inMatchmaking) return;
        this.p2pConnected = true;
        this.p2pStatusText = '🌍 Sala Global en Internet Activa (Host P2P)';
        if (this.onUpdateCallback) this.onUpdateCallback(this.getStatusSnapshot());
      });

      hostPeer.on('connection', (conn) => {
        this.setupDataConnection(conn, true);
      });

      hostPeer.on('error', (err) => {
        // Si el ID de la sala global ya está ocupado, significa que OTRO jugador en Internet
        // ya está buscando partida ahora mismo -> ¡Nos conectamos a su sala como Cliente!
        if (err && err.type === 'unavailable-id') {
          this.connectAsInternetClient(iceConfig);
        } else {
          this.p2pStatusText = this.wsConnected
            ? '🌐 Conectado vía Servidor WebSocket'
            : '💻 Red Local / Multi-Ventana Activa';
          if (this.onUpdateCallback) this.onUpdateCallback(this.getStatusSnapshot());
        }
      });
    } catch (e) {
      this.p2pStatusText = '💻 Red Local / Multi-Ventana Activa';
    }
  }

  connectAsInternetClient(iceConfig) {
    try {
      if (this.peer) {
        try { this.peer.destroy(); } catch (e) {}
      }

      const clientPeer = new window.Peer(this.localPeerId, { config: iceConfig });
      this.peer = clientPeer;

      clientPeer.on('open', () => {
        if (!this.inMatchmaking) return;
        this.p2pStatusText = '🌍 Uniendo a Sala en Internet...';
        const conn = clientPeer.connect(GLOBAL_LOBBY_HOST_ID, { reliable: true });
        this.setupDataConnection(conn, false);
      });

      clientPeer.on('error', () => {
        this.p2pStatusText = this.wsConnected
          ? '🌐 Conectado vía Servidor WebSocket'
          : '💻 Red Local / Multi-Ventana Activa';
      });
    } catch (e) {}
  }

  setupDataConnection(conn, isIncomingToHost) {
    conn.on('open', () => {
      this.p2pConnected = true;
      this.p2pConnections.set(conn.peer, conn);
      this.p2pStatusText = `🌍 Conectado por Internet (${this.p2pConnections.size + 1} jugadores P2P)`;

      // Enviar inmediatamente nuestro perfil de jugador al abrir el canal WebRTC
      conn.send({
        type: 'LOBBY_JOIN',
        peer: this.localProfile,
        senderId: this.localPeerId,
        msgId: this.localPeerId + '_init_' + Date.now()
      });

      if (this.onUpdateCallback) this.onUpdateCallback(this.getStatusSnapshot());
    });

    conn.on('data', (data) => {
      // Si somos el Host P2P en Internet y hay más de 2 jugadores conectados, retransmitir a los demás clientes P2P
      if (isIncomingToHost && this.p2pConnections.size > 1) {
        for (const [peerId, otherConn] of this.p2pConnections.entries()) {
          if (peerId !== conn.peer && otherConn.open) {
            try { otherConn.send(data); } catch (e) {}
          }
        }
      }
      this.onRawMessage(data);
    });

    conn.on('close', () => {
      this.p2pConnections.delete(conn.peer);
    });

    conn.on('error', () => {
      this.p2pConnections.delete(conn.peer);
    });
  }

  cleanupP2P() {
    for (const conn of this.p2pConnections.values()) {
      try { conn.close(); } catch (e) {}
    }
    this.p2pConnections.clear();
    if (this.peer) {
      try { this.peer.destroy(); } catch (e) {}
      this.peer = null;
    }
    this.p2pConnected = false;
  }

  onRawMessage(msg) {
    if (!msg || msg.senderId === this.localPeerId) return;

    if (msg.msgId) {
      if (this.recentMsgIds.has(msg.msgId)) return;
      this.recentMsgIds.add(msg.msgId);
      if (this.recentMsgIds.size > 300) {
        const first = this.recentMsgIds.values().next().value;
        this.recentMsgIds.delete(first);
      }
    }

    this.handleMessage(msg);
  }

  startMatchmaking(localPlayerInfo, onUpdate, onComplete) {
    this.inMatchmaking = true;
    this.inOnlineMatch = false;
    this.joinedAt = Date.now();
    this.elapsedTime = 0;
    this.isHost = true;
    this.hostId = this.localPeerId;
    this.roomId = 'room_' + this.localPeerId;

    this.onUpdateCallback = onUpdate;
    this.onCompleteCallback = onComplete;

    this.localProfile = {
      id: this.localPeerId,
      name: localPlayerInfo.name,
      modelId: localPlayerInfo.modelId,
      joinedAt: this.joinedAt
    };

    this.lobbyPlayers = [
      {
        ...this.localProfile,
        isPlayer: true,
        isBot: false,
        isRemoteHuman: false
      }
    ];

    // Iniciar conexión P2P Global por Internet + Broadcast local/WebSocket
    this.initInternetP2P();

    this.broadcast({
      type: 'LOBBY_JOIN',
      peer: this.localProfile
    });

    if (this.announceInterval) clearInterval(this.announceInterval);
    this.announceInterval = setInterval(() => {
      if (!this.inMatchmaking) return;
      this.broadcast({
        type: 'LOBBY_HEARTBEAT',
        peer: this.localProfile,
        hostId: this.hostId,
        elapsedTime: this.elapsedTime
      });
    }, 350);

    if (this.onUpdateCallback) {
      this.onUpdateCallback(this.getStatusSnapshot());
    }
  }

  cancelMatchmaking() {
    this.inMatchmaking = false;
    this.inOnlineMatch = false;
    if (this.announceInterval) {
      clearInterval(this.announceInterval);
      this.announceInterval = null;
    }
    this.broadcast({
      type: 'LOBBY_LEAVE',
      peerId: this.localPeerId
    });
    this.cleanupP2P();
  }

  leaveMatch() {
    this.inMatchmaking = false;
    this.inOnlineMatch = false;
    if (this.announceInterval) {
      clearInterval(this.announceInterval);
      this.announceInterval = null;
    }
    this.cleanupP2P();
  }

  handleMessage(msg) {
    if (msg.type === 'LOBBY_JOIN' || msg.type === 'LOBBY_HEARTBEAT') {
      if (!this.inMatchmaking) return;
      const peer = msg.peer;
      if (!peer || peer.id === this.localPeerId) return;

      const existingIdx = this.lobbyPlayers.findIndex(p => p.id === peer.id);
      if (existingIdx === -1 && this.lobbyPlayers.length < window.Bumper.Config.TOTAL_VEHICLES) {
        this.lobbyPlayers.push({
          id: peer.id,
          name: peer.name,
          modelId: peer.modelId,
          joinedAt: peer.joinedAt || Date.now(),
          isPlayer: false,
          isBot: false,
          isRemoteHuman: true
        });
        window.Bumper.Audio.playPickup();

        if (msg.type === 'LOBBY_JOIN') {
          this.broadcast({
            type: 'LOBBY_HEARTBEAT',
            peer: this.localProfile,
            hostId: this.hostId,
            elapsedTime: this.elapsedTime
          });
        }
      } else if (existingIdx !== -1) {
        this.lobbyPlayers[existingIdx].name = peer.name;
        this.lobbyPlayers[existingIdx].modelId = peer.modelId;
      }

      this.recomputeHost();

      if (!this.isHost && msg.senderId === this.hostId && typeof msg.elapsedTime === 'number') {
        this.elapsedTime = Math.max(this.elapsedTime, msg.elapsedTime);
      }

      if (this.onUpdateCallback) {
        this.onUpdateCallback(this.getStatusSnapshot());
      }
      return;
    }

    if (msg.type === 'LOBBY_LEAVE') {
      if (!this.inMatchmaking) return;
      this.lobbyPlayers = this.lobbyPlayers.filter(p => p.id !== msg.peerId);
      this.recomputeHost();
      if (this.onUpdateCallback) {
        this.onUpdateCallback(this.getStatusSnapshot());
      }
      return;
    }

    if (msg.type === 'MATCH_START') {
      if (!this.inMatchmaking) return;
      const myEntry = msg.roster && msg.roster.find(r => r.id === this.localPeerId);
      if (!myEntry) return;

      this.inMatchmaking = false;
      this.inOnlineMatch = true;
      this.isHost = (msg.hostId === this.localPeerId);
      this.hostId = msg.hostId;
      this.roomId = msg.roomId;

      if (this.announceInterval) {
        clearInterval(this.announceInterval);
        this.announceInterval = null;
      }

      if (this.onUpdateCallback) {
        this.onUpdateCallback({
          ...this.getStatusSnapshot(),
          filledWithBots: msg.filledWithBots,
          ready: true
        });
      }

      if (this.onCompleteCallback) {
        this.onCompleteCallback(msg.roster, msg.filledWithBots, this.isHost);
      }
      return;
    }

    if (!this.inOnlineMatch || (msg.roomId && msg.roomId !== this.roomId)) return;

    if (msg.type === 'PLAYER_INPUT' && this.isHost) {
      if (this.onRemoteInputCallback) {
        this.onRemoteInputCallback(msg.peerId, msg.input);
      }
    } else if (msg.type === 'WORLD_STATE' && !this.isHost) {
      if (this.onWorldStateCallback) {
        this.onWorldStateCallback(msg.state);
      }
    } else if (msg.type === 'GAME_EVENT' && !this.isHost) {
      if (this.onGameEventCallback) {
        this.onGameEventCallback(msg.event);
      }
    }
  }

  recomputeHost() {
    this.lobbyPlayers.sort((a, b) => {
      if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
      return a.id.localeCompare(b.id);
    });
    if (this.lobbyPlayers.length > 0) {
      this.hostId = this.lobbyPlayers[0].id;
      this.isHost = (this.hostId === this.localPeerId);
      this.roomId = 'room_' + this.hostId;
    }
  }

  update(dt) {
    if (!this.inMatchmaking) return;

    this.elapsedTime += dt;

    if (this.isHost) {
      if (this.lobbyPlayers.length >= window.Bumper.Config.TOTAL_VEHICLES) {
        this.finishMatchmakingAsHost(false);
        return;
      }

      if (this.elapsedTime >= this.timeoutSeconds) {
        this.finishMatchmakingAsHost(true);
        return;
      }
    } else if (this.elapsedTime >= this.timeoutSeconds + 1.5) {
      this.isHost = true;
      this.finishMatchmakingAsHost(true);
      return;
    }

    if (this.onUpdateCallback) {
      this.onUpdateCallback(this.getStatusSnapshot());
    }
  }

  forceStartNow() {
    if (!this.inMatchmaking) return;
    this.isHost = true;
    this.hostId = this.localPeerId;
    this.roomId = 'room_' + this.localPeerId;
    const needsBots = this.lobbyPlayers.length < window.Bumper.Config.TOTAL_VEHICLES;
    this.finishMatchmakingAsHost(needsBots);
  }

  finishMatchmakingAsHost(filledWithBots) {
    this.inMatchmaking = false;
    this.inOnlineMatch = true;

    if (this.announceInterval) {
      clearInterval(this.announceInterval);
      this.announceInterval = null;
    }

    const cfg = window.Bumper.Config;
    const usedNames = new Set(this.lobbyPlayers.map(p => p.name));
    const availableBotNames = cfg.BOT_NAMES.filter(n => !usedNames.has(n));
    const modelIds = cfg.VEHICLES.map(v => v.id);

    const finalRoster = this.lobbyPlayers.map(p => ({
      id: p.id,
      name: p.name,
      modelId: p.modelId,
      isBot: false,
      isHuman: true
    }));

    while (finalRoster.length < cfg.TOTAL_VEHICLES) {
      const idx = finalRoster.length;
      const botName = availableBotNames.shift() || `BOT_${idx}`;
      const botModel = modelIds[idx % modelIds.length];
      finalRoster.push({
        id: 'bot_online_' + idx,
        name: botName,
        modelId: botModel,
        isBot: true,
        isHuman: false
      });
    }

    this.broadcast({
      type: 'MATCH_START',
      roomId: this.roomId,
      hostId: this.localPeerId,
      roster: finalRoster,
      filledWithBots
    });

    if (this.onUpdateCallback) {
      this.onUpdateCallback({
        ...this.getStatusSnapshot(),
        players: finalRoster,
        filledWithBots,
        ready: true
      });
    }

    if (this.onCompleteCallback) {
      this.onCompleteCallback(finalRoster, filledWithBots, true);
    }
  }

  sendPlayerInput(input) {
    if (!this.inOnlineMatch || this.isHost) return;
    this.broadcast({
      type: 'PLAYER_INPUT',
      roomId: this.roomId,
      peerId: this.localPeerId,
      input
    });
  }

  sendWorldState(state) {
    if (!this.inOnlineMatch || !this.isHost) return;
    this.broadcast({
      type: 'WORLD_STATE',
      roomId: this.roomId,
      state
    });
  }

  sendGameEvent(event) {
    if (!this.inOnlineMatch || !this.isHost) return;
    this.broadcast({
      type: 'GAME_EVENT',
      roomId: this.roomId,
      event
    });
  }

  getStatusSnapshot() {
    const remaining = Math.max(0, this.timeoutSeconds - this.elapsedTime);
    const humanCount = this.lobbyPlayers.filter(p => !p.isBot).length;
    return {
      elapsed: this.elapsedTime,
      remaining,
      totalSlots: window.Bumper.Config.TOTAL_VEHICLES,
      humanCount,
      isHost: this.isHost,
      wsConnected: this.wsConnected,
      p2pConnected: this.p2pConnected,
      p2pStatusText: this.p2pStatusText,
      players: [...this.lobbyPlayers],
      filledWithBots: false,
      ready: false
    };
  }

  broadcast(payload) {
    const packet = {
      ...payload,
      senderId: this.localPeerId,
      msgId: this.localPeerId + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
    };

    // 1. Canal local entre pestañas/ventanas
    if (this.channel) {
      try {
        this.channel.postMessage(packet);
      } catch (e) {}
    }

    // 2. Servidor WebSocket (LAN o Servidor Cloud)
    if (this.ws && this.wsConnected && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(packet));
      } catch (e) {}
    }

    // 3. Canales WebRTC P2P por Internet
    for (const conn of this.p2pConnections.values()) {
      if (conn && conn.open) {
        try {
          conn.send(packet);
        } catch (e) {}
      }
    }
  }
}

window.Bumper.Network = new BumperNetwork();
