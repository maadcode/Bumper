import { GAME_CONFIG } from '../config/gameConfig';
import type { CarEntity } from '../entities/CarEntity';
import type { ArenaManager } from '../entities/ArenaManager';
import type { ActivePickup } from '../entities/PowerUpManager';

function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class BotController {
  public updateBots(
    cars: CarEntity[],
    arena: ArenaManager,
    pickups: ActivePickup[]
  ): void {
    const safeHalf = arena.getSafeHalfExtent();
    const dangerBound = Math.max(1.2, safeHalf - GAME_CONFIG.BOT_EDGE_DANGER_MARGIN);

    for (let i = 0; i < cars.length; i++) {
      const bot = cars[i];
      if (bot.isPlayer || bot.status !== 'ACTIVE') continue;

      const onWarningTile = arena.isWarningAt(bot.x, bot.z);
      const nearEdge =
        Math.abs(bot.x) > dangerBound ||
        Math.abs(bot.z) > dangerBound ||
        onWarningTile;

      // Priority 1: SURVIVE
      if (nearEdge) {
        bot.aiState = 'SURVIVE';
        // Slight per-bot offset around center so bots don't clump identically
        const angleBias = bot.id * 1.1;
        const targetX = Math.cos(angleBias) * 1.5;
        const targetZ = Math.sin(angleBias) * 1.5;
        this.steerToward(bot, targetX, targetZ, true);

        // Emergency defensive ability usage
        if (bot.equippedPowerUp === 'ANCHOR' && bot.knockbackTimer > 0) {
          bot.usePowerUpPressed = true;
        } else if (bot.equippedPowerUp === 'TURBO') {
          const fwdX = -Math.sin(bot.yaw);
          const fwdZ = -Math.cos(bot.yaw);
          const distToCenter = Math.hypot(bot.x, bot.z);
          const toCenterDot =
            distToCenter > 0.001
              ? (fwdX * -bot.x + fwdZ * -bot.z) / distToCenter
              : 1;
          if (toCenterDot > 0.6) {
            bot.usePowerUpPressed = true;
          }
        }
        continue;
      }

      // Priority 2: COLLECT safe power-up
      let bestPickup: ActivePickup | null = null;
      if (bot.equippedPowerUp === null && pickups.length > 0) {
        let bestDistSq = Infinity;
        const pickupBound = Math.max(1.0, safeHalf - 2.0);
        for (let p = 0; p < pickups.length; p++) {
          const pickup = pickups[p];
          if (
            Math.abs(pickup.x) > pickupBound ||
            Math.abs(pickup.z) > pickupBound
          ) {
            continue;
          }
          const dx = pickup.x - bot.x;
          const dz = pickup.z - bot.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestPickup = pickup;
          }
        }
      }

      if (bestPickup !== null) {
        bot.aiState = 'COLLECT';
        this.steerToward(bot, bestPickup.x, bestPickup.z, false);
        continue;
      }

      // Priority 3: ATTACK best rival
      bot.aiState = 'ATTACK';
      let targetCar: CarEntity | null = null;
      let bestScore = Infinity;

      for (let j = 0; j < cars.length; j++) {
        const other = cars[j];
        if (other.id === bot.id || other.status !== 'ACTIVE') continue;

        const dx = other.x - bot.x;
        const dz = other.z - bot.z;
        const dist = Math.hypot(dx, dz);
        // Prefer closer rivals or rivals closer to the edge
        const edgeDist = Math.max(Math.abs(other.x), Math.abs(other.z));
        const score = dist - edgeDist * 0.45;
        if (score < bestScore) {
          bestScore = score;
          targetCar = other;
        }
      }

      if (targetCar) {
        // Predictive lead ramming clamped inside safe arena
        const leadTime = 0.32;
        const clampBound = Math.max(1.0, safeHalf - 1.5);
        const leadX = Math.max(
          -clampBound,
          Math.min(clampBound, targetCar.x + targetCar.vx * leadTime)
        );
        const leadZ = Math.max(
          -clampBound,
          Math.min(clampBound, targetCar.z + targetCar.vz * leadTime)
        );

        this.steerToward(bot, leadX, leadZ, false);
        this.considerAttackPowerUp(bot, targetCar, safeHalf);
      } else {
        this.steerToward(bot, 0, 0, false);
      }
    }
  }

  private steerToward(
    bot: CarEntity,
    targetX: number,
    targetZ: number,
    urgent: boolean
  ): void {
    const dx = targetX - bot.x;
    const dz = targetZ - bot.z;
    const desiredYaw = Math.atan2(-dx, -dz);
    const diff = wrapAngle(desiredYaw - bot.yaw);

    const steer = Math.max(-1, Math.min(1, diff * 2.2));
    bot.steerInput = steer;

    if (Math.abs(diff) > 2.25) {
      bot.throttleInput = urgent ? -0.45 : 0.25;
    } else if (Math.abs(diff) > 1.2) {
      bot.throttleInput = 0.65;
    } else {
      bot.throttleInput = 1.0;
    }
  }

  private considerAttackPowerUp(
    bot: CarEntity,
    target: CarEntity,
    safeHalf: number
  ): void {
    if (!bot.equippedPowerUp) return;

    const dx = target.x - bot.x;
    const dz = target.z - bot.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.1) return;

    const fwdX = -Math.sin(bot.yaw);
    const fwdZ = -Math.cos(bot.yaw);
    const aimDot = (dx / dist) * fwdX + (dz / dist) * fwdZ;

    if (bot.equippedPowerUp === 'GRENADE') {
      if (dist >= 3.0 && dist <= 13.5 && aimDot > 0.82) {
        bot.usePowerUpPressed = true;
      }
    } else if (bot.equippedPowerUp === 'TURBO') {
      // Only turbo-charge if safely away from the edge ahead
      const aheadX = bot.x + fwdX * 7.0;
      const aheadZ = bot.z + fwdZ * 7.0;
      if (
        dist <= 11.5 &&
        aimDot > 0.88 &&
        Math.abs(aheadX) < safeHalf - 1.5 &&
        Math.abs(aheadZ) < safeHalf - 1.5
      ) {
        bot.usePowerUpPressed = true;
      }
    } else if (bot.equippedPowerUp === 'ANCHOR') {
      if (dist <= 4.2 || bot.knockbackTimer > 0) {
        bot.usePowerUpPressed = true;
      }
    }
  }
}
