import * as THREE from 'three';
import { GAME_CONFIG } from '../config/gameConfig';
import { sfx } from '../audio/sfx';

export type TileStatus = 'ACTIVE' | 'WARNING' | 'FALLING' | 'GONE';

interface ArenaTile {
  mesh: THREE.Mesh;
  baseMaterial: THREE.MeshStandardMaterial;
  ring: number;
  baseX: number;
  baseZ: number;
  status: TileStatus;
  vy: number;
  vx: number;
  vz: number;
  rotVx: number;
  rotVz: number;
}

export class ArenaManager {
  public readonly group = new THREE.Group();

  public currentHalfExtent: number = GAME_CONFIG.INITIAL_HALF_EXTENT;
  public shrinkStage = 0;
  public shrinkTimer: number = GAME_CONFIG.SHRINK_INTERVAL;
  public isWarning = false;

  private readonly tiles: ArenaTile[] = [];
  private readonly sharedTileGeo: THREE.BoxGeometry;
  private readonly darkTileMat: THREE.MeshStandardMaterial;
  private readonly lightTileMat: THREE.MeshStandardMaterial;
  private readonly warningTileMat: THREE.MeshStandardMaterial;

  private readonly borderRails: THREE.Mesh[] = [];
  private readonly borderMat: THREE.MeshBasicMaterial;
  private readonly borderGeo: THREE.BoxGeometry;

  private readonly cornerPylons: THREE.Group[] = [];
  private readonly pylonBaseGeo: THREE.BoxGeometry;
  private readonly pylonCapGeo: THREE.BoxGeometry;
  private readonly pylonBaseMat: THREE.MeshStandardMaterial;

  private readonly substructureGroup = new THREE.Group();
  private readonly reactorRing: THREE.Mesh;
  private readonly reactorCoreTip: THREE.Mesh;
  private readonly reactorRingMat: THREE.MeshStandardMaterial;
  private readonly substructureGeos: THREE.BufferGeometry[] = [];
  private readonly substructureMats: THREE.Material[] = [];

  private lastWarningBeepSecond = -1;
  private warningPulseTime = 0;
  private reactorPulseTime = 0;

  constructor(scene: THREE.Scene) {
    const size = GAME_CONFIG.TILE_SIZE;
    const thickness = GAME_CONFIG.TILE_THICKNESS;
    const grid = GAME_CONFIG.GRID_SIZE;

    // Slight 0.04m gap makes modular grid seams clearly legible
    this.sharedTileGeo = new THREE.BoxGeometry(size - 0.04, thickness, size - 0.04);

    this.darkTileMat = new THREE.MeshStandardMaterial({
      color: 0x1f2a44,
      roughness: 0.65,
      metalness: 0.25,
    });
    this.lightTileMat = new THREE.MeshStandardMaterial({
      color: 0x2c3c5f,
      roughness: 0.58,
      metalness: 0.28,
    });
    this.warningTileMat = new THREE.MeshStandardMaterial({
      color: 0xb91c1c,
      emissive: 0xff1e3c,
      emissiveIntensity: 1.0,
      roughness: 0.4,
      metalness: 0.3,
    });

    const halfOffset = (grid - 1) * 0.5;
    for (let row = 0; row < grid; row++) {
      for (let col = 0; col < grid; col++) {
        const ring = Math.min(row, col, grid - 1 - row, grid - 1 - col);
        const x = (col - halfOffset) * size;
        const z = (row - halfOffset) * size;
        const baseMaterial =
          (row + col) % 2 === 0 ? this.darkTileMat : this.lightTileMat;

        const mesh = new THREE.Mesh(this.sharedTileGeo, baseMaterial);
        mesh.position.set(x, -thickness * 0.5, z);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        this.group.add(mesh);

        this.tiles.push({
          mesh,
          baseMaterial,
          ring,
          baseX: x,
          baseZ: z,
          status: 'ACTIVE',
          vy: 0,
          vx: 0,
          vz: 0,
          rotVx: 0,
          rotVz: 0,
        });
      }
    }

    // Glowing perimeter frame rails (scaled cleanly on shrink)
    this.borderGeo = new THREE.BoxGeometry(1, 0.14, 0.18);
    this.borderMat = new THREE.MeshBasicMaterial({
      color: 0x00e5ff,
      toneMapped: false,
    });
    for (let i = 0; i < 4; i++) {
      const rail = new THREE.Mesh(this.borderGeo, this.borderMat);
      this.borderRails.push(rail);
      this.group.add(rail);
    }

    // Low-profile corner pylons at the 4 active perimeter corners (synced with shrink & warning)
    this.pylonBaseGeo = new THREE.BoxGeometry(0.46, 0.28, 0.46);
    this.pylonCapGeo = new THREE.BoxGeometry(0.28, 0.22, 0.28);
    this.pylonBaseMat = new THREE.MeshStandardMaterial({
      color: 0x162038,
      roughness: 0.45,
      metalness: 0.72,
    });
    for (let i = 0; i < 4; i++) {
      const pylon = new THREE.Group();
      const base = new THREE.Mesh(this.pylonBaseGeo, this.pylonBaseMat);
      base.position.y = 0.08;
      base.castShadow = true;
      base.receiveShadow = true;
      const cap = new THREE.Mesh(this.pylonCapGeo, this.borderMat);
      cap.position.y = 0.3;
      pylon.add(base, cap);
      this.cornerPylons.push(pylon);
      this.group.add(pylon);
    }

    this.updateBorderRails();

    // Floating Core Substructure (beneath the innermost 2x2 tiles, never clips falling rings)
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.48,
      metalness: 0.76,
    });
    const strutMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.42,
      metalness: 0.68,
    });
    this.reactorRingMat = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00e5ff,
      emissiveIntensity: 1.45,
      roughness: 0.2,
      metalness: 0.3,
      toneMapped: false,
    });
    this.substructureMats.push(hullMat, strutMat, this.reactorRingMat);

    const collarGeo = new THREE.CylinderGeometry(3.2, 2.5, 1.05, 8);
    const collar = new THREE.Mesh(collarGeo, hullMat);
    collar.position.y = -thickness - 0.52;
    this.substructureGroup.add(collar);
    this.substructureGeos.push(collarGeo);

    const strutGeo = new THREE.BoxGeometry(0.32, 0.62, 5.6);
    this.substructureGeos.push(strutGeo);
    const strutAngles = [Math.PI / 4, -Math.PI / 4];
    for (let i = 0; i < strutAngles.length; i++) {
      const strut = new THREE.Mesh(strutGeo, strutMat);
      strut.position.y = -thickness - 0.42;
      strut.rotation.y = strutAngles[i];
      this.substructureGroup.add(strut);
    }

    const reactorRingGeo = new THREE.TorusGeometry(2.72, 0.14, 10, 32);
    this.reactorRing = new THREE.Mesh(reactorRingGeo, this.reactorRingMat);
    this.reactorRing.rotation.x = Math.PI / 2;
    this.reactorRing.position.y = -thickness - 1.12;
    this.substructureGroup.add(this.reactorRing);
    this.substructureGeos.push(reactorRingGeo);

    const thrusterGeo = new THREE.ConeGeometry(2.15, 2.2, 8);
    const thruster = new THREE.Mesh(thrusterGeo, hullMat);
    thruster.rotation.x = Math.PI;
    thruster.position.y = -thickness - 2.25;
    this.substructureGroup.add(thruster);
    this.substructureGeos.push(thrusterGeo);

    const coreTipGeo = new THREE.OctahedronGeometry(0.55, 0);
    this.reactorCoreTip = new THREE.Mesh(coreTipGeo, this.reactorRingMat);
    this.reactorCoreTip.position.y = -thickness - 3.55;
    this.substructureGroup.add(this.reactorCoreTip);
    this.substructureGeos.push(coreTipGeo);

    this.group.add(this.substructureGroup);

    scene.add(this.group);
  }

  public reset(): void {
    this.currentHalfExtent = GAME_CONFIG.INITIAL_HALF_EXTENT;
    this.shrinkStage = 0;
    this.shrinkTimer = GAME_CONFIG.SHRINK_INTERVAL;
    this.isWarning = false;
    this.lastWarningBeepSecond = -1;
    this.warningPulseTime = 0;

    const y = -GAME_CONFIG.TILE_THICKNESS * 0.5;
    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      t.status = 'ACTIVE';
      t.vy = 0;
      t.vx = 0;
      t.vz = 0;
      t.rotVx = 0;
      t.rotVz = 0;
      t.mesh.visible = true;
      t.mesh.material = t.baseMaterial;
      t.mesh.position.set(t.baseX, y, t.baseZ);
      t.mesh.rotation.set(0, 0, 0);
    }

    this.borderMat.color.setHex(0x00e5ff);
    this.updateBorderRails();
  }

  private updateBorderRails(): void {
    const half = this.currentHalfExtent;
    const span = half * 2 + 0.18;
    const y = 0.04;

    // North (-Z) and South (+Z)
    this.borderRails[0].position.set(0, y, -half);
    this.borderRails[0].scale.set(span, 1, 1);
    this.borderRails[0].rotation.y = 0;

    this.borderRails[1].position.set(0, y, half);
    this.borderRails[1].scale.set(span, 1, 1);
    this.borderRails[1].rotation.y = 0;

    // West (-X) and East (+X)
    this.borderRails[2].position.set(-half, y, 0);
    this.borderRails[2].scale.set(span, 1, 1);
    this.borderRails[2].rotation.y = Math.PI / 2;

    this.borderRails[3].position.set(half, y, 0);
    this.borderRails[3].scale.set(span, 1, 1);
    this.borderRails[3].rotation.y = Math.PI / 2;

    // 4 Corner Pylons
    this.cornerPylons[0].position.set(-half, 0, -half);
    this.cornerPylons[1].position.set(half, 0, -half);
    this.cornerPylons[2].position.set(-half, 0, half);
    this.cornerPylons[3].position.set(half, 0, half);
  }

  public update(dt: number, isPlaying: boolean): void {
    this.reactorPulseTime += dt;
    this.reactorRing.rotation.z += dt * 0.55;
    this.reactorCoreTip.rotation.y += dt * 1.1;
    this.reactorRingMat.emissiveIntensity =
      1.3 + 0.3 * Math.sin(this.reactorPulseTime * 2.6);

    // Update falling tiles regardless of playing/end state
    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      if (t.status !== 'FALLING') continue;

      t.vy -= GAME_CONFIG.GRAVITY * dt;
      t.mesh.position.x += t.vx * dt;
      t.mesh.position.y += t.vy * dt;
      t.mesh.position.z += t.vz * dt;
      t.mesh.rotation.x += t.rotVx * dt;
      t.mesh.rotation.z += t.rotVz * dt;

      if (t.mesh.position.y < -28) {
        t.status = 'GONE';
        t.mesh.visible = false;
      }
    }

    if (!isPlaying) return;
    if (this.shrinkStage >= GAME_CONFIG.MAX_SHRINK_STAGE) {
      this.shrinkTimer = 0;
      this.isWarning = false;
      return;
    }

    this.shrinkTimer -= dt;

    if (this.shrinkTimer <= GAME_CONFIG.SHRINK_WARNING_TIME) {
      if (!this.isWarning) {
        this.isWarning = true;
        this.setWarningRing(this.shrinkStage);
      }
      this.warningPulseTime += dt;
      const pulse = 0.5 + 1.8 * Math.abs(Math.sin(this.warningPulseTime * 9.0));
      this.warningTileMat.emissiveIntensity = pulse;
      this.borderMat.color.setHex(
        Math.sin(this.warningPulseTime * 14.0) > 0 ? 0xff2a4b : 0xff9f1c
      );

      const secLeft = Math.ceil(Math.max(0.01, this.shrinkTimer));
      if (secLeft !== this.lastWarningBeepSecond && secLeft >= 1 && secLeft <= 3) {
        this.lastWarningBeepSecond = secLeft;
        sfx.playArenaWarning();
      }
    }

    if (this.shrinkTimer <= 0) {
      this.dropCurrentRing();
    }
  }

  private setWarningRing(ringIdx: number): void {
    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      if (t.ring === ringIdx && t.status === 'ACTIVE') {
        t.status = 'WARNING';
        t.mesh.material = this.warningTileMat;
      }
    }
  }

  public forceWarningNow(): void {
    if (this.shrinkStage >= GAME_CONFIG.MAX_SHRINK_STAGE) return;
    if (this.shrinkTimer > GAME_CONFIG.SHRINK_WARNING_TIME) {
      this.shrinkTimer = 2.95;
    }
    if (!this.isWarning) {
      this.isWarning = true;
      this.setWarningRing(this.shrinkStage);
    }
  }

  public forceShrinkNow(): void {
    if (this.shrinkStage >= GAME_CONFIG.MAX_SHRINK_STAGE) return;
    this.dropCurrentRing();
  }

  private dropCurrentRing(): void {
    const ringIdx = this.shrinkStage;
    for (let i = 0; i < this.tiles.length; i++) {
      const t = this.tiles[i];
      if (t.ring === ringIdx && (t.status === 'ACTIVE' || t.status === 'WARNING')) {
        t.status = 'FALLING';
        const dist = Math.hypot(t.baseX, t.baseZ) || 1;
        t.vx = (t.baseX / dist) * (1.5 + Math.random() * 2.0);
        t.vz = (t.baseZ / dist) * (1.5 + Math.random() * 2.0);
        t.vy = -1.2 - Math.random() * 2.0;
        t.rotVx = (Math.random() - 0.5) * 3.2;
        t.rotVz = (Math.random() - 0.5) * 3.2;
      }
    }

    this.shrinkStage++;
    const ringsRemaining = GAME_CONFIG.GRID_SIZE / 2 - this.shrinkStage;
    this.currentHalfExtent = ringsRemaining * GAME_CONFIG.TILE_SIZE;
    this.isWarning = false;
    this.lastWarningBeepSecond = -1;
    this.borderMat.color.setHex(0x00e5ff);
    this.updateBorderRails();

    if (this.shrinkStage < GAME_CONFIG.MAX_SHRINK_STAGE) {
      this.shrinkTimer = GAME_CONFIG.SHRINK_INTERVAL;
    } else {
      this.shrinkTimer = 0;
    }

    sfx.playArenaShrink();
  }

  public getSafeHalfExtent(): number {
    if (this.isWarning) {
      return Math.max(
        GAME_CONFIG.TILE_SIZE,
        this.currentHalfExtent - GAME_CONFIG.TILE_SIZE
      );
    }
    return this.currentHalfExtent;
  }

  public isWarningAt(x: number, z: number): boolean {
    if (!this.isWarning) return false;
    const safeHalf = this.currentHalfExtent - GAME_CONFIG.TILE_SIZE;
    return (
      Math.abs(x) > safeHalf &&
      Math.abs(x) <= this.currentHalfExtent &&
      Math.abs(z) <= this.currentHalfExtent
    ) || (
      Math.abs(z) > safeHalf &&
      Math.abs(z) <= this.currentHalfExtent &&
      Math.abs(x) <= this.currentHalfExtent
    );
  }

  public getTileCounts(): { active: number; falling: number } {
    let active = 0;
    let falling = 0;
    for (let i = 0; i < this.tiles.length; i++) {
      const st = this.tiles[i].status;
      if (st === 'ACTIVE' || st === 'WARNING') active++;
      else if (st === 'FALLING') falling++;
    }
    return { active, falling };
  }

  public dispose(): void {
    this.sharedTileGeo.dispose();
    this.darkTileMat.dispose();
    this.lightTileMat.dispose();
    this.warningTileMat.dispose();
    this.borderGeo.dispose();
    this.borderMat.dispose();
    this.pylonBaseGeo.dispose();
    this.pylonCapGeo.dispose();
    this.pylonBaseMat.dispose();
    for (let i = 0; i < this.substructureGeos.length; i++) {
      this.substructureGeos[i].dispose();
    }
    for (let i = 0; i < this.substructureMats.length; i++) {
      this.substructureMats[i].dispose();
    }
  }
}
