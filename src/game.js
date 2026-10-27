/**
 * BUMPER - Controlador Principal del Juego, Bucle de Partida, Entradas,
 * Persistencia ante Recargas (F5), Migración Automática de Host y UI
 */
window.Bumper = window.Bumper || {};

const ACTIVE_MATCH_STORAGE_KEY = 'bumper_active_match_v1';

class BumperGame {
  constructor() {
    this.cfg = window.Bumper.Config;
    this.map = new window.Bumper.Map();
    this.particles = new window.Bumper.ParticleSystem();
    this.renderer = null;

    // Estado de selección del jugador en el Lobby
    this.selectedVehicleIndex = 1; // Por defecto: 1 = Equilibrado (Muscle Car)
    this.playerNickname = sessionStorage.getItem('bumper_tab_nick') || localStorage.getItem('bumper_nickname') || 'PILOTO_01';
    this.lastGameMode = 'solo'; // 'solo' | 'online'

    // Estado de partida
    this.state = 'lobby'; // 'lobby' | 'matchmaking' | 'countdown' | 'playing' | 'ending' | 'gameover'
    this.isOnlineMatch = false;
    this.isOnlineHost = true;
    this.currentRoomId = null;
    this.currentRoster = [];

    this.vehicles = [];
    this.playerVehicle = null;
    this.matchTimeRemaining = this.cfg.MATCH_MAX_DURATION; // 120s
    this.countdownTimer = 0;
    this.lastCountdownBeep = -1;
    this.endDelayTimer = 0;
    this.saveSessionAccumulator = 0;

    // Teclas presionadas
    this.keys = {};
    this.pendingUseAbility = false;
    this.previewAngle = -0.35;

    this.initDOM();
    this.bindEvents();
    this.setupNetworkCallbacks();
    this.updateCarouselUI();

    // Si el jugador recargó la página (F5) o tuvo un microcorte en mitad de una partida,
    // restaurar automáticamente su sesión en lugar de sacarlo al lobby
    this.tryRestoreActiveMatchSession();

    this.startMainLoop();
  }

  initDOM() {
    this.arenaCanvas = document.getElementById('arena-canvas');
    this.previewCanvas = document.getElementById('car-preview-canvas');
    this.previewCtx = this.previewCanvas ? this.previewCanvas.getContext('2d') : null;

    this.renderer = new window.Bumper.Renderer(this.arenaCanvas);
    this.renderer.resize();

    this.screens = {
      lobby: document.getElementById('screen-lobby'),
      matchmaking: document.getElementById('screen-matchmaking'),
      hud: document.getElementById('screen-hud'),
      gameover: document.getElementById('screen-gameover')
    };

    this.nicknameInput = document.getElementById('nickname-input');
    if (this.nicknameInput) {
      this.nicknameInput.value = this.playerNickname;
    }

    this.hudElements = {
      timer: document.getElementById('hud-timer'),
      alive: document.getElementById('hud-alive'),
      ringStatus: document.getElementById('hud-ring-status'),
      scrapValue: document.getElementById('hud-scrap-value'),
      scrapBar: document.getElementById('hud-scrap-bar'),
      scrapStatus: document.getElementById('hud-scrap-status'),
      abilityBox: document.getElementById('hud-ability-box'),
      abilityIcon: document.getElementById('hud-ability-icon'),
      abilityName: document.getElementById('hud-ability-name'),
      abilityHint: document.getElementById('hud-ability-hint'),
      rivalsList: document.getElementById('hud-rivals-list'),
      killFeed: document.getElementById('hud-killfeed'),
      centerBanner: document.getElementById('hud-center-banner'),
      driftBadge: document.getElementById('hud-drift-badge')
    };
  }

  setupNetworkCallbacks() {
    const net = window.Bumper.Network;

    // El Host recibe las teclas de los demás jugadores humanos en tiempo real
    net.onRemoteInputCallback = (peerId, input) => {
      if (!this.isOnlineMatch || !this.isOnlineHost) return;
      const remoteCar = this.vehicles.find(v => v.id === peerId);
      if (remoteCar && !remoteCar.eliminated) {
        remoteCar.lastRemoteInputTime = Date.now();
        remoteCar.input.throttle = input.throttle || 0;
        remoteCar.input.steer = input.steer || 0;
        remoteCar.input.handbrake = !!input.handbrake;
        if (input.useAbility) {
          remoteCar.input.useAbility = true;
        }
      }
    };

    // Cuando un jugador vuelve a entrar tras recargar (REJOIN_REQUEST), el Host actual le envía el estado inmediato
    net.onRejoinSyncRequested = () => {
      if (this.isOnlineMatch && this.isOnlineHost) {
        this.broadcastHostWorldState();
      }
    };

    // Los Clientes reciben el estado autoritativo de la partida enviado por el Host
    net.onWorldStateCallback = (state) => {
      if (!this.isOnlineMatch) return;
      this.isOnlineHost = net.isHost;
      if (!this.isOnlineHost) {
        this.applyAuthoritativeWorldState(state, false);
      }
    };

    // Los Clientes reciben eventos (eliminaciones, ondas de choque, avisos de anillo)
    net.onGameEventCallback = (evt) => {
      if (!this.isOnlineMatch || this.isOnlineHost || !evt) return;

      if (evt.kind === 'ELIMINATED') {
        const victim = this.vehicles.find(v => v.id === evt.victimId);
        const killer = evt.killerId ? this.vehicles.find(v => v.id === evt.killerId) : null;
        if (victim && !victim.eliminated) {
          victim.eliminated = true;
          victim.eliminationOrder = evt.eliminationOrder;
          window.Bumper.Audio.playFallElimination();
          this.particles.spawnBurst(victim.x, victim.y, '#ef4444', 28, 220);
          this.particles.spawnFloatingText(victim.x, victim.y, '¡ELIMINADO!', '#ef4444');
          this.addKillFeedMessage(victim, killer);
          this.saveMatchSessionToStorage();
          this.checkMatchEndConditions();
        }
      } else if (evt.kind === 'RING_WARNING') {
        this.map.setRingState(evt.ringIndex, 'warning');
        window.Bumper.Audio.playRingWarning();
        this.showCenterBanner('⚠ ¡ANILLO EXTERIOR EN PELIGRO! (3s)', '#ef4444', 2600);
      } else if (evt.kind === 'RING_COLLAPSE') {
        this.map.collapseRing(evt.ringIndex - 1);
        this.map.currentRing = evt.ringIndex;
        window.Bumper.Audio.playRingCollapse();
        const remainingSide = this.cfg.GRID_SIZE - evt.ringIndex * 2;
        this.renderer.triggerShake(10);
        this.showCenterBanner(`¡PLATAFORMA REDUCIDA A ${remainingSide}x${remainingSide}!`, '#f59e0b', 2000);
      }
    };
  }

  bindEvents() {
    window.addEventListener('resize', () => {
      if (this.renderer) this.renderer.resize();
    });

    window.addEventListener('blur', () => {
      this.keys = {};
    });

    // Guardar instantánea exacta justo antes de recargar la página (F5)
    window.addEventListener('beforeunload', () => {
      if (this.state === 'countdown' || this.state === 'playing' || this.state === 'ending' || this.state === 'gameover') {
        this.saveMatchSessionToStorage();
      }
    });

    // Teclado
    window.addEventListener('keydown', (e) => {
      if (document.activeElement === this.nicknameInput) {
        if (e.key === 'Enter') {
          this.nicknameInput.blur();
        }
        return;
      }

      const code = e.code;
      this.keys[code] = true;

      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
        if (this.state === 'playing' || this.state === 'countdown') {
          e.preventDefault();
        }
      }

      if (this.state === 'lobby') {
        if (code === 'ArrowLeft' || code === 'KeyA') {
          this.changeVehicleSelection(-1);
        } else if (code === 'ArrowRight' || code === 'KeyD') {
          this.changeVehicleSelection(1);
        }
      }

      // Activar habilidad con E o Shift (Izquierdo/Derecho)
      if (this.state === 'playing' && this.playerVehicle && !this.playerVehicle.eliminated) {
        if (code === 'KeyE' || code === 'ShiftLeft' || code === 'ShiftRight') {
          this.playerVehicle.input.useAbility = true;
          this.pendingUseAbility = true;
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    if (this.nicknameInput) {
      this.nicknameInput.addEventListener('input', (e) => {
        const val = e.target.value.trim();
        this.playerNickname = val || 'PILOTO_01';
        sessionStorage.setItem('bumper_tab_nick', this.playerNickname);
        localStorage.setItem('bumper_nickname', this.playerNickname);
      });
    }

    const prevBtn = document.getElementById('btn-prev-car');
    const nextBtn = document.getElementById('btn-next-car');
    if (prevBtn) prevBtn.addEventListener('click', () => this.changeVehicleSelection(-1));
    if (nextBtn) nextBtn.addEventListener('click', () => this.changeVehicleSelection(1));

    document.querySelectorAll('.car-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.getAttribute('data-index'), 10);
        if (!isNaN(idx)) {
          this.selectedVehicleIndex = idx;
          window.Bumper.Audio.playPickup();
          this.updateCarouselUI();
        }
      });
    });

    const btnSolo = document.getElementById('btn-mode-solo');
    const btnOnline = document.getElementById('btn-mode-online');
    if (btnSolo) {
      btnSolo.addEventListener('click', () => {
        window.Bumper.Audio.init();
        this.startMode('solo');
      });
    }
    if (btnOnline) {
      btnOnline.addEventListener('click', () => {
        window.Bumper.Audio.init();
        this.startMode('online');
      });
    }

    const btnForceStartMM = document.getElementById('btn-force-start-mm');
    if (btnForceStartMM) {
      btnForceStartMM.addEventListener('click', () => {
        window.Bumper.Network.forceStartNow();
      });
    }

    const btnCancelMM = document.getElementById('btn-cancel-matchmaking');
    if (btnCancelMM) {
      btnCancelMM.addEventListener('click', () => {
        window.Bumper.Network.cancelMatchmaking();
        this.clearSavedMatchSession();
        this.showScreen('lobby');
        this.state = 'lobby';
      });
    }

    // Botones de Pantalla de Fin (Post-partida)
    const btnPlayAgain = document.getElementById('btn-play-again');
    const btnMainMenu = document.getElementById('btn-main-menu');

    if (btnPlayAgain) {
      btnPlayAgain.addEventListener('click', () => {
        window.Bumper.Audio.init();
        this.clearSavedMatchSession();
        window.Bumper.Network.leaveMatch();
        this.startMode(this.lastGameMode);
      });
    }
    if (btnMainMenu) {
      btnMainMenu.addEventListener('click', () => {
        this.clearSavedMatchSession();
        window.Bumper.Network.leaveMatch();
        this.state = 'lobby';
        this.showScreen('lobby');
      });
    }

    const btnAudio = document.getElementById('btn-toggle-audio');
    if (btnAudio) {
      btnAudio.addEventListener('click', () => {
        const muted = window.Bumper.Audio.toggleMute();
        btnAudio.textContent = muted ? '🔇 Sonido: OFF' : '🔊 Sonido: ON';
      });
    }
  }

  // Guarda el estado actual de la partida en sessionStorage para sobrevivir a F5 / recargas
  saveMatchSessionToStorage() {
    try {
      if (typeof sessionStorage === 'undefined') return;
      const snapshot = {
        savedAt: Date.now(),
        lastGameMode: this.lastGameMode,
        isOnlineMatch: this.isOnlineMatch,
        roomId: this.currentRoomId,
        roster: this.currentRoster,
        worldState: this.serializeWorldState()
      };
      sessionStorage.setItem(ACTIVE_MATCH_STORAGE_KEY, JSON.stringify(snapshot));
    } catch (e) {}
  }

  clearSavedMatchSession() {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(ACTIVE_MATCH_STORAGE_KEY);
      }
    } catch (e) {}
  }

  // Si el usuario recarga la página (F5) estando en una partida, la restaura y reconecta al instante
  tryRestoreActiveMatchSession() {
    try {
      if (typeof sessionStorage === 'undefined') return false;
      const raw = sessionStorage.getItem(ACTIVE_MATCH_STORAGE_KEY);
      if (!raw) return false;

      const saved = JSON.parse(raw);
      if (!saved || !saved.roster || !saved.worldState) return false;

      // Expirar sesiones de hace más de 3 minutos
      if (Date.now() - saved.savedAt > 180000) {
        this.clearSavedMatchSession();
        return false;
      }

      this.lastGameMode = saved.lastGameMode || 'online';
      this.isOnlineMatch = !!saved.isOnlineMatch;
      this.currentRoomId = saved.roomId || ('room_' + window.Bumper.Network.localPeerId);
      this.currentRoster = saved.roster;

      // Reconstruir vehículos y mapa con el roster guardado
      this.launchMatchWithRoster(
        saved.roster,
        this.isOnlineMatch,
        !this.isOnlineMatch, // Si es Online, empezamos como Cliente durante 350ms pidiendo el estado actual al resto
        this.currentRoomId,
        true // Restauración sin cuenta regresiva de 3s
      );

      // Aplicar el último estado conocido y descontar el tiempo transcurrido durante la recarga
      const elapsedReloadSec = Math.max(0, (Date.now() - saved.savedAt) / 1000);
      this.applyAuthoritativeWorldState(saved.worldState, true);
      this.matchTimeRemaining = Math.max(0, this.matchTimeRemaining - elapsedReloadSec);

      // Si es partida Online, reconectar a la sala para recibir la posición real actual
      // (por si otro jugador o bot nos empujó o eliminó mientras recargábamos)
      if (this.isOnlineMatch) {
        window.Bumper.Network.rejoinActiveMatch(this.currentRoomId, this.currentRoster);
      }

      // Si nuestro auto ya había sido eliminado o la partida había terminado, mostrar Pantalla de Fin directamente
      const alive = this.vehicles.filter(v => !v.eliminated);
      if ((this.playerVehicle && this.playerVehicle.eliminated) || alive.length <= 1 || this.matchTimeRemaining <= 0) {
        this.showGameOverScreen();
      } else {
        this.showCenterBanner('🔄 RECONECTADO A LA PARTIDA', '#38bdf8', 1500);
      }

      return true;
    } catch (e) {
      return false;
    }
  }

  changeVehicleSelection(delta) {
    const count = this.cfg.VEHICLES.length;
    this.selectedVehicleIndex = (this.selectedVehicleIndex + delta + count) % count;
    window.Bumper.Audio.playPickup();
    this.updateCarouselUI();
  }

  updateCarouselUI() {
    const car = this.cfg.VEHICLES[this.selectedVehicleIndex];
    if (!car) return;

    const setElText = (id, txt) => {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    setElText('car-category-badge', `CLASE: ${car.category.toUpperCase()}`);
    setElText('car-model-name', car.name);
    setElText('car-codename', car.codename);
    setElText('car-description', car.description);

    const updateBar = (barId, valId, val) => {
      const bar = document.getElementById(barId);
      const label = document.getElementById(valId);
      if (bar) {
        bar.style.width = `${val}%`;
        bar.style.backgroundColor = car.colors.primary;
      }
      if (label) label.textContent = `${val}/100`;
    };

    updateBar('stat-bar-weight', 'stat-val-weight', car.stats.weight);
    updateBar('stat-bar-speed', 'stat-val-speed', car.stats.speed);
    updateBar('stat-bar-handling', 'stat-val-handling', car.stats.handling);

    document.querySelectorAll('.car-tab-btn').forEach((btn) => {
      const idx = parseInt(btn.getAttribute('data-index'), 10);
      btn.classList.toggle('active', idx === this.selectedVehicleIndex);
    });
  }

  renderCarPreview(dt) {
    if (!this.previewCtx || !this.previewCanvas) return;
    const ctx = this.previewCtx;
    const w = this.previewCanvas.width;
    const h = this.previewCanvas.height;
    const car = this.cfg.VEHICLES[this.selectedVehicleIndex];

    this.previewAngle += dt * 0.85;

    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w * 0.5, h * 0.52);

    const grad = ctx.createRadialGradient(0, 0, 10, 0, 0, 72);
    grad.addColorStop(0, car.colors.glow);
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 72, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = car.colors.primary;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, 56, this.previewAngle * 0.5, this.previewAngle * 0.5 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.rotate(this.previewAngle);
    ctx.scale(1.38, 1.38);
    window.Bumper.Renderer.drawCarModel(
      ctx,
      car.id,
      car.physics.length,
      car.physics.width,
      car.colors,
      false
    );
    ctx.restore();
  }

  showScreen(screenName) {
    Object.keys(this.screens).forEach((key) => {
      if (this.screens[key]) {
        this.screens[key].classList.toggle('hidden', key !== screenName);
      }
    });
  }

  startMode(mode) {
    this.lastGameMode = mode;
    const rawNick = this.nicknameInput ? this.nicknameInput.value.trim() : '';
    this.playerNickname = (rawNick || 'PILOTO_01').slice(0, 16);
    sessionStorage.setItem('bumper_tab_nick', this.playerNickname);
    localStorage.setItem('bumper_nickname', this.playerNickname);

    const selectedModel = this.cfg.VEHICLES[this.selectedVehicleIndex];

    if (mode === 'solo') {
      this.isOnlineMatch = false;
      this.isOnlineHost = true;
      const roster = this.buildSoloRoster(this.playerNickname, selectedModel.id);
      this.launchMatchWithRoster(roster, false, true, 'solo_room', false);
    } else if (mode === 'online') {
      this.state = 'matchmaking';
      this.showScreen('matchmaking');

      window.Bumper.Network.startMatchmaking(
        { name: this.playerNickname, modelId: selectedModel.id },
        (status) => this.updateMatchmakingUI(status),
        (finalRoster, filledWithBots, isHost, roomId) => {
          const statusMsg = document.getElementById('mm-status-text');
          if (statusMsg) {
            statusMsg.textContent = filledWithBots
              ? '¡Tiempo límite (10s) alcanzado! Rellenando espacios vacíos con Bots...'
              : '¡Sala completa (6/6)! Iniciando combate...';
          }
          setTimeout(() => {
            if (this.state === 'matchmaking') {
              this.launchMatchWithRoster(finalRoster, true, isHost, roomId, false);
            }
          }, 450);
        }
      );
    }
  }

  buildSoloRoster(playerName, playerModelId) {
    const roster = [
      {
        id: window.Bumper.Network.localPeerId,
        name: playerName,
        modelId: playerModelId,
        isPlayer: true,
        isBot: false
      }
    ];

    const shuffledNames = [...this.cfg.BOT_NAMES].sort(() => Math.random() - 0.5);
    const modelIds = this.cfg.VEHICLES.map(v => v.id);

    for (let i = 1; i < this.cfg.TOTAL_VEHICLES; i++) {
      roster.push({
        id: 'bot_' + i,
        name: shuffledNames[i - 1] || `BOT_${i}`,
        modelId: modelIds[(i + this.selectedVehicleIndex) % modelIds.length],
        isPlayer: false,
        isBot: true
      });
    }

    return roster;
  }

  updateMatchmakingUI(status) {
    const timerEl = document.getElementById('mm-timer');
    const netModeEl = document.getElementById('mm-net-mode');
    const barEl = document.getElementById('mm-progress-bar');
    const slotsContainer = document.getElementById('mm-slots-grid');
    const statusText = document.getElementById('mm-status-text');

    if (timerEl) {
      timerEl.textContent = `${status.remaining.toFixed(1)}s`;
    }
    if (netModeEl && status.p2pStatusText) {
      netModeEl.textContent = status.p2pStatusText;
    }
    if (barEl) {
      const pct = Math.min(100, (status.elapsed / this.cfg.MATCHMAKING_TIMEOUT) * 100);
      barEl.style.width = `${pct}%`;
    }
    if (statusText && !status.ready) {
      const humanCount = status.players.filter(p => !p.isBot).length;
      statusText.textContent = `Jugadores reales conectados en sala: ${humanCount}/${status.totalSlots} · Relleno automático con Bots en ${status.remaining.toFixed(1)}s.`;
    }

    if (slotsContainer) {
      slotsContainer.innerHTML = '';
      for (let i = 0; i < status.totalSlots; i++) {
        const p = status.players[i];
        const slotDiv = document.createElement('div');
        slotDiv.className = 'mm-slot ' + (p ? 'occupied' : 'searching');

        if (p) {
          const carModel = this.cfg.VEHICLES.find(v => v.id === p.modelId) || this.cfg.VEHICLES[1];
          const isMe = (p.id === window.Bumper.Network.localPeerId) || p.isPlayer;
          const badge = isMe ? 'TÚ (CONECTADO)' : (p.isBot ? 'BOT IA' : 'JUGADOR ONLINE');
          slotDiv.innerHTML = `
            <div class="mm-slot-badge ${p.isBot ? 'bot' : 'human'}">${badge}</div>
            <div class="mm-slot-name">${p.name}</div>
            <div class="mm-slot-car">${carModel.name} (${carModel.category})</div>
          `;
        } else {
          slotDiv.innerHTML = `
            <div class="mm-slot-spinner"></div>
            <div class="mm-slot-name">Esperando jugador...</div>
            <div class="mm-slot-car">Espacio #${i + 1}</div>
          `;
        }
        slotsContainer.appendChild(slotDiv);
      }
    }
  }

  launchMatchWithRoster(roster, isOnlineMatch = false, isOnlineHost = true, roomId = null, skipCountdown = false) {
    this.isOnlineMatch = isOnlineMatch;
    this.isOnlineHost = isOnlineHost;
    this.currentRoomId = roomId || window.Bumper.Network.roomId || 'room_default';
    this.currentRoster = roster;

    this.map.reset();
    this.particles.reset();
    this.renderer.resize();

    this.vehicles = [];
    this.playerVehicle = null;
    this.matchTimeRemaining = this.cfg.MATCH_MAX_DURATION; // 120 segundos

    const myPeerId = window.Bumper.Network.localPeerId;
    const spawnRadius = 255;

    for (let i = 0; i < roster.length; i++) {
      const entry = roster[i];
      const angleFromCenter = (i / roster.length) * Math.PI * 2 - Math.PI * 0.5;
      const spawnX = Math.cos(angleFromCenter) * spawnRadius;
      const spawnY = Math.sin(angleFromCenter) * spawnRadius;
      const facingCenterAngle = angleFromCenter + Math.PI;

      const isLocalHuman = (entry.id === myPeerId) || (!isOnlineMatch && !!entry.isPlayer);
      const isAIBot = !!entry.isBot;

      const palette = this.cfg.PLAYER_PALETTES[i % this.cfg.PLAYER_PALETTES.length];
      const vehicle = new window.Bumper.Vehicle({
        id: entry.id,
        name: entry.name,
        modelId: entry.modelId,
        isPlayer: isLocalHuman,
        isBot: isAIBot,
        palette,
        x: spawnX,
        y: spawnY,
        angle: facingCenterAngle
      });

      vehicle.isRemoteHuman = !isLocalHuman && !isAIBot;
      vehicle.lastRemoteInputTime = Date.now();
      this.vehicles.push(vehicle);

      if (isLocalHuman) {
        this.playerVehicle = vehicle;
      }
    }

    if (!this.playerVehicle && this.vehicles.length > 0) {
      this.playerVehicle = this.vehicles[0];
      this.playerVehicle.isPlayer = true;
    }

    if (this.hudElements.killFeed) {
      this.hudElements.killFeed.innerHTML = '';
    }

    this.showScreen('hud');

    if (skipCountdown) {
      this.state = 'playing';
      this.countdownTimer = 0;
    } else {
      this.state = 'countdown';
      this.countdownTimer = 3.0;
      this.lastCountdownBeep = 4;
      this.showCenterBanner('3', '#38bdf8');
      window.Bumper.Audio.playCountdownBeep(false);
    }

    this.saveMatchSessionToStorage();
    this.updateHUD();
  }

  showCenterBanner(text, color = '#ffffff', autoHideMs = 0) {
    const el = this.hudElements.centerBanner;
    if (!el) return;
    el.textContent = text;
    el.style.color = color;
    el.classList.remove('hidden');

    if (this.bannerTimeout) clearTimeout(this.bannerTimeout);
    if (autoHideMs > 0) {
      this.bannerTimeout = setTimeout(() => {
        el.classList.add('hidden');
      }, autoHideMs);
    }
  }

  addKillFeedMessage(victim, killer) {
    const container = this.hudElements.killFeed;
    if (!container) return;

    const item = document.createElement('div');
    item.className = 'killfeed-item';
    if (killer) {
      item.innerHTML = `<span class="kf-killer">${killer.name}</span> empujó al vacío a <span class="kf-victim">${victim.name}</span>`;
    } else {
      item.innerHTML = `<span class="kf-victim">${victim.name}</span> cayó solo al abismo`;
    }

    container.prepend(item);
    setTimeout(() => {
      if (item.parentNode) item.remove();
    }, 4500);
  }

  processPlayerInput() {
    if (!this.playerVehicle || this.playerVehicle.eliminated) return;

    const up = this.keys['KeyW'] || this.keys['ArrowUp'];
    const down = this.keys['KeyS'] || this.keys['ArrowDown'];
    const left = this.keys['KeyA'] || this.keys['ArrowLeft'];
    const right = this.keys['KeyD'] || this.keys['ArrowRight'];
    const space = this.keys['Space'];

    let throttle = 0;
    if (up) throttle += 1;
    if (down) throttle -= 1;

    let steer = 0;
    if (left) steer -= 1;
    if (right) steer += 1;

    this.playerVehicle.input.throttle = throttle;
    this.playerVehicle.input.steer = steer;
    this.playerVehicle.input.handbrake = !!space;

    if (this.isOnlineMatch && !this.isOnlineHost) {
      window.Bumper.Network.sendPlayerInput({
        throttle,
        steer,
        handbrake: !!space,
        useAbility: this.pendingUseAbility
      });
      this.pendingUseAbility = false;
    }
  }

  serializeWorldState() {
    return {
      matchTimeRemaining: this.matchTimeRemaining,
      map: {
        currentRing: this.map.currentRing,
        shrinkTimer: this.map.shrinkTimer,
        warningActive: this.map.warningActive,
        warningTimer: this.map.warningTimer,
        crates: this.map.crates.map(c => ({
          id: c.id,
          x: Math.round(c.x),
          y: Math.round(c.y),
          abilityType: c.abilityType,
          bobPhase: c.bobPhase,
          falling: c.falling,
          fallProgress: c.fallProgress
        })),
        oilPuddles: this.map.oilPuddles.map(p => ({
          id: p.id,
          x: Math.round(p.x),
          y: Math.round(p.y),
          radius: p.radius,
          ownerId: p.ownerId,
          lifetime: p.lifetime,
          maxLifetime: p.maxLifetime,
          seed: p.seed
        }))
      },
      vehicles: this.vehicles.map(v => ({
        id: v.id,
        x: v.x,
        y: v.y,
        angle: v.angle,
        vx: v.vx,
        vy: v.vy,
        scrap: v.scrap,
        ability: v.ability,
        turboTimer: v.turboTimer,
        anchorTimer: v.anchorTimer,
        oilSlipTimer: v.oilSlipTimer,
        eliminated: v.eliminated,
        eliminationOrder: v.eliminationOrder,
        kills: v.kills,
        damageDealt: v.damageDealt,
        survivalTime: v.survivalTime,
        isDrifting: v.isDrifting,
        supportRatio: v.supportRatio,
        lastAttackerId: v.lastAttackerId,
        lastHitTimer: v.lastHitTimer
      }))
    };
  }

  broadcastHostWorldState() {
    if (!this.isOnlineMatch || !this.isOnlineHost) return;
    window.Bumper.Network.sendWorldState(this.serializeWorldState());
  }

  applyAuthoritativeWorldState(state, snapImmediately = false) {
    if (!state) return;

    this.matchTimeRemaining = state.matchTimeRemaining;

    if (state.map) {
      this.map.currentRing = state.map.currentRing;
      this.map.shrinkTimer = state.map.shrinkTimer;
      this.map.warningActive = state.map.warningActive;
      this.map.warningTimer = state.map.warningTimer;
      this.map.syncTilesToRingState(state.map.currentRing, state.map.warningActive);
      this.map.crates = state.map.crates || [];
      this.map.oilPuddles = state.map.oilPuddles || [];
    }

    if (state.vehicles) {
      for (let i = 0; i < state.vehicles.length; i++) {
        const sv = state.vehicles[i];
        const localV = this.vehicles.find(v => v.id === sv.id);
        if (!localV) continue;

        if (snapImmediately || Math.hypot(sv.x - localV.x, sv.y - localV.y) > 120) {
          localV.x = sv.x;
          localV.y = sv.y;
        } else {
          localV.x = localV.x + (sv.x - localV.x) * 0.55;
          localV.y = localV.y + (sv.y - localV.y) * 0.55;
        }
        localV.angle = sv.angle;
        localV.vx = sv.vx;
        localV.vy = sv.vy;
        localV.scrap = sv.scrap;
        localV.ability = sv.ability;
        localV.turboTimer = sv.turboTimer;
        localV.anchorTimer = sv.anchorTimer;
        localV.oilSlipTimer = sv.oilSlipTimer;
        localV.eliminated = sv.eliminated;
        localV.eliminationOrder = sv.eliminationOrder;
        localV.kills = sv.kills;
        localV.damageDealt = sv.damageDealt;
        localV.survivalTime = sv.survivalTime;
        localV.isDrifting = sv.isDrifting;
        localV.supportRatio = sv.supportRatio;
        localV.lastAttackerId = sv.lastAttackerId || null;
        localV.lastHitTimer = sv.lastHitTimer || 0;
      }
    }

    this.saveMatchSessionToStorage();
    this.checkMatchEndConditions();
  }

  startMainLoop() {
    let lastTime = performance.now();

    const stepSimulation = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      this.update(dt);
    };

    const loop = (now) => {
      stepSimulation(now);
      requestAnimationFrame(loop);
    };

    requestAnimationFrame(loop);

    setInterval(() => {
      if (document.hidden && this.state !== 'lobby') {
        stepSimulation(performance.now());
      }
    }, 33);
  }

  update(dt) {
    if (this.state === 'lobby') {
      this.renderCarPreview(dt);
      return;
    }

    if (this.state === 'matchmaking') {
      window.Bumper.Network.update(dt);
      return;
    }

    // Verificar en todo momento si el Host sigue activo o si debemos asumir el mando (Failover sin cuelgues)
    if (this.isOnlineMatch) {
      window.Bumper.Network.checkHostAlive(dt);
      this.isOnlineHost = window.Bumper.Network.isHost;
    }

    if (this.state === 'countdown') {
      this.countdownTimer -= dt;
      const ceilSec = Math.ceil(this.countdownTimer);
      if (ceilSec !== this.lastCountdownBeep && ceilSec >= 1) {
        this.lastCountdownBeep = ceilSec;
        this.showCenterBanner(String(ceilSec), '#38bdf8');
        window.Bumper.Audio.playCountdownBeep(false);
      }

      if (this.countdownTimer <= 0) {
        this.state = 'playing';
        this.showCenterBanner('¡A CHOCAR!', '#facc15', 900);
        window.Bumper.Audio.playCountdownBeep(true);
      }

      this.renderer.render(dt, this.map, this.vehicles, this.particles);
      return;
    }

    if (this.state === 'playing' || this.state === 'ending' || this.state === 'gameover') {
      if (this.state === 'playing') {
        this.processPlayerInput();
      }

      const aliveCountNow = this.vehicles.filter(v => !v.eliminated).length;
      const matchStillActive = aliveCountNow > 1 && this.matchTimeRemaining > 0;

      if (!this.isOnlineMatch || this.isOnlineHost) {
        if (this.state === 'playing' || (this.state === 'gameover' && matchStillActive)) {
          this.matchTimeRemaining = Math.max(0, this.matchTimeRemaining - dt);
        }

        // Si un jugador remoto se desconectó o recargó, poner su volante/acelerador en neutro
        // pero su auto permanece físicamente en la plataforma para poder ser empujado por jugadores o bots
        const nowMs = Date.now();
        for (let i = 0; i < this.vehicles.length; i++) {
          const v = this.vehicles[i];
          if (v.isRemoteHuman && !v.eliminated && nowMs - (v.lastRemoteInputTime || 0) > 450) {
            v.input.throttle = 0;
            v.input.steer = 0;
            v.input.handbrake = false;
            v.input.useAbility = false;
          }
        }

        if (matchStillActive || this.state !== 'gameover') {
          // IA mueve a todos los Bots (y los bots también pueden empujar autos de jugadores desconectados)
          window.Bumper.AI.updateAll(dt, this.vehicles, this.map);

          this.map.update(
            dt,
            (ringIdx) => {
              if (this.state === 'playing') {
                this.showCenterBanner('⚠ ¡ANILLO EXTERIOR EN PELIGRO! (3s)', '#ef4444', 2600);
              }
              window.Bumper.Network.sendGameEvent({ kind: 'RING_WARNING', ringIndex: ringIdx });
            },
            (newRing) => {
              const remainingSide = this.cfg.GRID_SIZE - newRing * 2;
              this.renderer.triggerShake(10);
              if (this.state === 'playing') {
                this.showCenterBanner(`¡PLATAFORMA REDUCIDA A ${remainingSide}x${remainingSide}!`, '#f59e0b', 2000);
              }
              window.Bumper.Network.sendGameEvent({ kind: 'RING_COLLAPSE', ringIndex: newRing });
            }
          );

          for (let i = 0; i < this.vehicles.length; i++) {
            this.vehicles[i].update(dt, this.map, this.vehicles, this.particles);
          }

          window.Bumper.Physics.update(dt, this.vehicles, this.map, this.particles, {
            onScreenShake: (amt) => this.renderer.triggerShake(amt),
            onVehicleEliminated: (victim, killer) => {
              this.addKillFeedMessage(victim, killer);
              window.Bumper.Network.sendGameEvent({
                kind: 'ELIMINATED',
                victimId: victim.id,
                killerId: killer ? killer.id : null,
                eliminationOrder: victim.eliminationOrder
              });
              this.saveMatchSessionToStorage();
              this.checkMatchEndConditions();
            }
          });
        }

        if (this.state === 'playing' && this.matchTimeRemaining <= 0) {
          this.resolveTimeLimitEnd();
        }

        this.broadcastHostWorldState();
      } else {
        for (let i = 0; i < this.vehicles.length; i++) {
          this.vehicles[i].update(dt, this.map, this.vehicles, this.particles);
        }
      }

      // Guardar sesión periódicamente cada 0.4s para que si recarga o hay corte no pierda la partida
      this.saveSessionAccumulator += dt;
      if (this.saveSessionAccumulator >= 0.4) {
        this.saveSessionAccumulator = 0;
        this.saveMatchSessionToStorage();
      }

      if (this.state === 'ending') {
        this.endDelayTimer -= dt;
        if (this.endDelayTimer <= 0) {
          this.showGameOverScreen();
        }
      }

      this.particles.update(dt);
      this.renderer.render(dt, this.map, this.vehicles, this.particles);
      if (this.state !== 'gameover') {
        this.updateHUD();
      }
    }
  }

  checkMatchEndConditions() {
    if (this.state !== 'playing') return;

    const alive = this.vehicles.filter(v => !v.eliminated);

    // 1. Si el jugador local fue eliminado (incluso mientras estaba desconectado/recargando), mostrar su puesto (#X de 6)
    if (this.playerVehicle && this.playerVehicle.eliminated) {
      if (alive.length === 1) {
        alive[0].eliminationOrder = 1;
      }
      this.state = 'ending';
      this.endDelayTimer = 1.05;
      this.showCenterBanner(`¡ELIMINADO! (PUESTO #${this.playerVehicle.eliminationOrder || alive.length + 1})`, '#ef4444', 1050);
      return;
    }

    // 2. Last Man Standing: solo queda 1 vehículo en la plataforma
    if (alive.length <= 1) {
      if (alive.length === 1) {
        alive[0].eliminationOrder = 1;
      }
      this.state = 'ending';
      this.endDelayTimer = 1.15;
      this.showCenterBanner('¡ÚLTIMO EN PIE!', '#10b981', 1150);
    }
  }

  resolveTimeLimitEnd() {
    const alive = this.vehicles.filter(v => !v.eliminated);
    alive.sort((a, b) => {
      if (a.scrap !== b.scrap) return a.scrap - b.scrap;
      return b.kills - a.kills;
    });

    alive.forEach((v, idx) => {
      v.eliminationOrder = idx + 1;
    });

    this.state = 'ending';
    this.endDelayTimer = 1.0;
    this.showCenterBanner('¡TIEMPO AGOTADO!', '#f59e0b', 1000);
  }

  updateHUD() {
    const h = this.hudElements;
    if (!h.timer) return;

    const mins = Math.floor(this.matchTimeRemaining / 60);
    const secs = Math.floor(this.matchTimeRemaining % 60);
    h.timer.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const aliveCount = this.vehicles.filter(v => !v.eliminated).length;
    if (h.alive) {
      h.alive.textContent = `${aliveCount} / ${this.cfg.TOTAL_VEHICLES}`;
    }

    if (h.ringStatus) {
      const currentSide = this.cfg.GRID_SIZE - this.map.currentRing * 2;
      if (this.map.currentRing >= this.map.maxRingsToCollapse) {
        h.ringStatus.textContent = 'ÁREA FINAL: 2x2 BLOQUES';
        h.ringStatus.className = 'hud-ring-pill final';
      } else if (this.map.warningActive) {
        h.ringStatus.textContent = `¡COLAPSO EN ${this.map.warningTimer.toFixed(1)}s!`;
        h.ringStatus.className = 'hud-ring-pill danger';
      } else {
        h.ringStatus.textContent = `MAPA ${currentSide}x${currentSide} · Reducción en ${Math.ceil(this.map.shrinkTimer)}s`;
        h.ringStatus.className = 'hud-ring-pill';
      }
    }

    if (this.playerVehicle) {
      const scrap = Math.round(this.playerVehicle.scrap);
      if (h.scrapValue) {
        h.scrapValue.textContent = `${scrap}%`;
        if (scrap >= 140) h.scrapValue.style.color = '#ef4444';
        else if (scrap >= 75) h.scrapValue.style.color = '#f59e0b';
        else h.scrapValue.style.color = '#38bdf8';
      }
      if (h.scrapBar) {
        const pct = Math.min(100, (scrap / this.cfg.MAX_SCRAP) * 100);
        h.scrapBar.style.width = `${pct}%`;
        if (scrap >= 140) h.scrapBar.style.background = 'linear-gradient(90deg, #f59e0b, #ef4444)';
        else if (scrap >= 75) h.scrapBar.style.background = 'linear-gradient(90deg, #38bdf8, #f59e0b)';
        else h.scrapBar.style.background = 'linear-gradient(90deg, #10b981, #38bdf8)';
      }
      if (h.scrapStatus) {
        if (scrap >= 140) h.scrapStatus.textContent = '¡TRACCIÓN CRÍTICA! MUY VULNERABLE';
        else if (scrap >= 75) h.scrapStatus.textContent = 'Tracción reducida · Empuje medio';
        else h.scrapStatus.textContent = 'Chasis estable · Tracción óptima';
      }

      if (h.driftBadge) {
        h.driftBadge.classList.toggle('active', this.playerVehicle.isDrifting);
      }

      const abKey = this.playerVehicle.ability;
      if (abKey && this.cfg.ABILITIES[abKey]) {
        const ab = this.cfg.ABILITIES[abKey];
        h.abilityBox.classList.add('has-ability');
        h.abilityBox.style.borderColor = ab.color;
        h.abilityIcon.textContent = ab.icon;
        h.abilityName.textContent = ab.name;
        h.abilityHint.textContent = 'Pulsa [E] o [SHIFT] para activar';
      } else if (this.playerVehicle.turboTimer > 0) {
        h.abilityBox.classList.add('has-ability');
        h.abilityIcon.textContent = '🚀';
        h.abilityName.textContent = `TURBO ACTIVO (${this.playerVehicle.turboTimer.toFixed(1)}s)`;
        h.abilityHint.textContent = '¡Fuerza de choque x2!';
      } else if (this.playerVehicle.anchorTimer > 0) {
        h.abilityBox.classList.add('has-ability');
        h.abilityIcon.textContent = '⚓';
        h.abilityName.textContent = `ANCLADO (${this.playerVehicle.anchorTimer.toFixed(1)}s)`;
        h.abilityHint.textContent = '¡Inamovible · Rebote x2!';
      } else {
        h.abilityBox.classList.remove('has-ability');
        h.abilityBox.style.borderColor = '';
        h.abilityIcon.textContent = '📦';
        h.abilityName.textContent = 'Ranura Vacía';
        h.abilityHint.textContent = 'Recoge una Caja de Habilidad';
      }
    }

    if (h.rivalsList) {
      h.rivalsList.innerHTML = '';
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        const card = document.createElement('div');
        card.className = `rival-card ${v.isPlayer ? 'is-player' : ''} ${v.eliminated ? 'eliminated' : ''}`;
        const statusText = v.eliminated ? `ELIMINADO (#${v.eliminationOrder})` : `${Math.round(v.scrap)}%`;
        const roleTag = v.isPlayer ? 'TÚ' : (v.isBot ? 'BOT' : 'ONLINE');
        card.innerHTML = `
          <div class="rival-top">
            <span class="rival-dot" style="background:${v.palette.primary}"></span>
            <span class="rival-name">${v.name} <small style="opacity:0.65">[${roleTag}]</small></span>
            <span class="rival-kills" title="Autos empujados al vacío">💀 ${v.kills}</span>
          </div>
          <div class="rival-bottom">
            <span class="rival-car">${v.model.category}</span>
            <span class="rival-scrap">${statusText}</span>
          </div>
        `;
        h.rivalsList.appendChild(card);
      }
    }
  }

  showGameOverScreen() {
    this.state = 'gameover';
    this.showScreen('gameover');

    const p = this.playerVehicle;
    if (!p) return;

    const place = p.eliminationOrder || 1;
    const isVictory = place === 1 && !p.eliminated;

    window.Bumper.Audio.playMatchEnd(isVictory);

    const bannerEl = document.getElementById('gameover-banner');
    const subtitleEl = document.getElementById('gameover-subtitle');
    const killsEl = document.getElementById('summary-kills');
    const timeEl = document.getElementById('summary-time');
    const damageEl = document.getElementById('summary-damage');

    if (bannerEl) {
      if (isVictory) {
        bannerEl.textContent = '¡Victoria!';
        bannerEl.className = 'gameover-banner victory';
      } else {
        bannerEl.textContent = `Eliminado (Puesto #${place} de ${this.cfg.TOTAL_VEHICLES})`;
        bannerEl.className = 'gameover-banner defeat';
      }
    }

    if (subtitleEl) {
      subtitleEl.textContent = isVictory
        ? `¡${p.name} dominó la plataforma con el ${p.model.name}!`
        : `Tu ${p.model.name} cayó al abismo. ¡Usa el freno de mano (Espacio) y la inercia a tu favor!`;
    }

    if (killsEl) killsEl.textContent = String(p.kills);
    if (timeEl) timeEl.textContent = this.formatDuration(p.survivalTime);
    if (damageEl) damageEl.textContent = `${Math.round(p.damageDealt)}%`;
  }

  formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(1);
    if (mins > 0) {
      return `${mins}m ${secs}s`;
    }
    return `${secs}s`;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.Bumper.App = new BumperGame();
});
