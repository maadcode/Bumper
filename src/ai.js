/**
 * BUMPER - Inteligencia Artificial de Bots
 * Prioridad #1: Navegación hacia el centro seguro del mapa y recuperación con freno de mano.
 * Prioridad #2: Recolección de cajas de habilidades y embestidas tácticas.
 */
window.Bumper = window.Bumper || {};

window.Bumper.AI = {
  updateAll(dt, vehicles, map) {
    for (let i = 0; i < vehicles.length; i++) {
      const bot = vehicles[i];
      if (!bot.isBot || bot.eliminated) continue;
      this.updateBot(dt, bot, vehicles, map, i);
    }
  },

  updateBot(dt, bot, allVehicles, map, botIndex) {
    // Obtener zona segura actual (excluyendo bloques caídos y el anillo exterior que parpadea en rojo)
    const safeBounds = map.getActiveBounds(true);
    const safeRadius = Math.max(70, safeBounds.halfSpan - 58);

    // Posición futura predicha por inercia (0.45s adelante)
    const predX = bot.x + bot.vx * 0.45;
    const predY = bot.y + bot.vy * 0.45;

    const distFromCenter = Math.hypot(bot.x, bot.y);
    const predDistFromCenter = Math.max(Math.abs(predX), Math.abs(predY));
    const currentMaxCoord = Math.max(Math.abs(bot.x), Math.abs(bot.y));

    // Comprobar si está en peligro cerca del borde o saliendo de la zona segura
    const inDangerZone = currentMaxCoord > safeRadius || predDistFromCenter > safeRadius * 0.96;
    const movingOutward = (bot.x * bot.vx + bot.y * bot.vy) > 3500;

    // Punto de referencia en el centro seguro (con ligero desplazamiento orbital para no apilarse estáticamente)
    const orbitAngle = (Date.now() * 0.0012) + botIndex * 1.25;
    const centerTargetX = Math.cos(orbitAngle) * Math.min(45, safeRadius * 0.25);
    const centerTargetY = Math.sin(orbitAngle) * Math.min(45, safeRadius * 0.25);

    let targetX = centerTargetX;
    let targetY = centerTargetY;
    let wantHandbrake = false;
    let wantUseAbility = false;

    // PRIORIDAD #1 ABSOLUTA: Regresar y mantenerse en el centro seguro del mapa
    if (inDangerZone) {
      targetX = 0;
      targetY = 0;

      // Si la inercia lo empuja hacia el abismo, usar freno de mano o habilidad defensiva
      if (movingOutward) {
        wantHandbrake = true;

        // Si tiene Ancla Pesada y aún está sobre suelo firme pero deslizándose rápido al borde, clavarse
        if (bot.ability === 'anchor' && currentMaxCoord < safeBounds.halfSpan - 18 && Math.hypot(bot.vx, bot.vy) > 210) {
          wantUseAbility = true;
        }
      }
    } else {
      // PRIORIDAD #2: Dentro del área segura -> Buscar cajas de habilidad o embestir rivales hacia el borde
      let chosenCrate = null;
      if (!bot.ability && map.crates.length > 0) {
        let bestCrateScore = Infinity;
        for (let c = 0; c < map.crates.length; c++) {
          const crate = map.crates[c];
          if (crate.falling) continue;
          // Solo buscar cajas que estén dentro del área segura
          if (Math.max(Math.abs(crate.x), Math.abs(crate.y)) > safeRadius * 0.92) continue;

          const d = Math.hypot(crate.x - bot.x, crate.y - bot.y);
          // El Buggy (ligero) prioriza aún más recolectar ítems rápido
          const weightFactor = bot.modelId === 'light' ? 0.55 : 0.85;
          if (d * weightFactor < bestCrateScore) {
            bestCrateScore = d * weightFactor;
            chosenCrate = crate;
          }
        }
      }

      if (chosenCrate && Math.hypot(chosenCrate.x - bot.x, chosenCrate.y - bot.y) < 340) {
        targetX = chosenCrate.x;
        targetY = chosenCrate.y;
      } else {
        // Buscar al rival más oportuno sin salirse del centro seguro
        let bestTarget = null;
        let bestScore = Infinity;

        for (let i = 0; i < allVehicles.length; i++) {
          const other = allVehicles[i];
          if (other.id === bot.id || other.eliminated) continue;

          const d = Math.hypot(other.x - bot.x, other.y - bot.y);
          const otherMaxCoord = Math.max(Math.abs(other.x), Math.abs(other.y));

          // No perseguir rivales que ya están al filo extremo si eso pone en riesgo al bot
          if (otherMaxCoord > safeRadius * 1.04) continue;

          // Preferir objetivos cercanos o con alto % de chatarra
          const score = d - other.scrap * 0.65;
          if (score < bestScore) {
            bestScore = score;
            bestTarget = other;
          }
        }

        if (bestTarget) {
          // Suavizar el objetivo hacia el centro seguro para que el bot nunca pierda su prioridad central
          const centerBias = distFromCenter > safeRadius * 0.68 ? 0.45 : 0.18;
          targetX = bestTarget.x * (1 - centerBias) + centerTargetX * centerBias;
          targetY = bestTarget.y * (1 - centerBias) + centerTargetY * centerBias;
        }
      }
    }

    // Calcular dirección hacia el objetivo (targetX, targetY)
    const dx = targetX - bot.x;
    const dy = targetY - bot.y;
    const desiredAngle = Math.atan2(dy, dx);
    const angleDiff = this.normalizeAngle(desiredAngle - bot.angle);

    const fwd = bot.getForwardVector();
    const forwardSpeed = bot.vx * fwd.x + bot.vy * fwd.y;
    const totalSpeed = Math.hypot(bot.vx, bot.vy);

    // Control de aceleración / reversa y volante
    let throttle = 1;
    let steer = 0;

    if (Math.abs(angleDiff) > 0.11) {
      steer = angleDiff > 0 ? 1 : -1;
    }

    // Si necesita girar muy cerrado a buena velocidad, usar Derrape (Barra Espaciadora)
    if (Math.abs(angleDiff) > 1.05 && totalSpeed > 130) {
      wantHandbrake = true;
    }

    // Si está en peligro mirando hacia el borde y el centro está a su espalda, meter reversa de emergencia
    if (inDangerZone && Math.abs(angleDiff) > 2.15 && forwardSpeed < 90) {
      throttle = -1;
      steer = angleDiff > 0 ? -1 : 1; // Invertir volante en reversa para alinear cola hacia el centro
      wantHandbrake = false;
    }

    // Uso inteligente de la habilidad equipada
    if (bot.ability && !wantUseAbility) {
      wantUseAbility = this.shouldUseAbility(bot, allVehicles, safeRadius, inDangerZone, angleDiff);
    }

    bot.input.throttle = throttle;
    bot.input.steer = steer;
    bot.input.handbrake = wantHandbrake;
    bot.input.useAbility = wantUseAbility;
  },

  shouldUseAbility(bot, allVehicles, safeRadius, inDangerZone, angleDiffToTarget) {
    const ability = bot.ability;
    const fwd = bot.getForwardVector();

    if (ability === 'turbo') {
      // Usar Turbopropulsor si está apuntando hacia el centro seguro en emergencia
      if (inDangerZone && Math.abs(angleDiffToTarget) < 0.45) {
        return true;
      }
      // O si tiene un rival alineado al frente y hay margen seguro delante
      for (let i = 0; i < allVehicles.length; i++) {
        const other = allVehicles[i];
        if (other.id === bot.id || other.eliminated) continue;
        const dx = other.x - bot.x;
        const dy = other.y - bot.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 70 && dist < 240) {
          const dot = (dx * fwd.x + dy * fwd.y) / dist;
          const futureX = bot.x + fwd.x * 180;
          const futureY = bot.y + fwd.y * 180;
          if (dot > 0.88 && Math.max(Math.abs(futureX), Math.abs(futureY)) < safeRadius * 0.9) {
            return true;
          }
        }
      }
    } else if (ability === 'shockwave') {
      // Usar Onda de Choque si hay al menos un rival cerca (especialmente a corta distancia)
      for (let i = 0; i < allVehicles.length; i++) {
        const other = allVehicles[i];
        if (other.id === bot.id || other.eliminated || other.anchorTimer > 0) continue;
        const dist = Math.hypot(other.x - bot.x, other.y - bot.y);
        if (dist < 175) {
          return true;
        }
      }
    } else if (ability === 'anchor') {
      // Usar Ancla Pesada si un rival viene a embestirlo a gran velocidad
      for (let i = 0; i < allVehicles.length; i++) {
        const other = allVehicles[i];
        if (other.id === bot.id || other.eliminated) continue;
        const dx = bot.x - other.x;
        const dy = bot.y - other.y;
        const dist = Math.hypot(dx, dy);
        const otherSpeed = Math.hypot(other.vx, other.vy);
        if (dist < 135 && otherSpeed > 240) {
          const approach = (other.vx * dx + other.vy * dy) / dist;
          if (approach > 200) {
            return true;
          }
        }
      }
    } else if (ability === 'oil') {
      // Soltar Mancha de Aceite si hay algún rival persiguiéndolo o cerca detrás
      for (let i = 0; i < allVehicles.length; i++) {
        const other = allVehicles[i];
        if (other.id === bot.id || other.eliminated) continue;
        const dx = other.x - bot.x;
        const dy = other.y - bot.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 210) {
          return true;
        }
      }
    }

    return false;
  },

  normalizeAngle(angle) {
    while (angle > Math.PI) angle -= Math.PI * 2;
    while (angle < -Math.PI) angle += Math.PI * 2;
    return angle;
  }
};
