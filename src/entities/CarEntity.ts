import * as THREE from 'three';
import type { ArchetypeSpec } from '../config/archetypes';
import type { ActiveBuffType, PowerUpType } from '../state/gameStore';
import { PLAYER_STYLE } from '../config/gameConfig';
import { ProceduralMeshes } from '../assets/ProceduralMeshes';
import {
  disposeDisposableObjectTree,
  type AssetLoader,
} from '../assets/AssetLoader';

export type CarStatus = 'ACTIVE' | 'FALLING' | 'ELIMINATED';

export class CarEntity {
  public readonly id: number;
  public readonly name: string;
  public readonly isPlayer: boolean;
  public readonly archetype: ArchetypeSpec;
  public readonly colorHex: number;

  // Physics state (XZ plane + -Y fall)
  public x = 0;
  public y = 0;
  public z = 0;
  public vx = 0;
  public vy = 0;
  public vz = 0;
  public yaw = 0; // 0 = facing -Z
  public speed = 0;
  public forwardSpeed = 0;
  public lateralSpeed = 0;

  // Visual tilt & tumble
  public pitchTilt = 0;
  public rollTilt = 0;
  public fallRotVelX = 0;
  public fallRotVelZ = 0;

  // Combat & Status
  public status: CarStatus = 'ACTIVE';
  public knockbackTimer = 0;
  public lastAttackerId: number | null = null;
  public lastAttackerTimer = 0;

  // Power-Ups
  public equippedPowerUp: PowerUpType | null = null;
  public activePowerUp: ActiveBuffType | null = null;
  public activePowerUpTimer = 0;
  public turboParticleAccum = 0;

  // Inputs
  public throttleInput = 0;
  public steerInput = 0;
  public usePowerUpPressed = false;

  // AI telemetry label
  public aiState: 'SURVIVE' | 'COLLECT' | 'ATTACK' | 'HUMAN' = 'HUMAN';

  // Scene hierarchy
  public readonly rootGroup = new THREE.Group();
  private readonly tiltGroup = new THREE.Group();
  private carModel: THREE.Group;
  private readonly anchorVisual: THREE.Group;
  private readonly turboVisual: THREE.Group;
  private playerRingMesh: THREE.Mesh | null = null;
  private playerBeaconMesh: THREE.Mesh | null = null;

  constructor(
    id: number,
    name: string,
    isPlayer: boolean,
    archetype: ArchetypeSpec,
    colorHex: number,
    assetLoader: AssetLoader
  ) {
    this.id = id;
    this.name = name;
    this.isPlayer = isPlayer;
    this.archetype = archetype;
    this.colorHex = colorHex;
    this.aiState = isPlayer ? 'HUMAN' : 'ATTACK';

    this.carModel = assetLoader.instantiateCar(archetype.key, colorHex);
    this.tiltGroup.add(this.carModel);
    this.rootGroup.add(this.tiltGroup);

    this.anchorVisual = ProceduralMeshes.createAnchorAura();
    this.anchorVisual.visible = false;
    this.rootGroup.add(this.anchorVisual);

    this.turboVisual = ProceduralMeshes.createTurboAura();
    this.turboVisual.visible = false;
    this.tiltGroup.add(this.turboVisual);

    if (isPlayer) {
      this.createPlayerMarkers(archetype.radius);
    }
  }

  public refreshCarModel(assetLoader: AssetLoader): void {
    this.tiltGroup.remove(this.carModel);
    disposeDisposableObjectTree(this.carModel);
    this.carModel = assetLoader.instantiateCar(this.archetype.key, this.colorHex);
    this.tiltGroup.add(this.carModel);
  }

  private createPlayerMarkers(radius: number): void {
    const ringGeo = new THREE.RingGeometry(radius + 0.25, radius + 0.48, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: PLAYER_STYLE.ringHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    });
    ringMat.userData.disposable = true;
    this.playerRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.playerRingMesh.userData.disposable = true;
    this.playerRingMesh.rotation.x = -Math.PI / 2;
    this.playerRingMesh.position.y = 0.05;
    this.rootGroup.add(this.playerRingMesh);

    const beaconGeo = new THREE.ConeGeometry(0.28, 0.52, 4);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0x00ffff,
      toneMapped: false,
    });
    beaconMat.userData.disposable = true;
    this.playerBeaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
    this.playerBeaconMesh.userData.disposable = true;
    this.playerBeaconMesh.rotation.x = Math.PI; // points down toward player car
    this.playerBeaconMesh.position.y = 2.15;
    this.rootGroup.add(this.playerBeaconMesh);
  }

  public resetAt(x: number, z: number, yaw: number): void {
    this.x = x;
    this.y = 0;
    this.z = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = yaw;
    this.speed = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.pitchTilt = 0;
    this.rollTilt = 0;
    this.fallRotVelX = 0;
    this.fallRotVelZ = 0;
    this.status = 'ACTIVE';
    this.knockbackTimer = 0;
    this.lastAttackerId = null;
    this.lastAttackerTimer = 0;
    this.equippedPowerUp = null;
    this.activePowerUp = null;
    this.activePowerUpTimer = 0;
    this.turboParticleAccum = 0;
    this.throttleInput = 0;
    this.steerInput = 0;
    this.usePowerUpPressed = false;
    this.rootGroup.visible = true;
    this.syncVisual(0, 0);
  }

  public setLastAttacker(attackerId: number, memoryDuration: number): void {
    if (attackerId === this.id) return;
    this.lastAttackerId = attackerId;
    this.lastAttackerTimer = memoryDuration;
  }

  public syncVisual(dt: number, elapsedTime: number): void {
    this.rootGroup.position.set(this.x, this.y, this.z);
    this.rootGroup.rotation.y = this.yaw;
    this.tiltGroup.rotation.set(this.pitchTilt, 0, this.rollTilt);

    const isAnchor = this.activePowerUp === 'ANCHOR' && this.status === 'ACTIVE';
    this.anchorVisual.visible = isAnchor;
    if (isAnchor) {
      this.anchorVisual.rotation.y += dt * 2.6;
    }

    const isTurbo = this.activePowerUp === 'TURBO' && this.status === 'ACTIVE';
    this.turboVisual.visible = isTurbo;
    if (isTurbo) {
      const pulse = 0.85 + 0.3 * Math.sin(elapsedTime * 35);
      this.turboVisual.scale.set(1, 1, pulse);
    }

    if (this.playerRingMesh) {
      this.playerRingMesh.visible = this.status === 'ACTIVE';
      const pulse = 1.0 + 0.06 * Math.sin(elapsedTime * 5.0);
      this.playerRingMesh.scale.set(pulse, pulse, 1);
    }
    if (this.playerBeaconMesh) {
      this.playerBeaconMesh.visible = this.status !== 'ELIMINATED';
      this.playerBeaconMesh.position.y = 2.15 + Math.sin(elapsedTime * 4.5) * 0.16;
      this.playerBeaconMesh.rotation.y = elapsedTime * 2.2;
    }
  }

  public dispose(): void {
    disposeDisposableObjectTree(this.rootGroup);
  }
}
