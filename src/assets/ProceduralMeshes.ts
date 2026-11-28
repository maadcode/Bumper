import * as THREE from 'three';
import type { ArchetypeKey } from '../config/archetypes';
import type { PowerUpType } from '../state/gameStore';

export class ProceduralMeshes {
  private static darkRubberMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d26,
    roughness: 0.85,
    metalness: 0.15,
  });

  private static chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd9e4f5,
    roughness: 0.25,
    metalness: 0.85,
  });

  private static visorMat = new THREE.MeshStandardMaterial({
    color: 0x0d1b2a,
    emissive: 0x1e6091,
    emissiveIntensity: 0.65,
    roughness: 0.18,
    metalness: 0.8,
  });

  private static headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3b0,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  });

  private static taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff2a55,
    emissive: 0xff1e4d,
    emissiveIntensity: 1.2,
    roughness: 0.25,
  });

  private static markGroupMeshesDisposable(group: THREE.Group): THREE.Group {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.userData.disposable = true;
      }
    });
    return group;
  }

  public static createCarMesh(
    archetype: ArchetypeKey,
    colorHex: number
  ): THREE.Group {
    const group = new THREE.Group();

    const bodyMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.34,
      metalness: 0.45,
    });
    bodyMat.userData.disposable = true;

    const bumperMat = new THREE.MeshStandardMaterial({
      color: 0x222938,
      emissive: colorHex,
      emissiveIntensity: 0.28,
      roughness: 0.42,
      metalness: 0.65,
    });
    bumperMat.userData.disposable = true;

    // Proportions tailored per archetype while preserving exact collision radius & targetHeight
    let width = 1.65;
    let length = 2.25;
    let bodyH = 0.52;
    let bumperRadius = 1.15;
    let bumperTube = 0.16;
    let wheelRadius = 0.3;

    if (archetype === 'light') {
      width = 1.42;
      length = 2.1;
      bodyH = 0.44;
      bumperRadius = 1.02;
      bumperTube = 0.13;
      wheelRadius = 0.26;
    } else if (archetype === 'heavy') {
      width = 2.05;
      length = 2.55;
      bodyH = 0.66;
      bumperRadius = 1.36;
      bumperTube = 0.21;
      wheelRadius = 0.35;
    }

    // Wrap-around chunky bumper ring (elliptical torus in XZ)
    const bumperGeo = new THREE.TorusGeometry(bumperRadius, bumperTube, 10, 28);
    const bumper = new THREE.Mesh(bumperGeo, bumperMat);
    bumper.rotation.x = Math.PI / 2;
    bumper.scale.set(width / (bumperRadius * 1.9), length / (bumperRadius * 1.9), 1);
    bumper.position.y = wheelRadius + 0.04;
    bumper.castShadow = true;
    bumper.receiveShadow = true;
    group.add(bumper);

    // Lower chassis base
    const chassisGeo = new THREE.BoxGeometry(width * 0.88, bodyH, length * 0.86);
    const chassis = new THREE.Mesh(chassisGeo, bodyMat);
    chassis.position.y = wheelRadius * 0.65 + bodyH * 0.5;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    group.add(chassis);

    // Front wedge hood facing -Z so front direction is immediately clear
    const hoodGeo = new THREE.BoxGeometry(width * 0.72, bodyH * 0.55, length * 0.35);
    const hood = new THREE.Mesh(hoodGeo, bodyMat);
    hood.position.set(0, chassis.position.y + bodyH * 0.2, -length * 0.28);
    hood.rotation.x = 0.16;
    hood.castShadow = true;
    group.add(hood);

    // Front chrome ramming bar (-Z)
    const frontBarGeo = new THREE.BoxGeometry(width * 0.74, 0.12, 0.18);
    const frontBar = new THREE.Mesh(frontBarGeo, this.chromeMat);
    frontBar.position.set(0, wheelRadius + 0.08, -length * 0.46);
    frontBar.castShadow = true;
    group.add(frontBar);

    // Headlights (-Z)
    const lightGeo = new THREE.BoxGeometry(0.22, 0.12, 0.08);
    const leftLight = new THREE.Mesh(lightGeo, this.headlightMat);
    leftLight.position.set(-width * 0.28, chassis.position.y + 0.08, -length * 0.44);
    const rightLight = new THREE.Mesh(lightGeo, this.headlightMat);
    rightLight.position.set(width * 0.28, chassis.position.y + 0.08, -length * 0.44);
    group.add(leftLight, rightLight);

    // Taillights (+Z)
    const leftTail = new THREE.Mesh(lightGeo, this.taillightMat);
    leftTail.position.set(-width * 0.28, chassis.position.y + 0.08, length * 0.44);
    const rightTail = new THREE.Mesh(lightGeo, this.taillightMat);
    rightTail.position.set(width * 0.28, chassis.position.y + 0.08, length * 0.44);
    group.add(leftTail, rightTail);

    // Cabin / Rollbar
    const cabinGeo = new THREE.BoxGeometry(width * 0.58, bodyH * 0.62, length * 0.42);
    const cabin = new THREE.Mesh(cabinGeo, this.visorMat);
    cabin.position.set(0, chassis.position.y + bodyH * 0.55, length * 0.06);
    cabin.castShadow = true;
    group.add(cabin);

    // Rear wing / spoiler (+Z)
    const wingGeo = new THREE.BoxGeometry(width * 0.78, 0.08, 0.28);
    const wing = new THREE.Mesh(wingGeo, this.chromeMat);
    wing.position.set(0, chassis.position.y + bodyH * 0.75, length * 0.36);
    wing.castShadow = true;
    group.add(wing);

    // 4 wheels seated at y = wheelRadius so bottom is exactly y = 0
    const wheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.22, 14);
    const wx = width * 0.45;
    const wz = length * 0.29;
    const wheelCoords: [number, number][] = [
      [-wx, -wz],
      [wx, -wz],
      [-wx, wz],
      [wx, wz],
    ];
    for (let i = 0; i < wheelCoords.length; i++) {
      const wheel = new THREE.Mesh(wheelGeo, this.darkRubberMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wheelCoords[i][0], wheelRadius, wheelCoords[i][1]);
      wheel.castShadow = true;
      group.add(wheel);
    }

    return this.markGroupMeshesDisposable(group);
  }

  public static createPowerUpMesh(type: PowerUpType): THREE.Group {
    const group = new THREE.Group();

    if (type === 'GRENADE') {
      const shellMat = new THREE.MeshStandardMaterial({
        color: 0x3b4d2b,
        roughness: 0.45,
        metalness: 0.55,
        emissive: 0xff4500,
        emissiveIntensity: 0.25,
      });
      shellMat.userData.disposable = true;
      const capMat = new THREE.MeshStandardMaterial({
        color: 0xd9e4f5,
        roughness: 0.25,
        metalness: 0.85,
      });
      capMat.userData.disposable = true;
      const fuseMat = new THREE.MeshStandardMaterial({
        color: 0xff3b30,
        emissive: 0xff3b30,
        emissiveIntensity: 1.8,
      });
      fuseMat.userData.disposable = true;

      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), shellMat);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 10), capMat);
      collar.position.y = 0.35;
      const fuse = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), fuseMat);
      fuse.position.set(0.12, 0.44, 0);
      group.add(sphere, collar, fuse);
    } else if (type === 'TURBO') {
      const turboMat = new THREE.MeshStandardMaterial({
        color: 0xff9f1c,
        emissive: 0xff7b00,
        emissiveIntensity: 1.1,
        roughness: 0.25,
        metalness: 0.6,
      });
      turboMat.userData.disposable = true;
      // Stylized lightning bolt / twin chevron
      const topCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.5, 6), turboMat);
      topCone.position.set(0.06, 0.18, 0);
      topCone.rotation.z = -0.35;
      const botCone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.5, 6), turboMat);
      botCone.position.set(-0.06, -0.18, 0);
      botCone.rotation.z = Math.PI - 0.35;
      group.add(topCone, botCone);
    } else {
      // ANCHOR
      const anchorMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.85,
        roughness: 0.28,
        metalness: 0.8,
      });
      anchorMat.userData.disposable = true;
      const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.72, 10), anchorMat);
      const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.42, 8), anchorMat);
      cross.rotation.z = Math.PI / 2;
      cross.position.y = 0.18;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 16), anchorMat);
      ring.position.y = 0.42;
      const fluke = new THREE.Mesh(
        new THREE.TorusGeometry(0.28, 0.065, 8, 16, Math.PI),
        anchorMat
      );
      fluke.rotation.z = Math.PI;
      fluke.position.y = -0.12;
      group.add(shank, cross, ring, fluke);
    }

    group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
      }
    });

    return this.markGroupMeshesDisposable(group);
  }

  public static createProjectileGrenadeMesh(): THREE.Group {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x242a34,
      emissive: 0xff3b30,
      emissiveIntensity: 0.9,
      roughness: 0.35,
      metalness: 0.7,
    });
    mat.userData.disposable = true;
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff5533 });
    beaconMat.userData.disposable = true;
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), mat);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 8, 8),
      beaconMat
    );
    beacon.position.y = 0.25;
    group.add(body, beacon);
    return this.markGroupMeshesDisposable(group);
  }

  public static createAnchorAura(): THREE.Group {
    const group = new THREE.Group();

    const anchorIcon = this.createPowerUpMesh('ANCHOR');
    anchorIcon.scale.setScalar(1.05);
    anchorIcon.position.y = 1.95;
    group.add(anchorIcon);

    const shieldMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
    });
    shieldMat.userData.disposable = true;
    const shieldRing = new THREE.Mesh(
      new THREE.RingGeometry(1.42, 1.68, 6),
      shieldMat
    );
    shieldRing.rotation.x = -Math.PI / 2;
    shieldRing.position.y = 0.08;
    group.add(shieldRing);

    return this.markGroupMeshesDisposable(group);
  }

  public static createTurboAura(): THREE.Group {
    const group = new THREE.Group();
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xff9f1c,
      transparent: true,
      opacity: 0.65,
    });
    glowMat.userData.disposable = true;

    const leftCone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.75, 8), glowMat);
    leftCone.rotation.x = Math.PI / 2;
    leftCone.position.set(-0.36, 0.42, 1.38);

    const rightCone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.75, 8), glowMat);
    rightCone.rotation.x = Math.PI / 2;
    rightCone.position.set(0.36, 0.42, 1.38);

    group.add(leftCone, rightCone);
    return this.markGroupMeshesDisposable(group);
  }
}
