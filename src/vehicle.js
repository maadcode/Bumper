/**
 * BUMPER - Clase de Vehículo (Jugador y Bots)
 * Implementa física de inercia, control tanque/arcade, derrape (drift),
 * medidor de chatarra (0%-200%), ranura única de habilidad y estados alterados.
 */
window.Bumper = window.Bumper || {};

class BumperVehicle {
  constructor(options) {
    const cfg = window.Bumper.Config;
    const modelCfg = cfg.VEHICLES.find(v => v.id === options.modelId) || cfg.VEHICLES[1];

    this.id = options.id;
    this.name = options.name || 'Piloto';
    this.isPlayer = !!options.isPlayer;
    this.isBot = !!options.isBot;
    this.modelId = modelCfg.id;
    this.model = modelCfg;
    this.palette = options.palette || modelCfg.colors;

    // Posición y orientación
    this.x = options.x || 0;
    this.y = options.y || 0;
    this.angle = options.angle || 0; // En radianes (0 = derecha)

    // Velocidad e inercia lineal
    this.vx = 0;
    this.vy = 0;
    this.angularVelocity = 0;

    // Dimensiones del chasis
    this.width = modelCfg.physics.width;
    this.length = modelCfg.physics.length;
    this.collisionRadius = Math.hypot(this.width, this.length) * 0.42;

    // Medidor de Chatarra (0% - 200%)
    this.scrap = 0;

    // Ranura única de habilidad
    this.ability = null; // 'turbo' | 'shockwave' | 'anchor' | 'oil' | null

    // Estados de habilidades y trampas
    this.turboTimer = 0;      // Turbopropulsor activo (1.0s)
    this.anchorTimer = 0;     // Ancla pesada activa (1.5s)
    this.oilSlipTimer = 0;    // Pérdida de control por mancha de aceite (2.0s)
    this.oilSlideAngle = 0;   // Ángulo visual de derrape descontrolado en aceite

    // Estado de soporte y eliminación
    this.eliminated = false;
    this.eliminationOrder = 0; // Puesto final (6 down to 1)
    this.fallingAnim = 0;      // 0 a 1 mientras cae al vacío tras ser eliminado
    this.supportRatio = 1.0;   // Proporción del chasis sobre la plataforma (1.0 = seguro, 0.0 = eliminado)

    // Estadísticas de la partida
    this.kills = 0;
    this.damageDealt = 0;      // % total de daño por choque infligido a rivales
    this.survivalTime = 0;

    // Registro de último agresor para adjudicar Kills al caer al vacío
    this.lastAttackerId = null;
    this.lastHitTimer = 0;
    this.hitFlashTimer = 0;

    // Controles de entrada actuales
    this.input = {
      throttle: 0,   // 1 = acelerar (W/Up), -1 = frenar/reversa (S/Down), 0 = neutro
      steer: 0,      // -1 = izquierda (A/Left), 1 = derecha (D/Right), 0 = recto
      handbrake: false, // Barra espaciadora
      useAbility: false // E / Shift
    };

    this.isDrifting = false;
  }

  // Vector unitario hacia adelante del vehículo
  getForwardVector() {
    return {
      x: Math.cos(this.angle),
      y: Math.sin(this.angle)
    };
  }

  // Vector unitario lateral derecho del vehículo
  getRightVector() {
    return {
      x: -Math.sin(this.angle),
      y: Math.cos(this.angle)
    };
  }

  // Devuelve las 4 esquinas del chasis rotado (OBB) en orden horario
  getCorners() {
    const halfL = this.length * 0.5;
    const halfW = this.width * 0.5;
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);

    // Local corners: Front-Right, Front-Left, Rear-Left, Rear-Right
    return [
      {
        x: this.x + cos * halfL - sin * halfW,
        y: this.y + sin * halfL + cos * halfW
      },
      {
        x: this.x + cos * halfL + sin * halfW,
        y: this.y + sin * halfL - cos * halfW
      },
      {
        x: this.x - cos * halfL + sin * halfW,
        y: this.y - sin * halfL - cos * halfW
      },
      {
        x: this.x - cos * halfL - sin * halfW,
        y: this.y - sin * halfL + cos * halfW
      }
    ];
  }

  // Añade porcentaje al Medidor de Chatarra (0% - 200%)
  addScrap(amount, attackerVehicle = null) {
    const cfg = window.Bumper.Config;
    const cleanAmount = Math.max(0, amount);
    this.scrap = Math.min(cfg.MAX_SCRAP, this.scrap + cleanAmount);
    this.hitFlashTimer = 0.22;

    if (attackerVehicle && attackerVehicle.id !== this.id) {
      this.lastAttackerId = attackerVehicle.id;
      this.lastHitTimer = cfg.KILL_CREDIT_TIMEOUT;
      attackerVehicle.damageDealt += cleanAmount;
    }
  }

  // Multiplicador de empuje recibido según el Medidor de Chatarra (0% - 200%)
  getKnockbackVulnerability() {
    // A 0% = 1.0x, a 100% = 2.25x, a 200% = 3.5x (más el modificador propio del chasis)
    const scrapFactor = 1.0 + (this.scrap / 100) * 1.25;
    return scrapFactor * this.model.physics.knockbackResist;
  }

  // Multiplicador de fuerza de ataque actual
  getAttackForceMultiplier() {
    let mult = this.model.physics.pushBonus;
    if (this.turboTimer > 0) {
      mult *= window.Bumper.Config.ABILITIES.turbo.forceMultiplier; // x2 con Turbopropulsor
    }
    return mult;
  }

  // Activa la habilidad equipada en la ranura única
  activateAbility(map, allVehicles, particleSystem) {
    if (!this.ability || this.eliminated) return false;

    const abilityType = this.ability;
    const cfg = window.Bumper.Config.ABILITIES[abilityType];
    if (!cfg) return false;

    // Consumir la ranura única de habilidad
    this.ability = null;
    window.Bumper.Audio.playAbility(abilityType);

    if (abilityType === 'turbo') {
      // Turbopropulsor: impulso explosivo hacia adelante por 1s y x2 de empuje
      this.turboTimer = cfg.duration;
      const fwd = this.getForwardVector();
      this.vx += fwd.x * cfg.speedBoost;
      this.vy += fwd.y * cfg.speedBoost;
      if (particleSystem) {
        particleSystem.spawnBurst(this.x - fwd.x * 28, this.y - fwd.y * 28, '#38bdf8', 18, 220);
      }
    } else if (abilityType === 'shockwave') {
      // Onda de Choque: pulso 360° que empuja hacia atrás a todos los vehículos cercanos
      map.addShockwaveVisual(this.x, this.y, cfg.radius, cfg.color);
      if (particleSystem) {
        particleSystem.spawnBurst(this.x, this.y, '#facc15', 26, 280);
      }
      window.Bumper.Physics.triggerShockwave(this, allVehicles, particleSystem);
    } else if (abilityType === 'anchor') {
      // Ancla Pesada: clava el auto al suelo por 1.5s (inmóvil pero inamovible, rebota x2)
      this.anchorTimer = cfg.duration;
      this.vx = 0;
      this.vy = 0;
      this.angularVelocity = 0;
      if (particleSystem) {
        particleSystem.spawnBurst(this.x, this.y, '#a855f7', 16, 140);
      }
    } else if (abilityType === 'oil') {
      // Mancha de Aceite: deja un charco detrás del auto
      const fwd = this.getForwardVector();
      const dropX = this.x - fwd.x * (this.length * 0.65);
      const dropY = this.y - fwd.y * (this.length * 0.65);
      map.addOilPuddle(dropX, dropY, this.id);
      if (particleSystem) {
        particleSystem.spawnBurst(dropX, dropY, '#10b981', 12, 95);
      }
    }

    return true;
  }

  update(dt, map, allVehicles, particleSystem) {
    if (this.eliminated) {
      this.fallingAnim = Math.min(1, this.fallingAnim + dt * 1.8);
      this.angle += dt * 4.5;
      return;
    }

    this.survivalTime += dt;

    // Reducir contadores temporales
    if (this.lastHitTimer > 0) {
      this.lastHitTimer = Math.max(0, this.lastHitTimer - dt);
      if (this.lastHitTimer === 0) {
        this.lastAttackerId = null;
      }
    }
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    }

    // Procesar activación de habilidad si se pulsó E / Shift
    if (this.input.useAbility && this.ability) {
      this.activateAbility(map, allVehicles, particleSystem);
      this.input.useAbility = false;
    }

    // 1. Estado: Ancla Pesada activa (inmóvil e inamovible por 1.5s)
    if (this.anchorTimer > 0) {
      this.anchorTimer = Math.max(0, this.anchorTimer - dt);
      this.vx = 0;
      this.vy = 0;
      this.isDrifting = false;
      return;
    }

    const phys = this.model.physics;
    const fwd = this.getForwardVector();
    const right = this.getRightVector();

    // Descomponer velocidad actual en componente frontal y componente lateral
    let forwardSpeed = this.vx * fwd.x + this.vy * fwd.y;
    let lateralSpeed = this.vx * right.x + this.vy * right.y;
    const totalSpeed = Math.hypot(this.vx, this.vy);

    // 2. Estado: Mancha de Aceite (pierde el control de dirección durante 2 segundos, deslizándose en la línea que llevaba)
    if (this.oilSlipTimer > 0) {
      this.oilSlipTimer = Math.max(0, this.oilSlipTimer - dt);
      this.oilSlideAngle += dt * 7.5;
      // Se desliza en la línea que llevaba con fricción mínima y sin control de volante
      this.vx *= Math.pow(0.992, dt * 60);
      this.vy *= Math.pow(0.992, dt * 60);
      this.x += this.vx * dt;
      this.y += this.vy * dt;

      if (Math.random() < 0.45) {
        map.addSkidMark(this.x, this.y, this.angle, true);
      }
      return;
    }

    // 3. Estado: Turbopropulsor activo
    if (this.turboTimer > 0) {
      this.turboTimer = Math.max(0, this.turboTimer - dt);
      this.vx += fwd.x * (phys.acceleration * 1.65) * dt;
      this.vy += fwd.y * (phys.acceleration * 1.65) * dt;
      if (particleSystem && Math.random() < 0.75) {
        particleSystem.spawnFlame(
          this.x - fwd.x * (this.length * 0.52),
          this.y - fwd.y * (this.length * 0.52),
          -fwd.x * 120 + (Math.random() - 0.5) * 40,
          -fwd.y * 120 + (Math.random() - 0.5) * 40,
          '#38bdf8'
        );
      }
    }

    // 4. Giro del volante (A/D o Izquierda/Derecha): SOLO gira si el auto está en movimiento
    const minSpeedToTurn = 12;
    this.isDrifting = false;

    if (totalSpeed > minSpeedToTurn && this.input.steer !== 0) {
      // Factor de velocidad para que el giro sea proporcional al movimiento al arrancar
      const movementFactor = Math.min(1.0, (totalSpeed - minSpeedToTurn) / 75);
      // Invertir sentido de giro al ir en clara reversa
      const reverseDir = forwardSpeed < -20 ? -1 : 1;
      let effectiveTurnRate = phys.turnSpeed * movementFactor * reverseDir;

      if (this.input.handbrake) {
        // Barra Espaciadora: Freno de mano / Derrape (Drift) -> Gira cerradamente sin perder impulso lineal
        effectiveTurnRate *= phys.driftTurnMultiplier;
        this.isDrifting = true;
      }

      this.angle += this.input.steer * effectiveTurnRate * dt;
    } else if (this.input.handbrake && totalSpeed > 65) {
      this.isDrifting = true;
    }

    // Recalcular vectores tras girar el volante
    const newFwd = this.getForwardVector();
    const newRight = this.getRightVector();
    forwardSpeed = this.vx * newFwd.x + this.vy * newFwd.y;
    lateralSpeed = this.vx * newRight.x + this.vy * newRight.y;

    // 5. Aceleración (W/Arriba) y Freno/Reversa (S/Abajo)
    if (this.input.throttle > 0) {
      // Acelerar hacia adelante
      if (this.input.handbrake && this.input.steer !== 0) {
        // Durante un Drift con acelerador: conserva el impulso lineal y redirige parte del empuje al nuevo ángulo
        forwardSpeed += phys.acceleration * 0.92 * dt;
      } else {
        forwardSpeed += phys.acceleration * dt;
      }
    } else if (this.input.throttle < 0) {
      // Frenar si va hacia adelante, o acelerar en reversa
      if (forwardSpeed > 15) {
        forwardSpeed -= phys.brakePower * dt;
      } else {
        forwardSpeed -= phys.acceleration * 0.72 * dt;
      }
    }

    // Freno de mano de emergencia (cuando se pulsa Espacio sin acelerar o frenando cerca del borde)
    if (this.input.handbrake && this.input.throttle <= 0) {
      // Permite clavar frenos de emergencia para no caer al vacío tras fallar una embestida
      forwardSpeed *= Math.pow(0.91, dt * 60);
      lateralSpeed *= Math.pow(0.91, dt * 60);
    }

    // 6. Tracción lateral e Inercia (afectada por el Medidor de Chatarra 0%-200% y el Drift)
    // A mayor porcentaje de chatarra, el auto pierde tracción y patina más
    const scrapTractionPenalty = (this.scrap / 200) * 0.45; // Hasta 45% menos agarre lateral a 200% de chatarra

    if (this.isDrifting) {
      // En modo Drift: permite deslizarse conservando el momento lineal mientras redirige progresivamente el vector
      const driftRedirect = 0.055 * (1 - scrapTractionPenalty * 0.5);
      const speedBefore = Math.hypot(forwardSpeed, lateralSpeed);
      lateralSpeed *= Math.pow(phys.driftGrip, dt * 60);

      // Transferir parte del momento lineal al nuevo frente del vehículo para no perder impulso al derrapar
      if (this.input.throttle > 0 && speedBefore > 80) {
        const targetForward = Math.min(phys.maxSpeed * 1.02, Math.max(forwardSpeed, speedBefore * 0.96));
        forwardSpeed = forwardSpeed + (targetForward - forwardSpeed) * driftRedirect * (dt * 60);
      }

      // Efectos visuales y sonoros de derrape
      if (totalSpeed > 95) {
        const rearX = this.x - newFwd.x * (this.length * 0.42);
        const rearY = this.y - newFwd.y * (this.length * 0.42);
        const wheelOffset = this.width * 0.36;
        map.addSkidMark(rearX + newRight.x * wheelOffset, rearY + newRight.y * wheelOffset, this.angle);
        map.addSkidMark(rearX - newRight.x * wheelOffset, rearY - newRight.y * wheelOffset, this.angle);

        if (this.isPlayer) {
          window.Bumper.Audio.playDriftScreech();
        }
        if (particleSystem && Math.random() < 0.45) {
          particleSystem.spawnSpark(rearX, rearY, '#fb923c');
        }
      }
    } else {
      // Agarre lateral normal (reducido si tiene mucha chatarra acumulada)
      const effectiveLateralDamping = Math.min(0.975, (1 - phys.lateralGrip * 0.22) + scrapTractionPenalty * 0.14);
      lateralSpeed *= Math.pow(effectiveLateralDamping, dt * 60);
    }

    // Resistencia lineal suave (Inercia: los autos no se detienen en seco)
    const dragFactor = this.input.throttle === 0 ? phys.linearDrag : 0.994;
    forwardSpeed *= Math.pow(dragFactor, dt * 60);

    // Límite suave de velocidad punta (permite superar temporalmente la velocidad punta por choques o Turbopropulsor)
    const currentMaxFwd = this.turboTimer > 0 ? phys.maxSpeed + 280 : phys.maxSpeed;
    if (forwardSpeed > currentMaxFwd) {
      forwardSpeed = currentMaxFwd + (forwardSpeed - currentMaxFwd) * Math.pow(0.92, dt * 60);
    } else if (forwardSpeed < -phys.reverseMaxSpeed) {
      forwardSpeed = -phys.reverseMaxSpeed + (forwardSpeed + phys.reverseMaxSpeed) * Math.pow(0.92, dt * 60);
    }

    // Reconstruir vector de velocidad global
    this.vx = newFwd.x * forwardSpeed + newRight.x * lateralSpeed;
    this.vy = newFwd.y * forwardSpeed + newRight.y * lateralSpeed;

    // Actualizar posición
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Emitir humo si el Medidor de Chatarra es alto (> 80%)
    if (this.scrap >= 80 && particleSystem && Math.random() < (this.scrap / 260)) {
      particleSystem.spawnSmoke(
        this.x + (Math.random() - 0.5) * 18,
        this.y + (Math.random() - 0.5) * 18,
        this.scrap >= 150 ? '#ef4444' : '#64748b'
      );
    }
  }
}

window.Bumper.Vehicle = BumperVehicle;
