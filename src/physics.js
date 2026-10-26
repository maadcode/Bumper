/**
 * BUMPER - Motor de Físicas de Colisión, Impactos, Habilidades y Entorno
 */
window.Bumper = window.Bumper || {};

window.Bumper.Physics = {
  /**
   * Resuelve todas las colisiones entre vehículos, cajas de habilidades, manchas de aceite
   * y comprueba eliminaciones al cruzar el 100% del chasis hacia el abismo.
   */
  update(dt, vehicles, map, particleSystem, callbacks = {}) {
    const aliveVehicles = vehicles.filter(v => !v.eliminated);

    // 1. Colisiones Vehículo contra Vehículo
    for (let i = 0; i < aliveVehicles.length; i++) {
      for (let j = i + 1; j < aliveVehicles.length; j++) {
        const v1 = aliveVehicles[i];
        const v2 = aliveVehicles[j];
        this.resolveVehicleCollision(v1, v2, particleSystem, callbacks);
      }
    }

    // 2. Interacción con Cajas de Habilidades y Manchas de Aceite
    for (let i = 0; i < aliveVehicles.length; i++) {
      const v = aliveVehicles[i];

      // Cajas de Habilidades (Ranura única: solo se recoge si no tienes habilidad almacenada)
      if (!v.ability) {
        for (let c = map.crates.length - 1; c >= 0; c--) {
          const crate = map.crates[c];
          if (crate.falling) continue;
          const dist = Math.hypot(v.x - crate.x, v.y - crate.y);
          if (dist < v.collisionRadius + window.Bumper.Config.CRATE_RADIUS) {
            v.ability = crate.abilityType;
            const abilityCfg = window.Bumper.Config.ABILITIES[crate.abilityType];
            map.crates.splice(c, 1);

            if (v.isPlayer) {
              window.Bumper.Audio.playPickup();
            }
            if (particleSystem) {
              particleSystem.spawnBurst(crate.x, crate.y, abilityCfg.color, 16, 150);
              particleSystem.spawnFloatingText(
                v.x,
                v.y - 30,
                `${abilityCfg.icon} ${abilityCfg.name.toUpperCase()}`,
                abilityCfg.color
              );
            }
            break;
          }
        }
      }

      // Manchas de Aceite
      if (v.oilSlipTimer <= 0 && v.anchorTimer <= 0) {
        for (let p = map.oilPuddles.length - 1; p >= 0; p--) {
          const puddle = map.oilPuddles[p];
          // Periodo de gracia de 0.8s para el propio creador al soltar el charco detrás
          if (puddle.ownerId === v.id && puddle.maxLifetime - puddle.lifetime < 0.8) {
            continue;
          }
          const dist = Math.hypot(v.x - puddle.x, v.y - puddle.y);
          if (dist < puddle.radius + v.width * 0.42) {
            const oilCfg = window.Bumper.Config.ABILITIES.oil;
            v.oilSlipTimer = oilCfg.slipDuration; // 2 segundos sin control de dirección

            // Si no llevaba velocidad casi, darle un ligero deslizamiento
            if (Math.hypot(v.vx, v.vy) < 110) {
              const fwd = v.getForwardVector();
              v.vx = fwd.x * 160;
              v.vy = fwd.y * 160;
            }

            // Registrar dueño de la trampa por si cae al vacío
            if (puddle.ownerId && puddle.ownerId !== v.id) {
              v.lastAttackerId = puddle.ownerId;
              v.lastHitTimer = window.Bumper.Config.KILL_CREDIT_TIMEOUT;
            }

            window.Bumper.Audio.playOilSlip();
            if (particleSystem) {
              particleSystem.spawnBurst(puddle.x, puddle.y, '#10b981', 14, 120);
              particleSystem.spawnFloatingText(v.x, v.y - 32, '¡SIN CONTROL! (2s)', '#10b981');
            }

            // Consumir charco al activarse
            map.oilPuddles.splice(p, 1);
            break;
          }
        }
      }

      // 3. Comprobar Eliminación: cuando el 100% del chasis cruza el borde hacia el abismo
      const support = map.checkChassisSupport(v);
      v.supportRatio = support.supportRatio;

      if (support.isEliminated) {
        this.eliminateVehicle(v, vehicles, particleSystem, callbacks);
      }
    }
  },

  /**
   * Detecta y resuelve la colisión física entre dos vehículos usando SAT (OBB)
   * aplicando masa, velocidad actual, medidor de chatarra, Turbopropulsor y Ancla Pesada.
   */
  resolveVehicleCollision(v1, v2, particleSystem, callbacks) {
    // Filtro rápido por radio envolvente
    const dx = v2.x - v1.x;
    const dy = v2.y - v1.y;
    const centerDist = Math.hypot(dx, dy);
    if (centerDist > v1.length + v2.length) return;

    const collision = this.testOBBCollision(v1, v2);
    if (!collision.hit) return;

    const { nx, ny, overlap } = collision;

    // 1. Separación posicional para evitar interpenetración
    const v1Anchored = v1.anchorTimer > 0;
    const v2Anchored = v2.anchorTimer > 0;

    if (v1Anchored && v2Anchored) {
      return;
    } else if (v1Anchored) {
      v2.x += nx * (overlap + 2);
      v2.y += ny * (overlap + 2);
    } else if (v2Anchored) {
      v1.x -= nx * (overlap + 2);
      v1.y -= ny * (overlap + 2);
    } else {
      const totalMass = v1.model.physics.mass + v2.model.physics.mass;
      const r1 = v2.model.physics.mass / totalMass;
      const r2 = v1.model.physics.mass / totalMass;
      v1.x -= nx * (overlap + 1.5) * r1;
      v1.y -= ny * (overlap + 1.5) * r1;
      v2.x += nx * (overlap + 1.5) * r2;
      v2.y += ny * (overlap + 1.5) * r2;
    }

    // Punto medio del contacto para partículas y textos
    const contactX = (v1.x + v2.x) * 0.5;
    const contactY = (v1.y + v2.y) * 0.5;

    // 2. Caso especial: ANCLA PESADA ("cualquiera que te choque rebotará con el doble de su propia fuerza")
    if (v1Anchored || v2Anchored) {
      const anchored = v1Anchored ? v1 : v2;
      const striker = v1Anchored ? v2 : v1;
      const outNx = v1Anchored ? nx : -nx;
      const outNy = v1Anchored ? ny : -ny;

      const strikerSpeed = Math.max(195, Math.hypot(striker.vx, striker.vy));
      const strikerMass = striker.model.physics.mass;
      const reflectMult = window.Bumper.Config.ABILITIES.anchor.reflectMultiplier; // 2.0x

      // El agresor rebota con el doble de su propia fuerza (escalado además por su chatarra acumulada)
      const reflectVelocity = strikerSpeed * reflectMult * Math.min(1.8, Math.sqrt(strikerMass)) * (0.85 + striker.getKnockbackVulnerability() * 0.35);
      striker.vx = outNx * reflectVelocity;
      striker.vy = outNy * reflectVelocity;

      // Daño de chatarra por estrellarse contra el Ancla Pesada
      const scrapDmg = Math.round(14 + (strikerSpeed / 25) * strikerMass);
      striker.addScrap(scrapDmg, anchored);

      window.Bumper.Audio.playAnchorReflect();
      if (particleSystem) {
        particleSystem.spawnBurst(contactX, contactY, '#a855f7', 24, 260);
        particleSystem.spawnFloatingText(striker.x, striker.y - 32, `¡REBOTE x2! +${scrapDmg}%`, '#a855f7');
      }
      if (callbacks.onScreenShake) {
        callbacks.onScreenShake(12);
      }
      return;
    }

    // 3. Choque Estándar / Turbopropulsor
    // Velocidades individuales y componentes hacia el punto de impacto
    const speed1 = Math.hypot(v1.vx, v1.vy);
    const speed2 = Math.hypot(v2.vx, v2.vy);

    // Proyección de la velocidad de cada vehículo hacia el otro a lo largo de la normal
    const approach1 = Math.max(0, v1.vx * nx + v1.vy * ny);
    const approach2 = Math.max(0, -(v2.vx * nx + v2.vy * ny));
    const relativeApproach = (v1.vx - v2.vx) * nx + (v1.vy - v2.vy) * ny;

    // Si ya se están separando rápidamente, no volver a aplicar impulso
    if (relativeApproach < -40) return;

    const mass1 = v1.model.physics.mass;
    const mass2 = v2.model.physics.mass;

    const atkMult1 = v1.getAttackForceMultiplier(); // Incluye x2 si tiene Turbopropulsor
    const atkMult2 = v2.getAttackForceMultiplier();

    const vuln1 = v1.getKnockbackVulnerability(); // Sube con el Medidor de Chatarra (0%-200%)
    const vuln2 = v2.getKnockbackVulnerability();

    // Fuerza de impacto = (velocidad de embestida + velocidad base) * masa del atacante * multiplicador de habilidad
    const rawImpactFrom1 = (Math.max(approach1, speed1 * 0.65) + 75) * mass1 * atkMult1;
    const rawImpactFrom2 = (Math.max(approach2, speed2 * 0.65) + 75) * mass2 * atkMult2;

    // Cálculo de porcentaje de Chatarra añadido (basado en fuerza de choque recibida)
    const scrapAddedTo2 = Math.max(2, Math.round((rawImpactFrom1 / 52) * (v1.turboTimer > 0 ? 1.25 : 1.0)));
    const scrapAddedTo1 = Math.max(2, Math.round((rawImpactFrom2 / 52) * (v2.turboTimer > 0 ? 1.25 : 1.0)));

    // Aplicar daño de Chatarra ANTES del empuje para que el nuevo % ya influya en el lanzamiento
    if (approach1 > 25 || speed1 > speed2 * 0.8) {
      v2.addScrap(scrapAddedTo2, v1);
    } else {
      v2.addScrap(Math.max(1, Math.round(scrapAddedTo2 * 0.5)), v1);
    }

    if (approach2 > 25 || speed2 > speed1 * 0.8) {
      v1.addScrap(scrapAddedTo1, v2);
    } else {
      v1.addScrap(Math.max(1, Math.round(scrapAddedTo1 * 0.5)), v2);
    }

    // Recalcular vulnerabilidad con el % de chatarra actualizado
    const finalVuln1 = v1.getKnockbackVulnerability();
    const finalVuln2 = v2.getKnockbackVulnerability();

    // Impulso aplicado a cada vehículo:
    // El vehículo embestido sale despedido según la fuerza del atacante y su propio % de Chatarra
    const pushTo2 = (rawImpactFrom1 / mass2) * 0.62 * finalVuln2;
    const pushTo1 = (rawImpactFrom2 / mass1) * 0.62 * finalVuln1;

    // Amortiguar parte de la velocidad frontal del atacante y sumar vector de choque
    v1.vx = v1.vx * 0.45 - nx * pushTo1;
    v1.vy = v1.vy * 0.45 - ny * pushTo1;

    v2.vx = v2.vx * 0.45 + nx * pushTo2;
    v2.vy = v2.vy * 0.45 + ny * pushTo2;

    // Efectos audiovisuales del impacto
    const maxImpact = Math.max(rawImpactFrom1, rawImpactFrom2);
    const intensity = Math.min(2.0, maxImpact / 350);
    window.Bumper.Audio.playCrash(intensity);

    if (particleSystem) {
      const sparkColor = (v1.turboTimer > 0 || v2.turboTimer > 0) ? '#38bdf8' : '#fbbf24';
      particleSystem.spawnBurst(contactX, contactY, sparkColor, Math.floor(8 + intensity * 10), 140 + intensity * 90);

      if (scrapAddedTo2 >= 6) {
        particleSystem.spawnFloatingText(
          v2.x,
          v2.y - 26,
          `+${scrapAddedTo2}%`,
          v2.scrap >= 120 ? '#ef4444' : '#f59e0b'
        );
      }
      if (scrapAddedTo1 >= 6) {
        particleSystem.spawnFloatingText(
          v1.x,
          v1.y - 26,
          `+${scrapAddedTo1}%`,
          v1.scrap >= 120 ? '#ef4444' : '#f59e0b'
        );
      }
    }

    if (callbacks.onScreenShake && (v1.isPlayer || v2.isPlayer || intensity > 1.1)) {
      callbacks.onScreenShake(Math.min(14, intensity * 7.5));
    }
  },

  /**
   * Onda de Choque (Defensivo/Área): Pulso 360° alrededor del auto que empuja hacia atrás
   * a todos los vehículos cercanos.
   */
  triggerShockwave(caster, allVehicles, particleSystem) {
    const cfg = window.Bumper.Config.ABILITIES.shockwave;

    for (let i = 0; i < allVehicles.length; i++) {
      const target = allVehicles[i];
      if (target.id === caster.id || target.eliminated) continue;

      const dx = target.x - caster.x;
      const dy = target.y - caster.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= cfg.radius) {
        // Si el rival tiene Ancla Pesada activa, es inamovible
        if (target.anchorTimer > 0) {
          if (particleSystem) {
            particleSystem.spawnFloatingText(target.x, target.y - 28, '¡INAMOVIBLE!', '#a855f7');
          }
          continue;
        }

        const nx = dist > 0.001 ? dx / dist : 1;
        const ny = dist > 0.001 ? dy / dist : 0;

        // Mayor fuerza cuanto más cerca esté del epicentro + multiplicador de Chatarra del objetivo
        const falloff = 1.0 - (dist / cfg.radius) * 0.45;
        const dmg = Math.round(cfg.scrapDamage * falloff);
        target.addScrap(dmg, caster);

        const force = (cfg.pushForce * falloff / target.model.physics.mass) * target.getKnockbackVulnerability() * 0.72;
        target.vx += nx * force;
        target.vy += ny * force;

        if (particleSystem) {
          particleSystem.spawnBurst(target.x, target.y, '#facc15', 14, 180);
          particleSystem.spawnFloatingText(target.x, target.y - 28, `¡ONDA! +${dmg}%`, '#facc15');
        }
      }
    }
  },

  /**
   * Elimina instantáneamente a un vehículo cuyo chasis cruzó al 100% el borde hacia el abismo.
   */
  eliminateVehicle(victim, allVehicles, particleSystem, callbacks) {
    if (victim.eliminated) return;

    const aliveBefore = allVehicles.filter(v => !v.eliminated).length;
    victim.eliminated = true;
    victim.eliminationOrder = aliveBefore; // Puesto #6, #5, #4, #3, #2...
    victim.supportRatio = 0;

    // Adjudicar Kill al último vehículo que lo chocó o afectó
    let killer = null;
    if (victim.lastAttackerId && victim.lastHitTimer > 0) {
      killer = allVehicles.find(v => v.id === victim.lastAttackerId);
      if (killer && killer.id !== victim.id) {
        killer.kills += 1;
      }
    }

    window.Bumper.Audio.playFallElimination();

    if (particleSystem) {
      particleSystem.spawnBurst(victim.x, victim.y, '#ef4444', 28, 220);
      particleSystem.spawnFloatingText(victim.x, victim.y, '¡ELIMINADO!', '#ef4444');
    }

    if (callbacks.onVehicleEliminated) {
      callbacks.onVehicleEliminated(victim, killer);
    }
  },

  /**
   * Comprobación exacta de colisión SAT entre dos cajas orientadas (OBB).
   */
  testOBBCollision(v1, v2) {
    const c1 = v1.getCorners();
    const c2 = v2.getCorners();

    const axes = [
      v1.getForwardVector(),
      v1.getRightVector(),
      v2.getForwardVector(),
      v2.getRightVector()
    ];

    let minOverlap = Infinity;
    let smallestAxis = { x: 1, y: 0 };

    for (let i = 0; i < axes.length; i++) {
      const axis = axes[i];
      const p1 = this.projectCorners(c1, axis);
      const p2 = this.projectCorners(c2, axis);

      const overlap = Math.min(p1.max, p2.max) - Math.max(p1.min, p2.min);
      if (overlap <= 0) {
        return { hit: false };
      }
      if (overlap < minOverlap) {
        minOverlap = overlap;
        smallestAxis = axis;
      }
    }

    // Asegurar que la normal apunte de v1 hacia v2
    const dx = v2.x - v1.x;
    const dy = v2.y - v1.y;
    if (dx * smallestAxis.x + dy * smallestAxis.y < 0) {
      smallestAxis = { x: -smallestAxis.x, y: -smallestAxis.y };
    }

    return {
      hit: true,
      nx: smallestAxis.x,
      ny: smallestAxis.y,
      overlap: minOverlap
    };
  },

  projectCorners(corners, axis) {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < corners.length; i++) {
      const proj = corners[i].x * axis.x + corners[i].y * axis.y;
      if (proj < min) min = proj;
      if (proj > max) max = proj;
    }
    return { min, max };
  }
};
