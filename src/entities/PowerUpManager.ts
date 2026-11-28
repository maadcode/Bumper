import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { PowerUpType } from '../state/gameStore';
import {
  disposeDisposableObjectTree,
  type AssetLoader,
} from '../assets/AssetLoader';
import type { CarEntity } from '../entities/CarEntity';
import type { ArenaManager } from '../entities/ArenaManager';
import type { ParticlePool } from '../entities/ParticlePool';
import type { PhysicsEngine } from '../physics/PhysicsEngine';
import { sfx } from '../audio/sfx';
import type { CameraRig } from '../core/CameraRig';

export interface ActivePickup {
  id: number;
  type: PowerUpType;
  x: number;
  z: number;
  mesh: THREE.Group;
  padRing: THREE.Mesh;
  age: number;
}

interface ActiveProjectile {
  ownerId: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  mesh: THREE.Group;
}

interface ShockwaveEffect {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  duration: number;
}

const POWERUP_TYPES: PowerUpType[] = ['GRENADE', 'TURBO', 'ANCHOR'];

export class PowerUpManager {
  private readonly scene: THREE.Scene;
  private readonly assetLoader: AssetLoader;

  public readonly pickups: ActivePickup[] = [];
  public readonly projectiles: ActiveProjectile[] = [];
  private readonly shockwaves: ShockwaveEffect[] = [];

  private spawnTimer: number = GAME_CONFIG.POWERUP_INITIAL_DELAY;
  private nextPickupId = 1;

  private readonly sharedPadGeo = new THREE.RingGeometry(0.68, 0.92, 24);
  private readonly sharedShockGeo = new THREE.SphereGeometry(1, 20, 16);

  constructor(scene: THREE.Scene, assetLoader: AssetLoader) {
    this.scene = scene;
    this.assetLoader = assetLoader;
  }

  public reset(): void {
    for (let i = 0; i < this.pickups.length; i++) {
      this.removePickupVisual(this.pickups[i]);
    }
    this.pickups.length = 0;

    for (let i = 0; i < this.projectiles.length; i++) {
      this.removeProjectileVisual(this.projectiles[i]);
    }
    this.projectiles.length = 0;

    for (let i = 0; i < this.shockwaves.length; i++) {
      this.scene.remove(this.shockwaves[i].mesh);
      this.shockwaves[i].material.dispose();
    }
    this.shockwaves.length = 0;

    this.spawnTimer = GAME_CONFIG.POWERUP_INITIAL_DELAY;
    this.nextPickupId = 1;
  }

  public spawnPickup(
    arena: ArenaManager,
    forcedType?: PowerUpType,
    forcedX?: number,
    forcedZ?: number
  ): ActivePickup | null {
    if (this.pickups.length >= GAME_CONFIG.POWERUP_MAX_ACTIVE && !forcedType) {
      return null;
    }

    const type =
      forcedType ??
      POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];

    const safeExtent = Math.max(
      2.2,
      arena.getSafeHalfExtent() * GAME_CONFIG.POWERUP_SAFE_RATIO
    );
    const x =
      forcedX !== undefined ? forcedX : (Math.random() * 2 - 1) * safeExtent;
    const z =
      forcedZ !== undefined ? forcedZ : (Math.random() * 2 - 1) * safeExtent;

    const mesh = this.assetLoader.instantiatePowerUp(type);
    mesh.position.set(x, 0.85, z);
    this.scene.add(mesh);

    const ringColor =
      type === 'GRENADE' ? 0xff4d4d : type === 'TURBO' ? 0xff9f1c : 0x38bdf8;
    const padMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      toneMapped: false,
    });
    padMat.userData.disposable = true;
    const padRing = new THREE.Mesh(this.sharedPadGeo, padMat);
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(x, 0.04, z);
    this.scene.add(padRing);

    const pickup: ActivePickup = {
      id: this.nextPickupId++,
      type,
      x,
      z,
      mesh,
      padRing,
      age: 0,
    };
    this.pickups.push(pickup);
    return pickup;
  }

  public refreshVisuals(): void {
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      const nextMesh = this.assetLoader.instantiatePowerUp(p.type);
      nextMesh.position.copy(p.mesh.position);
      nextMesh.rotation.copy(p.mesh.rotation);
      this.scene.remove(p.mesh);
      disposeDisposableObjectTree(p.mesh);
      p.mesh = nextMesh;
      this.scene.add(nextMesh);
    }

    for (let i = 0; i < this.projectiles.length; i++) {
      const proj = this.projectiles[i];
      const nextMesh = this.assetLoader.instantiateProjectileGrenade();
      nextMesh.position.copy(proj.mesh.position);
      nextMesh.rotation.copy(proj.mesh.rotation);
      this.scene.remove(proj.mesh);
      disposeDisposableObjectTree(proj.mesh);
      proj.mesh = nextMesh;
      this.scene.add(nextMesh);
    }
  }

  public update(
    dt: number,
    isPlaying: boolean,
    cars: CarEntity[],
    arena: ArenaManager,
    physics: PhysicsEngine,
    particles: ParticlePool,
    cameraRig: CameraRig,
    onPowerUpUsed: (car: CarEntity, type: PowerUpType) => void
  ): void {
    // Update shockwave animations
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      const t = Math.min(1, sw.age / sw.duration);
      const radius = 0.5 + (GAME_CONFIG.GRENADE_BLAST_RADIUS - 0.5) * t;
      sw.mesh.scale.setScalar(radius);
      sw.material.opacity = 0.55 * (1 - t);
      if (sw.age >= sw.duration) {
        this.scene.remove(sw.mesh);
        sw.material.dispose();
        this.shockwaves.splice(i, 1);
      }
    }

    if (!isPlaying) return;

    // 1. Periodic safe spawning
    if (this.pickups.length < GAME_CONFIG.POWERUP_MAX_ACTIVE) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnPickup(arena);
        this.spawnTimer = GAME_CONFIG.POWERUP_SPAWN_INTERVAL;
      }
    }

    // 2. Animate & remove pickups outside current arena; handle pickup collection
    const pickupRadSq =
      GAME_CONFIG.POWERUP_PICKUP_RADIUS * GAME_CONFIG.POWERUP_PICKUP_RADIUS;

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += dt;

      // Drop pickup if arena shrunk beneath it
      if (
        Math.abs(p.x) > arena.currentHalfExtent - 0.5 ||
        Math.abs(p.z) > arena.currentHalfExtent - 0.5
      ) {
        this.removePickupVisual(p);
        this.pickups.splice(i, 1);
        continue;
      }

      p.mesh.position.y = 0.85 + Math.sin(p.age * 3.5) * 0.16;
      p.mesh.rotation.y += dt * 2.2;
      const ringPulse = 0.92 + 0.14 * Math.sin(p.age * 5.0);
      p.padRing.scale.set(ringPulse, ringPulse, 1);

      let collected = false;
      for (let c = 0; c < cars.length; c++) {
        const car = cars[c];
        if (car.status !== 'ACTIVE' || car.equippedPowerUp !== null) continue;
        const dx = car.x - p.x;
        const dz = car.z - p.z;
        if (dx * dx + dz * dz <= pickupRadSq) {
          car.equippedPowerUp = p.type;
          const burstColor =
            p.type === 'GRENADE'
              ? 0xff4d4d
              : p.type === 'TURBO'
                ? 0xff9f1c
                : 0x38bdf8;
          particles.spawnSplash(p.x, 0.7, p.z, burstColor, 14);
          if (car.isPlayer) {
            sfx.playPickup();
          }
          this.removePickupVisual(p);
          this.pickups.splice(i, 1);
          collected = true;
          break;
        }
      }
      if (collected) continue;
    }

    // 3. Process car active buffs & ability triggers
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.status !== 'ACTIVE') continue;

      if (car.activePowerUp !== null) {
        car.activePowerUpTimer -= dt;
        if (car.activePowerUp === 'TURBO') {
          car.turboParticleAccum += dt;
          if (car.turboParticleAccum >= 0.03) {
            car.turboParticleAccum = 0;
            const fwdX = -Math.sin(car.yaw);
            const fwdZ = -Math.cos(car.yaw);
            const backX = -fwdX;
            const backZ = -fwdZ;
            particles.spawnTurboFlame(
              car.x + backX * 1.15,
              0.45,
              car.z + backZ * 1.15,
              backX,
              backZ,
              2
            );
          }
        }
        if (car.activePowerUpTimer <= 0) {
          car.activePowerUp = null;
          car.activePowerUpTimer = 0;
        }
      }

      if (car.usePowerUpPressed) {
        car.usePowerUpPressed = false;
        if (car.equippedPowerUp !== null) {
          const used = car.equippedPowerUp;
          car.equippedPowerUp = null;
          this.activateAbility(car, used);
          onPowerUpUsed(car, used);
        }
      }
    }

    // 4. Update parabolic Grenade projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.fuse += dt;
      proj.vy -= GAME_CONFIG.GRENADE_GRAVITY * dt;
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.z += proj.vz * dt;
      proj.mesh.position.set(proj.x, proj.y, proj.z);
      proj.mesh.rotation.x += dt * 10;
      proj.mesh.rotation.z += dt * 7;

      let shouldDetonate = proj.fuse >= GAME_CONFIG.GRENADE_FUSE_TIME;

      // Hit arena floor
      if (
        !shouldDetonate &&
        proj.y <= 0.25 &&
        Math.abs(proj.x) <= arena.currentHalfExtent &&
        Math.abs(proj.z) <= arena.currentHalfExtent
      ) {
        proj.y = 0.25;
        shouldDetonate = true;
      }

      // Direct hit on any rival car
      if (!shouldDetonate) {
        for (let c = 0; c < cars.length; c++) {
          const car = cars[c];
          if (car.status !== 'ACTIVE') continue;
          if (car.id === proj.ownerId) continue;

          const hitR = car.archetype.radius + 0.35;
          const dx = car.x - proj.x;
          const dz = car.z - proj.z;
          if (dx * dx + dz * dz <= hitR * hitR && proj.y <= 1.6) {
            shouldDetonate = true;
            break;
          }
        }
      }

      if (shouldDetonate) {
        this.detonateGrenade(
          proj,
          cars,
          physics,
          particles,
          cameraRig
        );
        this.removeProjectileVisual(proj);
        this.projectiles.splice(i, 1);
      } else if (proj.y < -15) {
        this.removeProjectileVisual(proj);
        this.projectiles.splice(i, 1);
      }
    }
  }

  public activateAbility(
    car: CarEntity,
    type: PowerUpType
  ): void {
    if (type === 'GRENADE') {
      const fwdX = -Math.sin(car.yaw);
      const fwdZ = -Math.cos(car.yaw);
      const launchSpeed =
        Math.max(0, car.forwardSpeed) + GAME_CONFIG.GRENADE_EXTRA_FORWARD_SPEED;

      const mesh = this.assetLoader.instantiateProjectileGrenade();
      const startX = car.x + fwdX * (car.archetype.radius + 0.35);
      const startY = 0.85;
      const startZ = car.z + fwdZ * (car.archetype.radius + 0.35);
      mesh.position.set(startX, startY, startZ);
      this.scene.add(mesh);

      this.projectiles.push({
        ownerId: car.id,
        x: startX,
        y: startY,
        z: startZ,
        vx: fwdX * launchSpeed,
        vy: GAME_CONFIG.GRENADE_UP_SPEED,
        vz: fwdZ * launchSpeed,
        fuse: 0,
        mesh,
      });
    } else if (type === 'TURBO') {
      car.activePowerUp = 'TURBO';
      car.activePowerUpTimer = GAME_CONFIG.TURBO_DURATION;
      sfx.playTurboStart();
    } else {
      car.activePowerUp = 'ANCHOR';
      car.activePowerUpTimer = GAME_CONFIG.ANCHOR_DURATION;
      sfx.playAnchorActivate();
    }
  }

  private detonateGrenade(
    proj: ActiveProjectile,
    cars: CarEntity[],
    physics: PhysicsEngine,
    particles: ParticlePool,
    cameraRig: CameraRig
  ): void {
    const blastY = Math.max(0.25, proj.y);
    particles.spawnExplosion(proj.x, blastY, proj.z, 36);
    sfx.playExplosion();

    const mat = new THREE.MeshBasicMaterial({
      color: 0xff6d00,
      transparent: true,
      opacity: 0.55,
      wireframe: false,
      depthWrite: false,
      toneMapped: false,
    });
    const swMesh = new THREE.Mesh(this.sharedShockGeo, mat);
    swMesh.position.set(proj.x, blastY, proj.z);
    swMesh.scale.setScalar(0.5);
    this.scene.add(swMesh);
    this.shockwaves.push({
      mesh: swMesh,
      material: mat,
      age: 0,
      duration: 0.34,
    });

    const maxR = GAME_CONFIG.GRENADE_BLAST_RADIUS;
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      if (car.status !== 'ACTIVE') continue;
      // Never push the launcher
      if (car.id === proj.ownerId) {
        if (car.isPlayer) {
          cameraRig.addShake(0.32);
        }
        continue;
      }

      const dx = car.x - proj.x;
      const dz = car.z - proj.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= maxR) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        const falloff = 1 - (dist / maxR) * 0.6;
        const impulse = GAME_CONFIG.GRENADE_MAX_IMPULSE * falloff;
        physics.applyExternalKnockback(car, nx, nz, impulse, proj.ownerId);

        if (car.isPlayer) {
          cameraRig.addShake(0.75 * falloff);
        }
      }
    }
  }

  private removePickupVisual(p: ActivePickup): void {
    this.scene.remove(p.mesh);
    this.scene.remove(p.padRing);
    disposeDisposableObjectTree(p.mesh);
    disposeDisposableObjectTree(p.padRing);
  }

  private removeProjectileVisual(proj: ActiveProjectile): void {
    this.scene.remove(proj.mesh);
    disposeDisposableObjectTree(proj.mesh);
  }

  public dispose(): void {
    this.reset();
    this.sharedPadGeo.dispose();
    this.sharedShockGeo.dispose();
  }
}
