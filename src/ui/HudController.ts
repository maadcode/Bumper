import { ARCHETYPE_LIST, type ArchetypeKey } from '../config/archetypes';
import { GAME_CONFIG } from '../config/gameConfig';
import {
  gameStore,
  type ActiveBuffType,
  type GamePhase,
  type GameState,
  type PowerUpType,
} from '../state/gameStore';
import type { GameEngine } from '../core/GameEngine';

const POWERUP_META: Record<
  PowerUpType,
  { label: string; icon: string; badgeClass: string; desc: string }
> = {
  GRENADE: {
    label: 'GRANADA',
    icon: '💣',
    badgeClass: 'pu-grenade',
    desc: 'Lanza bomba al frente',
  },
  TURBO: {
    label: 'TURBO',
    icon: '⚡',
    badgeClass: 'pu-turbo',
    desc: 'Velocidad + choque brutal (5s)',
  },
  ANCHOR: {
    label: 'ANCLA',
    icon: '⚓',
    badgeClass: 'pu-anchor',
    desc: '4.5x peso e inamovible (5s)',
  },
};

export class HudController {
  private readonly root: HTMLElement;
  private readonly engine: GameEngine;
  private readonly unsubscribe: () => void;
  private readonly abortController = new AbortController();

  // Cached values to skip redundant DOM writes
  private lastPhase: GamePhase | null = null;
  private lastSelectedArchetype: ArchetypeKey | null = null;
  private lastIsMuted: boolean | null = null;
  private lastAliveCount = -1;
  private lastTotalCount = -1;
  private lastEquippedPowerUp: PowerUpType | null | undefined = undefined;
  private lastShrinkStage = -1;
  private lastWarning: boolean | null = null;
  private lastShrinkTimeText = '';
  private lastSpeedRounded = -1;
  private lastActiveBuff: ActiveBuffType | null | undefined = undefined;
  private lastActiveBuffLabel = '';
  private lastActiveBuffSecText = '';

  // Screen containers
  private menuScreen!: HTMLElement;
  private playingHud!: HTMLElement;
  private endScreen!: HTMLElement;

  // Menu elements
  private archetypeCards = new Map<ArchetypeKey, HTMLButtonElement>();
  private btnPlay!: HTMLButtonElement;

  // Playing HUD cached elements
  private elAliveCount!: HTMLElement;
  private elShrinkBox!: HTMLElement;
  private elShrinkTime!: HTMLElement;
  private elShrinkStage!: HTMLElement;
  private elShrinkWarningTag!: HTMLElement;
  private elSpeedValue!: HTMLElement;
  private btnMute!: HTMLButtonElement;
  private elPowerUpSlot!: HTMLElement;
  private elPowerUpEmptyText!: HTMLElement;
  private elPowerUpIcon!: HTMLElement;
  private elPowerUpInfo!: HTMLElement;
  private elPowerUpName!: HTMLElement;
  private elPowerUpDesc!: HTMLElement;
  private elPowerUpUseKey!: HTMLElement;
  private elActiveBuffBarWrap!: HTMLElement;
  private elActiveBuffLabel!: HTMLElement;
  private elActiveBuffFill!: HTMLElement;
  private elActiveBuffSec!: HTMLElement;

  // End screen cached elements
  private elEndBadge!: HTMLElement;
  private elEndTitle!: HTMLElement;
  private elEndReason!: HTMLElement;
  private elStatTime!: HTMLElement;
  private elStatCollisions!: HTMLElement;
  private elStatElims!: HTMLElement;
  private elStatPowers!: HTMLElement;
  private endArchetypePills = new Map<ArchetypeKey, HTMLButtonElement>();
  private btnRestart!: HTMLButtonElement;
  private btnMenu!: HTMLButtonElement;

  constructor(root: HTMLElement, engine: GameEngine) {
    this.root = root;
    this.engine = engine;

    this.buildDom();
    this.bindEvents();

    this.engine.setLiveHudHandler(
      (
        shrinkTimer,
        shrinkStage,
        isWarning,
        activePowerUp,
        activeTimer,
        activeDuration,
        speed
      ) => {
        this.updateLiveFrame(
          shrinkTimer,
          shrinkStage,
          isWarning,
          activePowerUp,
          activeTimer,
          activeDuration,
          speed
        );
      }
    );

    this.unsubscribe = gameStore.subscribe((state) => {
      this.syncFromState(state);
    });
    this.syncFromState(gameStore.getState());
  }

  private buildDom(): void {
    const cardsHtml = ARCHETYPE_LIST.map(
      (arch) => `
      <button
        type="button"
        class="archetype-card"
        data-archetype="${arch.key}"
        style="--arch-accent: ${arch.accentCss}"
      >
        <div class="arch-header">
          <span class="arch-title">${arch.name}</span>
          <span class="arch-mass">Masa ${arch.mass.toFixed(1)}</span>
        </div>
        <p class="arch-sub">${arch.subtitle}</p>
        <div class="arch-stats">
          <div class="stat-row">
            <span>Velocidad</span>
            <div class="stat-track"><div class="stat-fill" style="width:${arch.statBars.speed}%"></div></div>
          </div>
          <div class="stat-row">
            <span>Impacto</span>
            <div class="stat-track"><div class="stat-fill" style="width:${arch.statBars.impact}%"></div></div>
          </div>
          <div class="stat-row">
            <span>Manejo</span>
            <div class="stat-track"><div class="stat-fill" style="width:${arch.statBars.handling}%"></div></div>
          </div>
        </div>
      </button>
    `
    ).join('');

    const endPillsHtml = ARCHETYPE_LIST.map(
      (arch) => `
      <button
        type="button"
        class="end-arch-pill"
        data-end-archetype="${arch.key}"
        style="--arch-accent: ${arch.accentCss}"
      >${arch.name}</button>
    `
    ).join('');

    this.root.innerHTML = `
      <div id="menu-screen" class="overlay-screen">
        <div class="panel menu-panel">
          <div class="brand-kicker">ARENA BATTLE ROYALE 3D</div>
          <h1 class="game-title">BUMPER CARS <span>ARENA</span></h1>
          <p class="game-lead">Empuja a los 5 rivales fuera de la plataforma antes de que se encoja cada 12s.</p>

          <div class="archetype-grid">${cardsHtml}</div>

          <button id="btn-play" type="button" class="cta-btn primary-cta">
            JUGAR AHORA
          </button>

          <div class="controls-legend">
            <span class="key-pill"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> o <kbd>Flechas</kbd> Conducir</span>
            <span class="key-pill"><kbd>Espacio</kbd> Activar Habilidad</span>
          </div>
        </div>
      </div>

      <div id="playing-hud" class="hud-layer hidden">
        <div class="hud-top-row">
          <div class="hud-card alive-card">
            <span class="hud-label">AUTOS RESTANTES</span>
            <span id="hud-alive-count" class="hud-value">6 / 6</span>
          </div>

          <div id="hud-shrink-box" class="hud-card shrink-card">
            <div class="shrink-top">
              <span id="hud-shrink-stage" class="hud-label">ETAPA 0 / 5</span>
              <span id="hud-shrink-warning-tag" class="warning-badge hidden">¡BORDE ROJO!</span>
            </div>
            <div id="hud-shrink-time" class="hud-value shrink-timer">12.0s</div>
          </div>

          <div class="hud-top-right">
            <div class="hud-card speed-card">
              <span class="hud-label">VELOCIDAD</span>
              <span id="hud-speed-val" class="hud-value">0 m/s</span>
            </div>
            <button id="btn-mute" type="button" class="icon-btn" title="Silenciar / Activar Audio">🔊</button>
          </div>
        </div>

        <div class="hud-bottom-col">
          <div id="hud-active-buff" class="active-buff-wrap hidden">
            <div class="buff-header">
              <span id="hud-active-buff-label">TURBO ACTIVO</span>
              <span id="hud-active-buff-sec">5.0s</span>
            </div>
            <div class="buff-track">
              <div id="hud-active-buff-fill" class="buff-fill"></div>
            </div>
          </div>

          <div id="hud-powerup-slot" class="powerup-slot empty">
            <span id="pu-empty-text" class="pu-empty-text">SIN HABILIDAD · Recoge en la arena</span>
            <span id="pu-icon" class="pu-icon hidden"></span>
            <div id="pu-info" class="pu-info hidden">
              <span id="pu-name" class="pu-name"></span>
              <span id="pu-desc" class="pu-desc"></span>
            </div>
            <span id="pu-use-key" class="pu-use-key hidden"><kbd>ESPACIO</kbd> USAR</span>
          </div>

          <div class="hud-controls-hint">
            <kbd>WASD</kbd> / <kbd>Flechas</kbd> Conducir &nbsp;·&nbsp; <kbd>Espacio</kbd> Habilidad
          </div>
        </div>
      </div>

      <div id="end-screen" class="overlay-screen hidden">
        <div class="panel end-panel">
          <div id="end-badge" class="end-badge">PARTIDA TERMINADA</div>
          <h2 id="end-title" class="end-title">¡VICTORIA!</h2>
          <p id="end-reason" class="end-reason"></p>

          <div class="stats-grid">
            <div class="stat-box">
              <span class="stat-box-label">Supervivencia</span>
              <span id="stat-time" class="stat-box-val">0.0s</span>
            </div>
            <div class="stat-box">
              <span class="stat-box-label">Choques</span>
              <span id="stat-collisions" class="stat-box-val">0</span>
            </div>
            <div class="stat-box">
              <span class="stat-box-label">Derribos</span>
              <span id="stat-elims" class="stat-box-val">0</span>
            </div>
            <div class="stat-box">
              <span class="stat-box-label">Poderes</span>
              <span id="stat-powers" class="stat-box-val">0</span>
            </div>
          </div>

          <div class="end-arch-section">
            <span class="end-arch-label">Arquetipo para siguiente ronda:</span>
            <div class="end-arch-row">${endPillsHtml}</div>
          </div>

          <div class="end-actions">
            <button id="btn-restart" type="button" class="cta-btn primary-cta">
              JUGAR DE NUEVO
            </button>
            <button id="btn-menu" type="button" class="cta-btn secondary-cta">
              MENÚ PRINCIPAL
            </button>
          </div>
        </div>
      </div>
    `;

    this.menuScreen = this.root.querySelector('#menu-screen')!;
    this.playingHud = this.root.querySelector('#playing-hud')!;
    this.endScreen = this.root.querySelector('#end-screen')!;
    this.btnPlay = this.root.querySelector('#btn-play')!;

    for (const arch of ARCHETYPE_LIST) {
      const card = this.root.querySelector<HTMLButtonElement>(
        `.archetype-card[data-archetype="${arch.key}"]`
      );
      if (card) this.archetypeCards.set(arch.key, card);

      const pill = this.root.querySelector<HTMLButtonElement>(
        `.end-arch-pill[data-end-archetype="${arch.key}"]`
      );
      if (pill) this.endArchetypePills.set(arch.key, pill);
    }

    this.elAliveCount = this.root.querySelector('#hud-alive-count')!;
    this.elShrinkBox = this.root.querySelector('#hud-shrink-box')!;
    this.elShrinkTime = this.root.querySelector('#hud-shrink-time')!;
    this.elShrinkStage = this.root.querySelector('#hud-shrink-stage')!;
    this.elShrinkWarningTag = this.root.querySelector('#hud-shrink-warning-tag')!;
    this.elSpeedValue = this.root.querySelector('#hud-speed-val')!;
    this.btnMute = this.root.querySelector('#btn-mute')!;
    this.elPowerUpSlot = this.root.querySelector('#hud-powerup-slot')!;
    this.elPowerUpEmptyText = this.root.querySelector('#pu-empty-text')!;
    this.elPowerUpIcon = this.root.querySelector('#pu-icon')!;
    this.elPowerUpInfo = this.root.querySelector('#pu-info')!;
    this.elPowerUpName = this.root.querySelector('#pu-name')!;
    this.elPowerUpDesc = this.root.querySelector('#pu-desc')!;
    this.elPowerUpUseKey = this.root.querySelector('#pu-use-key')!;
    this.elActiveBuffBarWrap = this.root.querySelector('#hud-active-buff')!;
    this.elActiveBuffLabel = this.root.querySelector('#hud-active-buff-label')!;
    this.elActiveBuffFill = this.root.querySelector('#hud-active-buff-fill')!;
    this.elActiveBuffSec = this.root.querySelector('#hud-active-buff-sec')!;

    this.elEndBadge = this.root.querySelector('#end-badge')!;
    this.elEndTitle = this.root.querySelector('#end-title')!;
    this.elEndReason = this.root.querySelector('#end-reason')!;
    this.elStatTime = this.root.querySelector('#stat-time')!;
    this.elStatCollisions = this.root.querySelector('#stat-collisions')!;
    this.elStatElims = this.root.querySelector('#stat-elims')!;
    this.elStatPowers = this.root.querySelector('#stat-powers')!;
    this.btnRestart = this.root.querySelector('#btn-restart')!;
    this.btnMenu = this.root.querySelector('#btn-menu')!;
  }

  private bindEvents(): void {
    const { signal } = this.abortController;

    this.archetypeCards.forEach((btn, key) => {
      btn.addEventListener(
        'click',
        () => {
          btn.blur();
          this.engine.selectArchetype(key);
        },
        { signal }
      );
    });

    this.endArchetypePills.forEach((btn, key) => {
      btn.addEventListener(
        'click',
        () => {
          btn.blur();
          this.engine.selectArchetype(key);
        },
        { signal }
      );
    });

    this.btnPlay.addEventListener(
      'click',
      () => {
        this.btnPlay.blur();
        this.engine.startGame();
      },
      { signal }
    );

    this.btnRestart.addEventListener(
      'click',
      () => {
        this.btnRestart.blur();
        this.engine.startGame();
      },
      { signal }
    );

    this.btnMenu.addEventListener(
      'click',
      () => {
        this.btnMenu.blur();
        this.engine.returnToMenu();
      },
      { signal }
    );

    this.btnMute.addEventListener(
      'click',
      () => {
        this.btnMute.blur();
        this.engine.toggleMute();
      },
      { signal }
    );
  }

  private updateLiveFrame(
    shrinkTimer: number,
    shrinkStage: number,
    isWarning: boolean,
    activePowerUp: 'TURBO' | 'ANCHOR' | null,
    activeTimer: number,
    activeDuration: number,
    speed: number
  ): void {
    const isMaxStage = shrinkStage >= GAME_CONFIG.MAX_SHRINK_STAGE;
    const effectiveWarning = isMaxStage ? false : isWarning;
    const shrinkTimeText = isMaxStage
      ? 'MÍNIMA'
      : `${Math.max(0, shrinkTimer).toFixed(1)}s`;

    if (shrinkTimeText !== this.lastShrinkTimeText) {
      this.lastShrinkTimeText = shrinkTimeText;
      this.elShrinkTime.textContent = shrinkTimeText;
    }

    if (effectiveWarning !== this.lastWarning) {
      this.lastWarning = effectiveWarning;
      this.elShrinkBox.classList.toggle('warning', effectiveWarning);
      this.elShrinkWarningTag.classList.toggle('hidden', !effectiveWarning);
    }

    if (shrinkStage !== this.lastShrinkStage) {
      this.lastShrinkStage = shrinkStage;
      this.elShrinkStage.textContent = `ETAPA ${shrinkStage} / ${GAME_CONFIG.MAX_SHRINK_STAGE}`;
    }

    const speedRounded = Math.round(speed);
    if (speedRounded !== this.lastSpeedRounded) {
      this.lastSpeedRounded = speedRounded;
      this.elSpeedValue.textContent = `${speedRounded} m/s`;
    }

    if (activePowerUp !== this.lastActiveBuff) {
      this.lastActiveBuff = activePowerUp;
      if (activePowerUp) {
        this.elActiveBuffBarWrap.classList.remove('hidden');
        this.elActiveBuffBarWrap.classList.toggle(
          'buff-turbo',
          activePowerUp === 'TURBO'
        );
        this.elActiveBuffBarWrap.classList.toggle(
          'buff-anchor',
          activePowerUp === 'ANCHOR'
        );
      } else {
        this.elActiveBuffBarWrap.classList.add('hidden');
        this.elActiveBuffBarWrap.classList.remove('buff-turbo', 'buff-anchor');
      }
    }

    if (activePowerUp) {
      const label =
        activePowerUp === 'TURBO' ? '⚡ TURBO ACTIVO' : '⚓ ANCLA ACTIVA';
      if (label !== this.lastActiveBuffLabel) {
        this.lastActiveBuffLabel = label;
        this.elActiveBuffLabel.textContent = label;
      }

      const secText = `${Math.max(0, activeTimer).toFixed(1)}s`;
      if (secText !== this.lastActiveBuffSecText) {
        this.lastActiveBuffSecText = secText;
        this.elActiveBuffSec.textContent = secText;
      }

      const pct = Math.max(0, Math.min(100, (activeTimer / activeDuration) * 100));
      this.elActiveBuffFill.style.width = `${pct}%`;
    }
  }

  private syncFromState(state: GameState): void {
    // Visibility of screens & end-screen summary (only on phase transitions)
    if (state.phase !== this.lastPhase) {
      this.lastPhase = state.phase;
      const isEnd = state.phase === 'VICTORY' || state.phase === 'GAME_OVER';
      this.menuScreen.classList.toggle('hidden', state.phase !== 'MENU');
      this.playingHud.classList.toggle('hidden', state.phase !== 'PLAYING');
      this.endScreen.classList.toggle('hidden', !isEnd);

      if (isEnd) {
        const isWin = state.phase === 'VICTORY';
        this.endScreen.classList.toggle('is-victory', isWin);
        this.endScreen.classList.toggle('is-defeat', !isWin);

        this.elEndBadge.textContent = isWin
          ? 'ÚLTIMO AUTO EN PIE'
          : 'ELIMINADO DE LA ARENA';
        this.elEndTitle.textContent = isWin ? '¡VICTORIA!' : 'DERROTA';
        this.elEndReason.textContent = isWin
          ? 'Dominaste la plataforma y mandaste a los bots al vacío.'
          : state.winnerName
            ? `${state.eliminationReason ?? 'Caíste al vacío'} · Último rival: ${state.winnerName}`
            : (state.eliminationReason ?? 'Caíste al vacío');

        this.elStatTime.textContent = `${state.survivalTime.toFixed(1)}s`;
        this.elStatCollisions.textContent = `${state.collisionCount}`;
        this.elStatElims.textContent = `${state.playerEliminations}`;
        this.elStatPowers.textContent = `${state.powerUpsUsed}`;
      }
    }

    // Selected archetype highlights
    if (state.selectedArchetype !== this.lastSelectedArchetype) {
      this.lastSelectedArchetype = state.selectedArchetype;
      this.archetypeCards.forEach((btn, key) => {
        btn.classList.toggle('selected', state.selectedArchetype === key);
      });
      this.endArchetypePills.forEach((btn, key) => {
        btn.classList.toggle('selected', state.selectedArchetype === key);
      });
    }

    // Mute button
    if (state.isMuted !== this.lastIsMuted) {
      this.lastIsMuted = state.isMuted;
      this.btnMute.textContent = state.isMuted ? '🔇' : '🔊';
      this.btnMute.classList.toggle('muted', state.isMuted);
    }

    // Alive count
    if (
      state.aliveCount !== this.lastAliveCount ||
      state.totalCount !== this.lastTotalCount
    ) {
      this.lastAliveCount = state.aliveCount;
      this.lastTotalCount = state.totalCount;
      this.elAliveCount.textContent = `${state.aliveCount} / ${state.totalCount}`;
    }

    // Equipped powerup slot (only update persistent nodes on change)
    if (state.equippedPowerUp !== this.lastEquippedPowerUp) {
      this.lastEquippedPowerUp = state.equippedPowerUp;
      if (state.equippedPowerUp) {
        const meta = POWERUP_META[state.equippedPowerUp];
        this.elPowerUpSlot.className = `powerup-slot equipped ${meta.badgeClass}`;
        this.elPowerUpEmptyText.classList.add('hidden');
        this.elPowerUpIcon.classList.remove('hidden');
        this.elPowerUpInfo.classList.remove('hidden');
        this.elPowerUpUseKey.classList.remove('hidden');
        this.elPowerUpIcon.textContent = meta.icon;
        this.elPowerUpName.textContent = meta.label;
        this.elPowerUpDesc.textContent = meta.desc;
      } else {
        this.elPowerUpSlot.className = 'powerup-slot empty';
        this.elPowerUpEmptyText.classList.remove('hidden');
        this.elPowerUpIcon.classList.add('hidden');
        this.elPowerUpInfo.classList.add('hidden');
        this.elPowerUpUseKey.classList.add('hidden');
      }
    }
  }

  public dispose(): void {
    this.unsubscribe();
    this.engine.setLiveHudHandler(null);
    this.abortController.abort();
  }
}
