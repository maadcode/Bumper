import { GAME_CONFIG } from '../config/gameConfig';
import type { CarEntity } from '../entities/CarEntity';
import type { ArenaManager } from '../entities/ArenaManager';
import type { ParticlePool } from '../entities/ParticlePool';
import { sfx } from '../audio/sfx';
import type { CameraRig } from '../core/CameraRig';

export interface PhysicsCallbacks {
  onCollision: (a: CarEntity, b: CarEntity, impactSpeed: number) => void;
  onCarFall: (car: CarEntity) => void;
  onCarEliminated: (car: CarEntity) => void;
}

export class PhysicsEngine {
  public step(
    rawDt: number,
    cars: CarEntity[],
    arena: ArenaManager,
    particles: ParticlePool,
    cameraRig: CameraRig,
    callbacks: PhysicsCallbacks
  ): void {
    const dt = Math.min(rawDt, GAME_CONFIG.MAX_DT);
    if (dt <= 0) return;

    const count = cars.length;

    // 1. Update timers & integrate movement for each car
    for (let i = 0; i < count; i++) {
      const car = cars[i];
      if (car.status === 'ELIMINATED') continue;

      if (car.knockbackTimer > 0) {
        car.knockbackTimer = Math.max(0, car.knockbackTimer - dt);
      }
      if (car.lastAttackerTimer > 0) {
        car.lastAttackerTimer = Math.max(0, car.lastAttackerTimer - dt);
        if (car.lastAttackerTimer === 0) {
          car.lastAttackerId = null;
        }
      }

      if (car.status === 'ACTIVE') {
        this.stepActiveCar(car, dt);
      } else if (car.status === 'FALLING') {
        this.stepFallingCar(car, dt, callbacks);
      }
    }

    // 2. Circle-Circle elastic collisions in XZ plane
    for (let i = 0; i < count; i++) {
      const a = cars[i];
      if (a.status !== 'ACTIVE') continue;

      for (let j = i + 1; j < count; j++) {
        const b = cars[j];
        if (b.status !== 'ACTIVE') continue;

        this.resolveCarCollision(
          a,
          b,
          particles,
          cameraRig,
          callbacks
        );
      }
    }

    // 3. Edge detection -> transition ACTIVE to FALLING
    const halfExtent = arena.currentHalfExtent;
    for (let i = 0; i < count; i++) {
      const car = cars[i];
      if (car.status !== 'ACTIVE') continue;

      if (Math.abs(car.x) > halfExtent || Math.abs(car.z) > halfExtent) {
        car.status = 'FALLING';
        car.vy = -0.75;
        // Tumble rotation biased toward edge direction
        car.fallRotVelX =
          car.z > halfExtent ? 3.5 : car.z < -halfExtent ? -3.5 : (Math.random() - 0.5) * 3.0;
        car.fallRotVelZ =
          car.x > halfExtent ? -3.5 : car.x < -halfExtent ? 3.5 : (Math.random() - 0.5) * 3.0;
        sfx.playFall();
        callbacks.onCarFall(car);
      }
    }
  }

  private stepActiveCar(car: CarEntity, dt: number): void {
    const isTurbo = car.activePowerUp === 'TURBO';
    const isAnchor = car.activePowerUp === 'ANCHOR';

    const maxSpeed =
      car.archetype.maxSpeed * (isTurbo ? GAME_CONFIG.TURBO_SPEED_MULT : 1.0);
    const accel =
      car.archetype.accel * (isTurbo ? GAME_CONFIG.TURBO_ACCEL_MULT : 1.0);
    const turnSpeed =
      car.archetype.turnSpeed * (isAnchor ? GAME_CONFIG.ANCHOR_TURN_MULT : 1.0);

    // Steering responsiveness
    const speedFactor = 0.72 + 0.28 * Math.min(1, car.speed / 6.0);
    car.yaw += car.steerInput * turnSpeed * speedFactor * dt;

    // Facing basis (-Z forward, +Y up)
    const fwdX = -Math.sin(car.yaw);
    const fwdZ = -Math.cos(car.yaw);
    const rightX = Math.cos(car.yaw);
    const rightZ = -Math.sin(car.yaw);

    // Decompose velocity into forward & lateral components
    let fwdVel = car.vx * fwdX + car.vz * fwdZ;
    let latVel = car.vx * rightX + car.vz * rightZ;

    // Engine thrust only caps own engine speed (never truncates external knockback!)
    if (car.throttleInput > 0) {
      if (fwdVel < maxSpeed) {
        fwdVel = Math.min(maxSpeed, fwdVel + car.throttleInput * accel * dt);
      } else {
        fwdVel *= Math.exp(-0.75 * dt);
      }
    } else if (car.throttleInput < 0) {
      const revMax = -maxSpeed * GAME_CONFIG.REVERSE_SPEED_RATIO;
      const brakeAccel =
        fwdVel > 0 ? accel * GAME_CONFIG.BRAKE_MULT : accel * 0.85;
      if (fwdVel > revMax) {
        fwdVel = Math.max(revMax, fwdVel + car.throttleInput * brakeAccel * dt);
      } else {
        fwdVel *= Math.exp(-0.75 * dt);
      }
    } else {
      fwdVel *= Math.exp(-GAME_CONFIG.COAST_DRAG * dt);
    }

    // Controlled drift: lateral friction drops to 30% during knockback hit-stun
    const hitStunMult =
      car.knockbackTimer > 0 ? GAME_CONFIG.HIT_STUN_FRICTION_MULT : 1.0;
    const effectiveLatFriction = car.archetype.lateralFriction * hitStunMult;
    latVel *= Math.exp(-effectiveLatFriction * dt);

    // Reconstruct XZ velocity
    car.vx = fwdX * fwdVel + rightX * latVel;
    car.vz = fwdZ * fwdVel + rightZ * latVel;
    car.forwardSpeed = fwdVel;
    car.lateralSpeed = latVel;
    car.speed = Math.hypot(car.vx, car.vz);

    // Integrate XZ position
    car.x += car.vx * dt;
    car.z += car.vz * dt;

    // Subtle arcade suspension lean
    const targetPitch = -car.throttleInput * 0.06;
    const targetRoll = -car.steerInput * Math.min(1, car.speed / 12.0) * 0.14;
    const tiltAlpha = Math.min(1, 10 * dt);
    car.pitchTilt += (targetPitch - car.pitchTilt) * tiltAlpha;
    car.rollTilt += (targetRoll - car.rollTilt) * tiltAlpha;
  }

  private stepFallingCar(
    car: CarEntity,
    dt: number,
    callbacks: PhysicsCallbacks
  ): void {
    car.vy -= GAME_CONFIG.GRAVITY * dt;
    car.x += car.vx * dt;
    car.y += car.vy * dt;
    car.z += car.vz * dt;
    car.pitchTilt += car.fallRotVelX * dt;
    car.rollTilt += car.fallRotVelZ * dt;

    if (car.y <= GAME_CONFIG.ELIMINATED_Y) {
      car.status = 'ELIMINATED';
      car.rootGroup.visible = false;
      callbacks.onCarEliminated(car);
    }
  }

  private resolveCarCollision(
    a: CarEntity,
    b: CarEntity,
    particles: ParticlePool,
    cameraRig: CameraRig,
    callbacks: PhysicsCallbacks
  ): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const minDist = a.archetype.radius + b.archetype.radius;
    const distSq = dx * dx + dz * dz;

    if (distSq >= minDist * minDist) return;

    let nx = 1;
    let nz = 0;
    let dist = 0;
    if (distSq > 1e-6) {
      dist = Math.sqrt(distSq);
      nx = dx / dist;
      nz = dz / dist;
    }

    const mA =
      a.archetype.mass *
      (a.activePowerUp === 'ANCHOR' ? GAME_CONFIG.ANCHOR_MASS_MULT : 1.0);
    const mB =
      b.archetype.mass *
      (b.activePowerUp === 'ANCHOR' ? GAME_CONFIG.ANCHOR_MASS_MULT : 1.0);
    const invMA = 1 / mA;
    const invMB = 1 / mB;
    const invMassSum = invMA + invMB;

    // Positional penetration resolution
    const overlap = minDist - dist;
    if (overlap > 0) {
      const ratioA = invMA / invMassSum;
      const ratioB = invMB / invMassSum;
      a.x -= nx * overlap * ratioA;
      a.z -= nz * overlap * ratioA;
      b.x += nx * overlap * ratioB;
      b.z += nz * overlap * ratioB;
    }

    // Relative velocity along contact normal
    const rvx = b.vx - a.vx;
    const rvz = b.vz - a.vz;
    const vn = rvx * nx + rvz * nz;

    if (vn < 0) {
      const hasTurbo =
        a.activePowerUp === 'TURBO' || b.activePowerUp === 'TURBO';
      const e = hasTurbo
        ? GAME_CONFIG.RESTITUTION_TURBO
        : GAME_CONFIG.RESTITUTION_BASE;

      let j = (-(1 + e) * vn) / invMassSum;
      const minJ = GAME_CONFIG.MIN_BOUNCE_DELTA_V / invMassSum;
      if (j < minJ) {
        j = minJ;
      }

      let dvAx = -j * invMA * nx;
      let dvAz = -j * invMA * nz;
      let dvBx = j * invMB * nx;
      let dvBz = j * invMB * nz;

      if (a.activePowerUp === 'ANCHOR') {
        dvAx *= GAME_CONFIG.ANCHOR_KNOCKBACK_TAKEN;
        dvAz *= GAME_CONFIG.ANCHOR_KNOCKBACK_TAKEN;
      }
      if (b.activePowerUp === 'ANCHOR') {
        dvBx *= GAME_CONFIG.ANCHOR_KNOCKBACK_TAKEN;
        dvBz *= GAME_CONFIG.ANCHOR_KNOCKBACK_TAKEN;
      }

      a.vx += dvAx;
      a.vz += dvAz;
      b.vx += dvBx;
      b.vz += dvBz;

      a.speed = Math.hypot(a.vx, a.vz);
      b.speed = Math.hypot(b.vx, b.vz);

      // Hit-stun window preserves knockback momentum against lateral grip
      a.knockbackTimer = GAME_CONFIG.HIT_STUN_DURATION;
      b.knockbackTimer = GAME_CONFIG.HIT_STUN_DURATION;

      a.setLastAttacker(b.id, GAME_CONFIG.LAST_ATTACKER_MEMORY);
      b.setLastAttacker(a.id, GAME_CONFIG.LAST_ATTACKER_MEMORY);

      const impactSpeed = Math.abs(vn);
      const midX = a.x + nx * a.archetype.radius;
      const midZ = a.z + nz * a.archetype.radius;
      const sparkCount = Math.min(20, Math.max(8, Math.round(impactSpeed * 0.7)));

      particles.spawnSparks(midX, 0.55, midZ, sparkCount, impactSpeed);
      const impactIntensity = Math.min(1.4, Math.max(0.2, impactSpeed / 22));
      sfx.playCollision(impactIntensity);

      if (a.isPlayer || b.isPlayer) {
        cameraRig.addShake(Math.min(0.65, 0.14 + impactSpeed * 0.022));
      }

      callbacks.onCollision(a, b, impactSpeed);
    }
  }

  public applyExternalKnockback(
    car: CarEntity,
    dirX: number,
    dirZ: number,
    impulse: number,
    attackerId: number | null
  ): void {
    if (car.status !== 'ACTIVE') return;
    const resist =
      car.activePowerUp === 'ANCHOR' ? GAME_CONFIG.ANCHOR_KNOCKBACK_TAKEN : 1.0;
    const deltaV = (impulse / car.archetype.mass) * resist;

    car.vx += dirX * deltaV;
    car.vz += dirZ * deltaV;
    car.speed = Math.hypot(car.vx, car.vz);
    car.knockbackTimer = GAME_CONFIG.HIT_STUN_DURATION;

    if (attackerId !== null) {
      car.setLastAttacker(attackerId, GAME_CONFIG.LAST_ATTACKER_MEMORY);
    }
  }
}
