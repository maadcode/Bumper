import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import availableModels from 'virtual:available-models';
import type { ArchetypeKey } from '../config/archetypes';
import { ARCHETYPES } from '../config/archetypes';
import type { PowerUpType } from '../state/gameStore';
import { ProceduralMeshes } from './ProceduralMeshes';

export type AssetModelKey =
  | 'car_light'
  | 'car_medium'
  | 'car_heavy'
  | 'powerup_grenade'
  | 'powerup_turbo'
  | 'powerup_anchor'
  | 'proj_grenade';

function disposeMaterialTextures(mat: THREE.Material): void {
  const std = mat as unknown as Record<string, unknown>;
  const textureKeys = [
    'map',
    'emissiveMap',
    'roughnessMap',
    'metalnessMap',
    'normalMap',
    'aoMap',
    'alphaMap',
  ];
  for (let i = 0; i < textureKeys.length; i++) {
    const val = std[textureKeys[i]];
    if (val && typeof (val as THREE.Texture).dispose === 'function') {
      (val as THREE.Texture).dispose();
    }
  }
}

/**
 * Disposes only geometries and materials explicitly flagged with `userData.disposable === true`.
 * Prevents destroying shared BufferGeometries/Materials cached inside AssetLoader or ProceduralMeshes.
 */
export function disposeDisposableObjectTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    if (mesh.userData?.disposable === true && mesh.geometry) {
      mesh.geometry.dispose();
    }

    if (Array.isArray(mesh.material)) {
      for (let i = 0; i < mesh.material.length; i++) {
        const mat = mesh.material[i];
        if (mat && mat.userData?.disposable === true) {
          mat.dispose();
        }
      }
    } else if (mesh.material && mesh.material.userData?.disposable === true) {
      mesh.material.dispose();
    }
  });
}

const MODEL_TARGET_HEIGHTS: Record<AssetModelKey, number> = {
  car_light: 1.05,
  car_medium: 1.15,
  car_heavy: 1.3,
  powerup_grenade: 0.85,
  powerup_turbo: 0.85,
  powerup_anchor: 0.95,
  proj_grenade: 0.55,
};

export class AssetLoader {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<AssetModelKey, THREE.Group>();
  private readonly availableSet = new Set<string>(availableModels);
  private preloaded = false;
  private disposed = false;

  public async preloadAll(): Promise<void> {
    if (this.preloaded || this.disposed) return;
    this.preloaded = true;

    const keys = Object.keys(MODEL_TARGET_HEIGHTS) as AssetModelKey[];
    const jobs: Promise<void>[] = [];

    for (const key of keys) {
      const filename = `${key}.glb`;
      if (!this.availableSet.has(filename)) {
        continue;
      }
      jobs.push(this.loadModel(key, `models/${filename}`));
    }

    await Promise.allSettled(jobs);
  }

  private async loadModel(key: AssetModelKey, url: string): Promise<void> {
    if (this.disposed) return;
    try {
      const gltf = await this.loader.loadAsync(url);
      if (this.disposed) {
        this.disposeObjectTree(gltf.scene);
        return;
      }
      const normalized = this.normalizeModel(
        gltf.scene,
        MODEL_TARGET_HEIGHTS[key],
        key.startsWith('car_')
      );
      this.cache.set(key, normalized);
    } catch {
      // Safe fallback to procedural Greybox mesh
    }
  }

  private normalizeModel(
    scene: THREE.Group,
    targetHeight: number,
    bottomCenterPivot: boolean
  ): THREE.Group {
    const wrapper = new THREE.Group();
    const box = new THREE.Box3().setFromObject(scene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const scale = size.y > 0.001 ? targetHeight / size.y : 1.0;
    scene.scale.setScalar(scale);

    // Recompute bounds after scaling
    scene.updateMatrixWorld(true);
    box.setFromObject(scene);
    box.getCenter(center);

    scene.position.x -= center.x;
    scene.position.z -= center.z;
    if (bottomCenterPivot) {
      scene.position.y -= box.min.y;
    } else {
      scene.position.y -= center.y;
    }

    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    wrapper.add(scene);
    return wrapper;
  }

  public instantiateCar(archetype: ArchetypeKey, colorHex: number): THREE.Group {
    const modelKey = ARCHETYPES[archetype].modelKey;
    const cached = this.cache.get(modelKey);
    if (cached) {
      const clone = cached.clone(true);
      this.tintPrimaryBody(clone, colorHex);
      return clone;
    }
    return ProceduralMeshes.createCarMesh(archetype, colorHex);
  }

  public instantiatePowerUp(type: PowerUpType): THREE.Group {
    const key: AssetModelKey =
      type === 'GRENADE'
        ? 'powerup_grenade'
        : type === 'TURBO'
          ? 'powerup_turbo'
          : 'powerup_anchor';
    const cached = this.cache.get(key);
    if (cached) {
      return cached.clone(true);
    }
    return ProceduralMeshes.createPowerUpMesh(type);
  }

  public instantiateProjectileGrenade(): THREE.Group {
    const cached = this.cache.get('proj_grenade');
    if (cached) {
      return cached.clone(true);
    }
    return ProceduralMeshes.createProjectileGrenadeMesh();
  }

  private tintPrimaryBody(root: THREE.Group, colorHex: number): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;

      if (Array.isArray(mesh.material)) {
        const nextMats = mesh.material.slice();
        let changed = false;
        for (let i = 0; i < nextMats.length; i++) {
          const mat = nextMats[i];
          const matName = (mat.name || '').toLowerCase();
          if (matName.includes('body') || matName.includes('paint')) {
            const clonedMat = (mat as THREE.MeshStandardMaterial).clone();
            clonedMat.color.setHex(colorHex);
            clonedMat.userData = { ...clonedMat.userData, disposable: true };
            nextMats[i] = clonedMat;
            changed = true;
          }
        }
        if (changed) {
          mesh.material = nextMats;
        }
        return;
      }

      const matName = (mesh.material.name || '').toLowerCase();
      if (
        matName.includes('body') ||
        matName.includes('paint') ||
        mesh.name.toLowerCase().includes('body')
      ) {
        const clonedMat = (mesh.material as THREE.MeshStandardMaterial).clone();
        clonedMat.color.setHex(colorHex);
        clonedMat.userData = { ...clonedMat.userData, disposable: true };
        mesh.material = clonedMat;
      }
    });
  }

  private disposeObjectTree(
    root: THREE.Object3D,
    disposedGeos = new Set<THREE.BufferGeometry>(),
    disposedMats = new Set<THREE.Material>()
  ): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;

      if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }

      const mats = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
          ? [mesh.material]
          : [];
      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i];
        if (mat && !disposedMats.has(mat)) {
          disposedMats.add(mat);
          disposeMaterialTextures(mat);
          mat.dispose();
        }
      }
    });
  }

  public dispose(): void {
    this.disposed = true;
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();

    for (const group of this.cache.values()) {
      this.disposeObjectTree(group, disposedGeos, disposedMats);
    }

    this.cache.clear();
  }
}
