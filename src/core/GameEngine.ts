import * as THREE from 'three';
import { ARCHETYPES, type ArchetypeKey } from '../config/archetypes';
import { BOT_ROSTER, GAME_CONFIG, PLAYER_STYLE } from '../config/gameConfig';
import { gameStore, type PowerUpType } from '../state/gameStore';
import { sfx } from '../audio/sfx';
import { AssetLoader } from '../assets/AssetLoader';
import { ArenaManager } from '../entities/ArenaManager';
import { CarEntity } from '../entities/CarEntity';
import { ParticlePool } from '../entities/ParticlePool';
import { PowerUpManager } from '../entities/PowerUpManager';
import { PhysicsEngine, type PhysicsCallbacks } from '../physics/PhysicsEngine';
import { BotController } from '../ai/BotController';
import { CameraRig } from './CameraRig';
import { InputManager } from './InputManager';
import type {
  DebugArenaTelemetry,
  DebugBotTelemetry,
  DebugPlayerTelemetry,
} from './DebugBridge';

export interface LiveHudUpdateHandler {
  (
    shrinkTimer: number,
    shrinkStage: number,
    isWarning: boolean,
    activePowerUp: 'TURBO' | 'ANCHOR' | null,
    activeTimer: number,
    activeDuration: number,
    speed: number
  ): void;
}

export class GameEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly cameraRig: CameraRig;
  private readonly input: InputManager;
  private readonly assetLoader: AssetLoader;
  private readonly arena: ArenaManager;
  private readonly particles: ParticlePool;
  private readonly powerUps: PowerUpManager;
  private readonly physics: PhysicsEngine;
  private readonly botAI: BotController;

  private cars: CarEntity[] = [];
  private playerCar: CarEntity | null = null;
  private readonly voidGrid: THREE.GridHelper;
  private readonly voidRing: THREE.Mesh;
  private readonly voidStars: THREE.Points;

  private rafId = 0;
  private lastTimestamp = 0;
  private elapsedTime = 0;
  private hudSyncTimer = 0;
  private disposed = false;
  private lastTurboHumActive = false;

  // FPS measurement
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;

  // Match telemetry
  private survivalTime = 0;
  private collisionCount = 0;
  private playerEliminations = 0;
  private powerUpsUsed = 0;

  private liveHudHandler: LiveHudUpdateHandler | null = null;
  private readonly onResizeBound: () => void;
  private readonly physicsCallbacks: PhysicsCallbacks;
  private readonly onPowerUpUsedBound: (car: CarEntity) => void;
  private readonly noopPowerUpCallback = (): void => {};

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090d1a);
    this.scene.fog = new THREE.FogExp2(0x090d1a, 0.0085);

    this.cameraRig = new CameraRig(window.innerWidth / window.innerHeight);
    this.input = new InputManager();
    this.assetLoader = new AssetLoader();

    this.setupLighting();

    // Stylized Void depth floor & ambient starfield below/around the floating arena
    this.voidGrid = new THREE.GridHelper(180, 36, 0x1d4ed8, 0x111a33);
    this.voidGrid.position.y = -11;
    this.scene.add(this.voidGrid);

    const voidRingGeo = new THREE.RingGeometry(24, 24.45, 64);
    const voidRingMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.28,
    });
    this.voidRing = new THREE.Mesh(voidRingGeo, voidRingMat);
    this.voidRing.rotation.x = -Math.PI / 2;
    this.voidRing.position.y = -10.95;
    this.scene.add(this.voidRing);

    this.voidStars = this.createVoidStarfield();
    this.scene.add(this.voidStars);

    this.arena = new ArenaManager(this.scene);
    this.particles = new ParticlePool(this.scene);
    this.powerUps = new PowerUpManager(this.scene, this.assetLoader);
    this.physics = new PhysicsEngine();
    this.botAI = new BotController();

    this.onResizeBound = () => this.handleResize();
    this.onPowerUpUsedBound = (car: CarEntity) => {
      if (car.isPlayer) {
        this.powerUpsUsed++;
      }
    };
    this.physicsCallbacks = {
      onCollision: () => {
        this.collisionCount++;
      },
      onCarFall: (car: CarEntity) => {
        if (!car.isPlayer && car.lastAttackerId === 0) {
          this.playerEliminations++;
        }
      },
      onCarEliminated: () => {
        // Checked below for Victory / Game Over
      },
    };
    window.addEventListener('resize', this.onResizeBound);

    this.spawnRoster(gameStore.getState().selectedArchetype);

    // Preload GLB assets asynchronously and hot-swap cleanly on completion
    void this.assetLoader.preloadAll().then(() => {
      if (this.disposed) return;
      for (let i = 0; i < this.cars.length; i++) {
        this.cars[i].refreshCarModel(this.assetLoader);
      }
      this.powerUps.refreshVisuals();
    });
  }

  private createVoidStarfield(): THREE.Points {
    const count = 420;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const palette = [
      new THREE.Color(0x38bdf8),
      new THREE.Color(0x818cf8),
      new THREE.Color(0xe0f2fe),
      new THREE.Color(0x0ea5e9),
    ];

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 34 + Math.random() * 82;
      const y = -44 + Math.random() * 78;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(angle) * radius;

      const c = palette[i % palette.length];
      const brightness = 0.55 + Math.random() * 0.45;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.48,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      sizeAttenuation: true,
      depthWrite: false,
    });

    return new THREE.Points(geo, mat);
  }

  private setupLighting(): void {
    // 1. Soft hemisphere ambient fill
    const hemi = new THREE.HemisphereLight(0xc8e6ff, 0x131933, 0.85);
    this.scene.add(hemi);

    // 2. Primary Key Light with soft 2048x2048 shadows
    const keyLight = new THREE.DirectionalLight(0xfff8ee, 1.85);
    keyLight.position.set(22, 34, 20);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 96;
    const frustum = 26;
    keyLight.shadow.camera.left = -frustum;
    keyLight.shadow.camera.right = frustum;
    keyLight.shadow.camera.top = frustum;
    keyLight.shadow.camera.bottom = -frustum;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    // 3. Cool Cyan Rim/Back Light for bumper/chassis edge separation
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(-24, 15, -22);
    this.scene.add(rimLight);

    // 4. Opposite Warm Fill Light for volumetric contrast
    const fillLight = new THREE.DirectionalLight(0xffb478, 0.55);
    fillLight.position.set(-20, 12, 22);
    this.scene.add(fillLight);

    // 5. Under-arena Core Reactor accent light
    const coreAccent = new THREE.PointLight(0x00e5ff, 28, 28, 1.5);
    coreAccent.position.set(0, -4.4, 0);
    this.scene.add(coreAccent);
  }

  public setLiveHudHandler(handler: LiveHudUpdateHandler | null): void {
    this.liveHudHandler = handler;
  }

  public start(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      this.update(rawDt);
      this.renderer.render(this.scene, this.cameraRig.camera);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public selectArchetype(archetype: ArchetypeKey): void {
    gameStore.getState().setSelectedArchetype(archetype);
    if (gameStore.getState().phase === 'MENU') {
      this.spawnRoster(archetype);
    }
  }

  private syncTurboHum(active: boolean): void {
    if (active !== this.lastTurboHumActive) {
      this.lastTurboHumActive = active;
      sfx.setTurboHum(active);
    }
  }

  public toggleMute(): boolean {
    const next = !gameStore.getState().isMuted;
    gameStore.getState().setMuted(next);
    sfx.setMuted(next);
    if (next) {
      this.lastTurboHumActive = false;
    }
    return next;
  }

  public startGame(forcedArchetype?: ArchetypeKey): void {
    sfx.unlock();
    this.syncTurboHum(false);
    const archetype =
      forcedArchetype ?? gameStore.getState().selectedArchetype;

    this.survivalTime = 0;
    this.collisionCount = 0;
    this.playerEliminations = 0;
    this.powerUpsUsed = 0;
    this.hudSyncTimer = 0;

    this.arena.reset();
    this.particles.clear();
    this.powerUps.reset();
    this.input.clearQueuedActions();

    this.spawnRoster(archetype);
    if (this.playerCar) {
      this.cameraRig.resetBehindCar(this.playerCar);
    }

    gameStore.getState().resetMatchState(archetype);
  }

  public returnToMenu(): void {
    this.syncTurboHum(false);
    this.arena.reset();
    this.particles.clear();
    this.powerUps.reset();
    this.input.clearQueuedActions();
    const arch = gameStore.getState().selectedArchetype;
    this.spawnRoster(arch);
    gameStore.getState().setPhase('MENU');
  }

  private spawnRoster(playerArchetype: ArchetypeKey): void {
    for (let i = 0; i < this.cars.length; i++) {
      this.scene.remove(this.cars[i].rootGroup);
      this.cars[i].dispose();
    }
    this.cars = [];
    this.playerCar = null;

    const total = GAME_CONFIG.TOTAL_CARS;
    const radius = GAME_CONFIG.SPAWN_RADIUS;

    // Player at angle = 0 -> (x: 0, z: +radius), yaw = 0 (facing -Z into arena center)
    const pCar = new CarEntity(
      0,
      PLAYER_STYLE.name,
      true,
      ARCHETYPES[playerArchetype],
      PLAYER_STYLE.colorHex,
      this.assetLoader
    );
    pCar.resetAt(0, radius, 0);
    this.scene.add(pCar.rootGroup);
    this.cars.push(pCar);
    this.playerCar = pCar;

    // 5 Bots spaced evenly around the remaining angles
    for (let i = 0; i < BOT_ROSTER.length; i++) {
      const entry = BOT_ROSTER[i];
      const angle = ((i + 1) / total) * Math.PI * 2;
      const sx = Math.sin(angle) * radius;
      const sz = Math.cos(angle) * radius;
      const yaw = Math.atan2(sx, sz);

      const bot = new CarEntity(
        i + 1,
        entry.name,
        false,
        ARCHETYPES[entry.archetype],
        entry.colorHex,
        this.assetLoader
      );
      bot.resetAt(sx, sz, yaw);
      this.scene.add(bot.rootGroup);
      this.cars.push(bot);
    }
  }

  private update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt, 0), GAME_CONFIG.MAX_DT);
    this.elapsedTime += dt;
    this.voidStars.rotation.y += dt * 0.015;

    // FPS tracking
    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.25) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    const phase = gameStore.getState().phase;

    if (phase === 'MENU') {
      this.syncTurboHum(false);
      this.arena.update(dt, false);
      this.particles.update(dt);
      for (let i = 0; i < this.cars.length; i++) {
        this.cars[i].syncVisual(dt, this.elapsedTime);
      }
      this.cameraRig.updateMenuOrbit(dt);
      return;
    }

    if (phase !== 'PLAYING') {
      this.syncTurboHum(false);
      // Continue settling falling cars/tiles/particles cleanly after match end
      this.arena.update(dt, false);
      this.particles.update(dt);
      this.powerUps.update(
        dt,
        false,
        this.cars,
        this.arena,
        this.physics,
        this.particles,
        this.cameraRig,
        this.noopPowerUpCallback
      );
      for (let i = 0; i < this.cars.length; i++) {
        if (this.cars[i].status === 'FALLING') {
          this.cars[i].vy -= GAME_CONFIG.GRAVITY * dt;
          this.cars[i].x += this.cars[i].vx * dt;
          this.cars[i].y += this.cars[i].vy * dt;
          this.cars[i].z += this.cars[i].vz * dt;
          this.cars[i].pitchTilt += this.cars[i].fallRotVelX * dt;
          this.cars[i].rollTilt += this.cars[i].fallRotVelZ * dt;
          if (this.cars[i].y <= GAME_CONFIG.ELIMINATED_Y) {
            this.cars[i].status = 'ELIMINATED';
            this.cars[i].rootGroup.visible = false;
          }
        }
        this.cars[i].syncVisual(dt, this.elapsedTime);
      }
      this.cameraRig.updateFollow(dt, this.playerCar);
      return;
    }

    // PLAYING PHASE
    this.survivalTime += dt;

    // 1. Player inputs
    if (this.playerCar && this.playerCar.status === 'ACTIVE') {
      this.playerCar.throttleInput = this.input.getThrottle();
      this.playerCar.steerInput = this.input.getSteer();
      if (this.input.consumeSpacePress()) {
        this.playerCar.usePowerUpPressed = true;
      }
    }

    // 2. Bot FSM AI
    this.botAI.updateBots(this.cars, this.arena, this.powerUps.pickups);

    // 3. Arena shrink & warning timer
    this.arena.update(dt, true);

    // 4. Power-ups & projectiles
    this.powerUps.update(
      dt,
      true,
      this.cars,
      this.arena,
      this.physics,
      this.particles,
      this.cameraRig,
      this.onPowerUpUsedBound
    );

    // 5. Custom XZ Physics & Collisions
    this.physics.step(
      dt,
      this.cars,
      this.arena,
      this.particles,
      this.cameraRig,
      this.physicsCallbacks
    );

    // Sync continuous player Turbo hum (stops automatically on expiry, fall, or match end)
    const isPlayerTurboActive =
      this.playerCar !== null &&
      this.playerCar.status === 'ACTIVE' &&
      this.playerCar.activePowerUp === 'TURBO';
    this.syncTurboHum(isPlayerTurboActive);

    // 6. Particles, car transforms, camera
    this.particles.update(dt);
    for (let i = 0; i < this.cars.length; i++) {
      this.cars[i].syncVisual(dt, this.elapsedTime);
    }
    this.cameraRig.updateFollow(dt, this.playerCar);

    // 7. Live HUD bars (60 FPS DOM direct update) + throttled store sync
    const player = this.playerCar;
    const activeBuff = player ? player.activePowerUp : null;
    const activeTimer = player ? player.activePowerUpTimer : 0;
    const activeDuration =
      activeBuff === 'TURBO'
        ? GAME_CONFIG.TURBO_DURATION
        : GAME_CONFIG.ANCHOR_DURATION;
    const playerSpeed = player ? player.speed : 0;

    if (this.liveHudHandler) {
      this.liveHudHandler(
        this.arena.shrinkTimer,
        this.arena.shrinkStage,
        this.arena.isWarning,
        activeBuff,
        activeTimer,
        activeDuration,
        playerSpeed
      );
    }

    this.hudSyncTimer += dt;
    const store = gameStore.getState();
    const aliveCount = this.getAliveCount();
    const discreteChanged =
      store.aliveCount !== aliveCount ||
      store.shrinkStage !== this.arena.shrinkStage ||
      store.isShrinkWarning !== this.arena.isWarning ||
      store.equippedPowerUp !== (player ? player.equippedPowerUp : null) ||
      store.activePowerUp !== activeBuff ||
      store.collisionCount !== this.collisionCount ||
      store.playerEliminations !== this.playerEliminations ||
      store.powerUpsUsed !== this.powerUpsUsed;

    if (discreteChanged || this.hudSyncTimer >= 0.08) {
      this.hudSyncTimer = 0;
      store.patchState({
        aliveCount,
        shrinkTimer: this.arena.shrinkTimer,
        shrinkStage: this.arena.shrinkStage,
        currentHalfExtent: this.arena.currentHalfExtent,
        isShrinkWarning: this.arena.isWarning,
        equippedPowerUp: player ? player.equippedPowerUp : null,
        activePowerUp: activeBuff,
        activePowerUpTimer: activeTimer,
        activePowerUpDuration: activeDuration,
        collisionCount: this.collisionCount,
        playerEliminations: this.playerEliminations,
        powerUpsUsed: this.powerUpsUsed,
        survivalTime: this.survivalTime,
        playerSpeed,
      });
    }

    this.evaluateMatchOutcome();
  }

  private evaluateMatchOutcome(): void {
    if (gameStore.getState().phase !== 'PLAYING') return;

    const player = this.playerCar;
    if (!player) return;

    const aliveCount = this.getAliveCount();

    if (player.status === 'ELIMINATED') {
      let survivorName: string | null = null;
      for (let i = 0; i < this.cars.length; i++) {
        if (this.cars[i].status === 'ACTIVE') {
          survivorName = this.cars[i].name;
          break;
        }
      }
      this.syncTurboHum(false);
      sfx.playDefeat();
      gameStore.getState().patchState({
        phase: 'GAME_OVER',
        aliveCount,
        survivalTime: this.survivalTime,
        collisionCount: this.collisionCount,
        playerEliminations: this.playerEliminations,
        powerUpsUsed: this.powerUpsUsed,
        winnerName: survivorName,
        eliminationReason: 'Caíste fuera de la plataforma',
      });
      return;
    }

    if (aliveCount === 1 && player.status === 'ACTIVE') {
      this.syncTurboHum(false);
      sfx.playVictory();
      gameStore.getState().patchState({
        phase: 'VICTORY',
        aliveCount: 1,
        survivalTime: this.survivalTime,
        collisionCount: this.collisionCount,
        playerEliminations: this.playerEliminations,
        powerUpsUsed: this.powerUpsUsed,
        winnerName: player.name,
        eliminationReason: null,
      });
    }
  }

  public getAliveCount(): number {
    let count = 0;
    for (let i = 0; i < this.cars.length; i++) {
      if (this.cars[i].status !== 'ELIMINATED') {
        count++;
      }
    }
    return count;
  }

  public getFps(): number {
    return this.currentFps;
  }

  public teleportPlayer(x: number, y: number, z: number): void {
    if (!this.playerCar) return;
    this.playerCar.x = x;
    this.playerCar.y = y;
    this.playerCar.z = z;
    this.playerCar.vx = 0;
    this.playerCar.vy = 0;
    this.playerCar.vz = 0;
    this.playerCar.speed = 0;
    this.playerCar.syncVisual(0, this.elapsedTime);
  }

  public handleDebugEvent(type: string, payload?: unknown): void {
    switch (type) {
      case 'eliminate_bots':
      case 'WIN_LEVEL': {
        for (let i = 0; i < this.cars.length; i++) {
          const car = this.cars[i];
          if (!car.isPlayer && car.status !== 'ELIMINATED') {
            car.status = 'ELIMINATED';
            car.rootGroup.visible = false;
          }
        }
        this.evaluateMatchOutcome();
        break;
      }
      case 'eliminate_player': {
        if (this.playerCar) {
          this.playerCar.status = 'ELIMINATED';
          this.playerCar.y = GAME_CONFIG.ELIMINATED_Y;
          this.playerCar.rootGroup.visible = false;
          this.evaluateMatchOutcome();
        }
        break;
      }
      case 'give_powerup': {
        if (this.playerCar && typeof payload === 'string') {
          const pType = payload as PowerUpType;
          this.playerCar.equippedPowerUp = pType;
          gameStore.getState().patchState({ equippedPowerUp: pType });
        }
        break;
      }
      case 'activate_powerup': {
        if (this.playerCar) {
          this.playerCar.usePowerUpPressed = true;
        }
        break;
      }
      case 'spawn_powerup': {
        const opts = (payload ?? {}) as {
          type?: PowerUpType;
          x?: number;
          z?: number;
        };
        this.powerUps.spawnPickup(this.arena, opts.type, opts.x, opts.z);
        break;
      }
      case 'trigger_warning': {
        this.arena.forceWarningNow();
        gameStore.getState().patchState({
          shrinkTimer: this.arena.shrinkTimer,
          isShrinkWarning: this.arena.isWarning,
        });
        break;
      }
      case 'shrink_arena': {
        this.arena.forceShrinkNow();
        gameStore.getState().patchState({
          shrinkTimer: this.arena.shrinkTimer,
          shrinkStage: this.arena.shrinkStage,
          currentHalfExtent: this.arena.currentHalfExtent,
          isShrinkWarning: this.arena.isWarning,
        });
        break;
      }
      default:
        break;
    }
  }

  public getDebugPlayer(): DebugPlayerTelemetry | null {
    const p = this.playerCar;
    if (!p) return null;
    return {
      id: p.id,
      name: p.name,
      archetype: p.archetype.key,
      status: p.status,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vy: p.vy,
      vz: p.vz,
      yaw: p.yaw,
      speed: p.speed,
      equippedPowerUp: p.equippedPowerUp,
      activePowerUp: p.activePowerUp,
      activePowerUpTimer: p.activePowerUpTimer,
    };
  }

  public getDebugArena(): DebugArenaTelemetry {
    const counts = this.arena.getTileCounts();
    return {
      currentHalfExtent: this.arena.currentHalfExtent,
      shrinkStage: this.arena.shrinkStage,
      maxShrinkStage: GAME_CONFIG.MAX_SHRINK_STAGE,
      shrinkTimer: this.arena.shrinkTimer,
      isWarning: this.arena.isWarning,
      activeTilesCount: counts.active,
      fallingTilesCount: counts.falling,
    };
  }

  public getDebugBots(): DebugBotTelemetry[] {
    const list: DebugBotTelemetry[] = [];
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.isPlayer) continue;
      list.push({
        id: c.id,
        name: c.name,
        archetype: c.archetype.key,
        status: c.status,
        aiState: c.aiState,
        x: c.x,
        y: c.y,
        z: c.z,
        vx: c.vx,
        vy: c.vy,
        vz: c.vz,
        yaw: c.yaw,
        speed: c.speed,
        equippedPowerUp: c.equippedPowerUp,
        activePowerUp: c.activePowerUp,
        activePowerUpTimer: c.activePowerUpTimer,
      });
    }
    return list;
  }

  public getDebugPowerUps() {
    return {
      pickups: this.powerUps.pickups.map((p) => ({
        id: p.id,
        type: p.type,
        x: p.x,
        z: p.z,
      })),
      projectiles: this.powerUps.projectiles.map((pr) => ({
        ownerId: pr.ownerId,
        x: pr.x,
        y: pr.y,
        z: pr.z,
        fuse: pr.fuse,
      })),
    };
  }

  private handleResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.cameraRig.resize(w / Math.max(1, h));
    this.renderer.setSize(w, h);
  }

  public dispose(): void {
    this.disposed = true;
    this.liveHudHandler = null;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResizeBound);
    this.syncTurboHum(false);
    sfx.dispose();
    this.input.dispose();
    this.arena.dispose();
    this.particles.dispose();
    this.powerUps.dispose();
    this.voidGrid.geometry.dispose();
    (this.voidGrid.material as THREE.Material).dispose();
    this.voidRing.geometry.dispose();
    (this.voidRing.material as THREE.Material).dispose();
    this.voidStars.geometry.dispose();
    (this.voidStars.material as THREE.Material).dispose();
    for (let i = 0; i < this.cars.length; i++) {
      this.cars[i].dispose();
    }
    this.assetLoader.dispose();
    this.renderer.dispose();
  }
}
