import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import type { CarEntity } from '../entities/CarEntity';

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;

  private shakeIntensity = 0;
  private shakeTime = 0;
  private menuOrbitAngle = 0.65;

  // Scratch vectors (Zero GC)
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();
  private readonly currentLookAt = new THREE.Vector3();
  private initializedLookAt = false;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(
      GAME_CONFIG.CAMERA_BASE_FOV,
      aspect,
      0.2,
      260
    );
    this.camera.position.set(0, 22, 34);
    this.camera.lookAt(0, 0, 0);
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(1.2, Math.max(this.shakeIntensity, amount));
  }

  public resetBehindCar(car: CarEntity): void {
    const fwdX = -Math.sin(car.yaw);
    const fwdZ = -Math.cos(car.yaw);
    this.camera.position.set(
      car.x - fwdX * GAME_CONFIG.CAMERA_DISTANCE,
      car.y + GAME_CONFIG.CAMERA_HEIGHT,
      car.z - fwdZ * GAME_CONFIG.CAMERA_DISTANCE
    );
    this.currentLookAt.set(
      car.x + fwdX * GAME_CONFIG.CAMERA_LOOK_AHEAD,
      car.y + 0.8,
      car.z + fwdZ * GAME_CONFIG.CAMERA_LOOK_AHEAD
    );
    this.camera.lookAt(this.currentLookAt);
    this.camera.fov = GAME_CONFIG.CAMERA_BASE_FOV;
    this.camera.updateProjectionMatrix();
    this.shakeIntensity = 0;
    this.initializedLookAt = true;
  }

  public updateMenuOrbit(dt: number): void {
    this.menuOrbitAngle += dt * 0.22;
    const radius = 34;
    this.desiredPos.set(
      Math.sin(this.menuOrbitAngle) * radius,
      19,
      Math.cos(this.menuOrbitAngle) * radius
    );
    this.camera.position.lerp(this.desiredPos, Math.min(1, dt * 3));
    this.currentLookAt.set(0, 0, 0);
    this.camera.lookAt(this.currentLookAt);
  }

  public updateFollow(dt: number, player: CarEntity | null): void {
    if (!player) {
      this.updateMenuOrbit(dt);
      return;
    }

    if (player.status === 'ACTIVE') {
      const fwdX = -Math.sin(player.yaw);
      const fwdZ = -Math.cos(player.yaw);

      const speedNorm = Math.min(1.4, player.speed / 22.0);
      const dist = GAME_CONFIG.CAMERA_DISTANCE + speedNorm * 1.25;
      const height = GAME_CONFIG.CAMERA_HEIGHT + speedNorm * 0.55;

      this.desiredPos.set(
        player.x - fwdX * dist,
        player.y + height,
        player.z - fwdZ * dist
      );
      this.desiredLookAt.set(
        player.x + fwdX * GAME_CONFIG.CAMERA_LOOK_AHEAD,
        player.y + 0.9,
        player.z + fwdZ * GAME_CONFIG.CAMERA_LOOK_AHEAD
      );

      const targetFov =
        GAME_CONFIG.CAMERA_BASE_FOV +
        Math.min(1, speedNorm) *
          (GAME_CONFIG.CAMERA_MAX_FOV - GAME_CONFIG.CAMERA_BASE_FOV);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
        this.camera.updateProjectionMatrix();
      }
    } else {
      // Player falling or eliminated: keep watching the fall/arena smoothly
      this.desiredPos.set(
        player.x * 0.7 + 12,
        Math.max(9, player.y + 12),
        player.z * 0.7 + 14
      );
      this.desiredLookAt.set(
        player.x * 0.65,
        Math.max(-4, player.y),
        player.z * 0.65
      );
    }

    if (!this.initializedLookAt) {
      this.currentLookAt.copy(this.desiredLookAt);
      this.initializedLookAt = true;
    }

    const posAlpha = 1 - Math.exp(-7.5 * dt);
    const lookAlpha = 1 - Math.exp(-11.0 * dt);
    this.camera.position.lerp(this.desiredPos, posAlpha);
    this.currentLookAt.lerp(this.desiredLookAt, lookAlpha);

    // Camera Shake
    if (this.shakeIntensity > 0.005) {
      this.shakeTime += dt * 48;
      const sx = Math.sin(this.shakeTime * 1.13) * this.shakeIntensity;
      const sy = Math.cos(this.shakeTime * 1.47) * this.shakeIntensity * 0.75;
      this.camera.position.x += sx;
      this.camera.position.y += sy;
      this.shakeIntensity *= Math.exp(-9.0 * dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.lookAt(this.currentLookAt);
  }
}
