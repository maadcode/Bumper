import * as THREE from 'three';

const POOL_CAPACITY = 320;

export class ParticlePool {
  public readonly mesh: THREE.InstancedMesh;

  private readonly active = new Uint8Array(POOL_CAPACITY);
  private readonly px = new Float32Array(POOL_CAPACITY);
  private readonly py = new Float32Array(POOL_CAPACITY);
  private readonly pz = new Float32Array(POOL_CAPACITY);
  private readonly vx = new Float32Array(POOL_CAPACITY);
  private readonly vy = new Float32Array(POOL_CAPACITY);
  private readonly vz = new Float32Array(POOL_CAPACITY);
  private readonly life = new Float32Array(POOL_CAPACITY);
  private readonly maxLife = new Float32Array(POOL_CAPACITY);
  private readonly baseScale = new Float32Array(POOL_CAPACITY);
  private readonly gravity = new Float32Array(POOL_CAPACITY);

  private cursor = 0;
  private hasActive = false;

  // Pre-allocated scratch math objects (Zero GC in update)
  private readonly scratchMatrix = new THREE.Matrix4();
  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchQuat = new THREE.Quaternion();
  private readonly scratchEuler = new THREE.Euler();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const geometry = new THREE.OctahedronGeometry(0.14, 0);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });

    this.mesh = new THREE.InstancedMesh(geometry, material, POOL_CAPACITY);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    this.scratchMatrix.makeScale(0, 0, 0);
    this.scratchColor.setHex(0xffffff);
    for (let i = 0; i < POOL_CAPACITY; i++) {
      this.mesh.setMatrixAt(i, this.scratchMatrix);
      this.mesh.setColorAt(i, this.scratchColor);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }

    scene.add(this.mesh);
  }

  private allocateSlot(): number {
    for (let offset = 0; offset < POOL_CAPACITY; offset++) {
      const idx = (this.cursor + offset) % POOL_CAPACITY;
      if (this.active[idx] === 0) {
        this.cursor = (idx + 1) % POOL_CAPACITY;
        return idx;
      }
    }
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % POOL_CAPACITY;
    return idx;
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    lifeSec: number,
    scale: number,
    gravity: number,
    colorHex: number
  ): void {
    const i = this.allocateSlot();
    this.active[i] = 1;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.life[i] = lifeSec;
    this.maxLife[i] = lifeSec;
    this.baseScale[i] = scale;
    this.gravity[i] = gravity;

    this.scratchColor.setHex(colorHex);
    this.mesh.setColorAt(i, this.scratchColor);
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
    this.hasActive = true;
  }

  public spawnSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    intensity: number
  ): void {
    const speedScale = Math.min(18, Math.max(6, intensity * 0.75));
    for (let k = 0; k < count; k++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 0.9) * speedScale;
      const vy = 3.5 + Math.random() * 7.5;
      const color = k % 3 === 0 ? 0xffffff : k % 2 === 0 ? 0xffd166 : 0xff7b00;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(angle) * spd,
        vy,
        Math.sin(angle) * spd,
        0.24 + Math.random() * 0.22,
        0.9 + Math.random() * 0.7,
        24,
        color
      );
    }
  }

  public spawnExplosion(x: number, y: number, z: number, count: number): void {
    for (let k = 0; k < count; k++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.55;
      const spd = 8 + Math.random() * 15;
      const horiz = Math.cos(phi) * spd;
      const vy = Math.sin(phi) * spd + 3;
      const color =
        k % 4 === 0
          ? 0xffffff
          : k % 3 === 0
            ? 0xffea00
            : k % 2 === 0
              ? 0xff6d00
              : 0xff2a00;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(theta) * horiz,
        vy,
        Math.sin(theta) * horiz,
        0.35 + Math.random() * 0.35,
        1.5 + Math.random() * 1.4,
        18,
        color
      );
    }
  }

  public spawnTurboFlame(
    x: number,
    y: number,
    z: number,
    backX: number,
    backZ: number,
    count: number
  ): void {
    for (let k = 0; k < count; k++) {
      const jitterX = (Math.random() - 0.5) * 2.2;
      const jitterZ = (Math.random() - 0.5) * 2.2;
      const spd = 4 + Math.random() * 6;
      const color = k % 3 === 0 ? 0x00f5ff : k % 2 === 0 ? 0xffbe0b : 0xff5400;
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.45,
        y + Math.random() * 0.25,
        z + (Math.random() - 0.5) * 0.45,
        backX * spd + jitterX,
        1.2 + Math.random() * 2.4,
        backZ * spd + jitterZ,
        0.18 + Math.random() * 0.14,
        1.0 + Math.random() * 0.8,
        -2,
        color
      );
    }
  }

  public spawnSplash(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number
  ): void {
    for (let k = 0; k < count; k++) {
      const angle = (k / count) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 3.5 + Math.random() * 4.5;
      this.spawnParticle(
        x,
        y,
        z,
        Math.cos(angle) * spd,
        3 + Math.random() * 4.5,
        Math.sin(angle) * spd,
        0.3 + Math.random() * 0.2,
        1.0 + Math.random() * 0.5,
        14,
        colorHex
      );
    }
  }

  public update(dt: number): void {
    if (!this.hasActive) return;

    let anyAlive = false;
    let dirty = false;

    for (let i = 0; i < POOL_CAPACITY; i++) {
      if (this.active[i] === 0) continue;

      dirty = true;
      const remaining = this.life[i] - dt;
      if (remaining <= 0) {
        this.active[i] = 0;
        this.scratchMatrix.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this.scratchMatrix);
        continue;
      }

      anyAlive = true;
      this.life[i] = remaining;
      this.vy[i] -= this.gravity[i] * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;

      if (this.py[i] < 0.05 && this.vy[i] < 0 && this.gravity[i] > 0) {
        this.py[i] = 0.05;
        this.vy[i] *= -0.35;
      }

      const ratio = remaining / this.maxLife[i];
      const s = this.baseScale[i] * ratio;
      this.scratchPos.set(this.px[i], this.py[i], this.pz[i]);
      this.scratchEuler.set(remaining * 8, remaining * 10, 0);
      this.scratchQuat.setFromEuler(this.scratchEuler);
      this.scratchScale.set(s, s, s);
      this.scratchMatrix.compose(
        this.scratchPos,
        this.scratchQuat,
        this.scratchScale
      );
      this.mesh.setMatrixAt(i, this.scratchMatrix);
    }

    this.hasActive = anyAlive;
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public clear(): void {
    this.scratchMatrix.makeScale(0, 0, 0);
    for (let i = 0; i < POOL_CAPACITY; i++) {
      this.active[i] = 0;
      this.mesh.setMatrixAt(i, this.scratchMatrix);
    }
    this.hasActive = false;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
