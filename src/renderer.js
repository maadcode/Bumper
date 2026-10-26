/**
 * BUMPER - Sistema de Partículas y Renderizador 2D (Vista Cenital / Top-Down)
 * Dibuja el abismo, la plataforma 10x10, los 3 modelos de vehículos, cajas, habilidades y efectos.
 */
window.Bumper = window.Bumper || {};

class BumperParticleSystem {
  constructor() {
    this.particles = [];
    this.floatingTexts = [];
  }

  reset() {
    this.particles = [];
    this.floatingTexts = [];
  }

  spawnBurst(x, y, color, count = 12, maxSpeed = 180) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * maxSpeed;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2.5 + Math.random() * 4.5,
        color,
        alpha: 1,
        life: 0.28 + Math.random() * 0.35,
        maxLife: 0.6
      });
    }
  }

  spawnSpark(x, y, color = '#fb923c') {
    const angle = Math.random() * Math.PI * 2;
    const speed = 40 + Math.random() * 90;
    this.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 2 + Math.random() * 2.5,
      color,
      alpha: 1,
      life: 0.18 + Math.random() * 0.15,
      maxLife: 0.33
    });
  }

  spawnFlame(x, y, vx, vy, color = '#38bdf8') {
    this.particles.push({
      x,
      y,
      vx,
      vy,
      size: 5 + Math.random() * 5,
      color,
      alpha: 0.95,
      life: 0.18 + Math.random() * 0.12,
      maxLife: 0.3
    });
  }

  spawnSmoke(x, y, color = '#64748b') {
    this.particles.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 35,
      vy: (Math.random() - 0.5) * 35,
      size: 5 + Math.random() * 6,
      color,
      alpha: 0.55,
      life: 0.45 + Math.random() * 0.3,
      maxLife: 0.75
    });
  }

  spawnFloatingText(x, y, text, color = '#ffffff') {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      alpha: 1,
      vy: -48,
      life: 0.95,
      maxLife: 0.95
    });
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      p.life -= dt;
      p.alpha = Math.max(0, p.life / p.maxLife);
      if (p.life <= 0) {
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y += ft.vy * dt;
      ft.life -= dt;
      ft.alpha = Math.max(0, ft.life / ft.maxLife);
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }
}

class BumperRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.shakeAmount = 0;

    // Estrellas / partículas de fondo del abismo
    this.voidStars = [];
    for (let i = 0; i < 85; i++) {
      this.voidStars.push({
        x: (Math.random() - 0.5) * 1800,
        y: (Math.random() - 0.5) * 1800,
        size: 1 + Math.random() * 2.5,
        depth: 0.2 + Math.random() * 0.8,
        alpha: 0.15 + Math.random() * 0.5
      });
    }
  }

  triggerShake(amount) {
    this.shakeAmount = Math.max(this.shakeAmount, amount);
  }

  resize() {
    if (!this.canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;
    this.dpr = dpr;
    this.width = rect.width;
    this.height = rect.height;
  }

  render(dt, map, vehicles, particleSystem) {
    const ctx = this.ctx;
    if (!ctx) return;

    if (this.shakeAmount > 0) {
      this.shakeAmount = Math.max(0, this.shakeAmount - dt * 32);
    }

    ctx.save();
    ctx.scale(this.dpr || 1, this.dpr || 1);

    // 1. Fondo del Abismo Profundo
    this.drawAbyssBackground(ctx, map);

    // Calcular escala de cámara para que la plataforma 10x10 siempre sea claramente visible
    const padding = 110;
    const minViewportDim = Math.min(this.width, this.height);
    const scale = Math.min(1.08, Math.max(0.45, (minViewportDim - padding) / map.totalSize));

    const shakeX = (Math.random() - 0.5) * this.shakeAmount;
    const shakeY = (Math.random() - 0.5) * this.shakeAmount;

    ctx.translate(this.width * 0.5 + shakeX, this.height * 0.5 + shakeY);
    ctx.scale(scale, scale);

    // 2. Bloques que están cayendo al vacío (se dibujan debajo de la plataforma activa)
    this.drawTilesByState(ctx, map, 'falling');

    // 3. Plataforma activa (bloques intactos y en parpadeo rojo de advertencia)
    this.drawPlatformShadowAndCliff(ctx, map);
    this.drawTilesByState(ctx, map, 'intact');
    this.drawTilesByState(ctx, map, 'warning');
    this.drawPlatformBorderHazard(ctx, map);

    // 4. Huellas de derrape y Manchas de Aceite
    this.drawSkidMarks(ctx, map);
    this.drawOilPuddles(ctx, map);

    // 5. Cajas de Habilidades
    this.drawCrates(ctx, map);

    // 6. Ondas de Choque en expansión
    this.drawShockwaves(ctx, map);

    // 7. Vehículos que están cayendo al abismo (eliminados recientemente)
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (v.eliminated && v.fallingAnim < 1) {
        this.drawVehicle(ctx, v);
      }
    }

    // 8. Vehículos vivos en la plataforma
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!v.eliminated) {
        this.drawVehicle(ctx, v);
      }
    }

    // 9. Partículas y textos flotantes de daño / habilidades
    this.drawParticles(ctx, particleSystem);

    ctx.restore();
  }

  drawAbyssBackground(ctx, map) {
    const grad = ctx.createRadialGradient(
      this.width * 0.5, this.height * 0.5, 40,
      this.width * 0.5, this.height * 0.5, Math.max(this.width, this.height) * 0.75
    );
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.55, '#070b14');
    grad.addColorStop(1, '#020409');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Cuadrícula abismal lejana en el fondo del vacío
    ctx.save();
    ctx.translate(this.width * 0.5, this.height * 0.5);
    ctx.strokeStyle = 'rgba(30, 58, 138, 0.12)';
    ctx.lineWidth = 1;
    const gridStep = 65;
    for (let x = -780; x <= 780; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, -780);
      ctx.lineTo(x, 780);
      ctx.stroke();
    }
    for (let y = -780; y <= 780; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(-780, y);
      ctx.lineTo(780, y);
      ctx.stroke();
    }

    // Partículas flotantes en el vacío
    const t = Date.now() * 0.0004;
    for (let i = 0; i < this.voidStars.length; i++) {
      const s = this.voidStars[i];
      const px = ((s.x + Math.sin(t + i) * 30) % 900);
      const py = ((s.y + Math.cos(t + i * 0.7) * 30) % 900);
      ctx.fillStyle = `rgba(56, 189, 248, ${s.alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, s.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawPlatformShadowAndCliff(ctx, map) {
    const bounds = map.getActiveBounds(false);
    if (bounds.width <= 0) return;

    // Resplandor abismal alrededor de la plataforma
    ctx.save();
    ctx.shadowColor = map.warningActive ? 'rgba(239, 68, 68, 0.45)' : 'rgba(14, 165, 233, 0.25)';
    ctx.shadowBlur = 45;
    ctx.fillStyle = '#090d16';
    ctx.fillRect(bounds.minX, bounds.minY, bounds.width, bounds.height);
    ctx.restore();

    // Pared tridimensional inferior de la plataforma suspendida
    const cliffDepth = 22;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(bounds.minX, bounds.maxY, bounds.width, cliffDepth);

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.strokeRect(bounds.minX, bounds.maxY, bounds.width, cliffDepth);
  }

  drawTilesByState(ctx, map, targetState) {
    const ts = map.tileSize;

    for (let r = 0; r < map.gridSize; r++) {
      for (let c = 0; c < map.gridSize; c++) {
        const tile = map.tiles[r][c];
        if (tile.state !== targetState) continue;

        ctx.save();

        if (targetState === 'falling') {
          const scale = Math.max(0.05, 1 - tile.fallProgress * 0.78);
          const alpha = Math.max(0, 1 - tile.fallProgress);
          ctx.globalAlpha = alpha;
          ctx.translate(tile.centerX, tile.centerY + tile.fallProgress * 120);
          ctx.rotate(tile.rotOffset * tile.fallProgress);
          ctx.scale(scale, scale);
          ctx.translate(-ts * 0.5, -ts * 0.5);

          ctx.fillStyle = '#450a0a';
          ctx.fillRect(2, 2, ts - 4, ts - 4);
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2;
          ctx.strokeRect(2, 2, ts - 4, ts - 4);
          ctx.restore();
          continue;
        }

        const drawX = tile.x + (targetState === 'warning' ? tile.shakeX : 0);
        const drawY = tile.y + (targetState === 'warning' ? tile.shakeY : 0);

        // Color base del bloque según su anillo
        const isCenter2x2 = tile.ringIndex === 4;
        if (targetState === 'warning') {
          const flash = 0.5 + 0.5 * Math.sin(tile.warningFlash);
          ctx.fillStyle = flash > 0.45 ? '#991b1b' : '#450a0a';
        } else if (isCenter2x2) {
          ctx.fillStyle = '#1e293b';
        } else {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#172033' : '#131c2e';
        }

        ctx.fillRect(drawX + 1.5, drawY + 1.5, ts - 3, ts - 3);

        // Bisel interior metálico
        ctx.strokeStyle = targetState === 'warning' ? '#f87171' : '#26354d';
        ctx.lineWidth = targetState === 'warning' ? 2.5 : 1.5;
        ctx.strokeRect(drawX + 3, drawY + 3, ts - 6, ts - 6);

        // Marca especial en el centro seguro 2x2
        if (isCenter2x2 && targetState === 'intact') {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
          ctx.lineWidth = 2;
          ctx.strokeRect(drawX + 10, drawY + 10, ts - 20, ts - 20);
        }

        // Icono de peligro si está parpadeando en rojo
        if (targetState === 'warning') {
          ctx.fillStyle = 'rgba(254, 202, 202, 0.85)';
          ctx.font = 'bold 20px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('⚠', drawX + ts * 0.5, drawY + ts * 0.5);
        } else {
          // Remaches en las esquinas del bloque
          ctx.fillStyle = '#334155';
          const inset = 8;
          ctx.fillRect(drawX + inset, drawY + inset, 3, 3);
          ctx.fillRect(drawX + ts - inset - 3, drawY + inset, 3, 3);
          ctx.fillRect(drawX + inset, drawY + ts - inset - 3, 3, 3);
          ctx.fillRect(drawX + ts - inset - 3, drawY + ts - inset - 3, 3, 3);
        }

        ctx.restore();
      }
    }
  }

  drawPlatformBorderHazard(ctx, map) {
    const bounds = map.getActiveBounds(false);
    if (bounds.width <= 0) return;

    ctx.save();
    ctx.strokeStyle = map.warningActive ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 4;
    ctx.strokeRect(bounds.minX, bounds.minY, bounds.width, bounds.height);
    ctx.restore();
  }

  drawSkidMarks(ctx, map) {
    for (let i = 0; i < map.skidMarks.length; i++) {
      const m = map.skidMarks[i];
      ctx.save();
      ctx.globalAlpha = m.alpha;
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);
      ctx.fillStyle = m.color;
      ctx.fillRect(-5, -2.5, 10, 5);
      ctx.restore();
    }
  }

  drawOilPuddles(ctx, map) {
    for (let i = 0; i < map.oilPuddles.length; i++) {
      const p = map.oilPuddles[i];
      const fade = Math.min(1, p.lifetime / 2.0);
      ctx.save();
      ctx.globalAlpha = fade * 0.92;
      ctx.translate(p.x, p.y);

      // Charco viscoso oscuro con reflejo iridiscente verde/púrpura
      ctx.fillStyle = '#090d16';
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
        const r = p.radius * (0.85 + 0.16 * Math.sin(a * 3 + p.seed));
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (a === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Brillo interior de aceite
      ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
      ctx.beginPath();
      ctx.ellipse(-6, -5, p.radius * 0.45, p.radius * 0.25, 0.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  drawCrates(ctx, map) {
    const abilitiesCfg = window.Bumper.Config.ABILITIES;

    for (let i = 0; i < map.crates.length; i++) {
      const c = map.crates[i];
      const ab = abilitiesCfg[c.abilityType];
      const bob = Math.sin(c.bobPhase) * 4;

      ctx.save();
      if (c.falling) {
        const s = Math.max(0.1, 1 - c.fallProgress);
        ctx.globalAlpha = s;
        ctx.translate(c.x, c.y + c.fallProgress * 90);
        ctx.scale(s, s);
      } else {
        ctx.translate(c.x, c.y + bob);
      }

      // Halo luminoso
      ctx.shadowColor = ab.color;
      ctx.shadowBlur = 16;

      // Caja metálica octogonal / cuadrada
      const size = 34;
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = ab.color;
      ctx.lineWidth = 3;
      this.roundRect(ctx, -size * 0.5, -size * 0.5, size, size, 7);
      ctx.fill();
      ctx.stroke();

      // Icono de la habilidad dentro de la caja
      ctx.shadowBlur = 0;
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ab.icon, 0, 1);

      ctx.restore();
    }
  }

  drawShockwaves(ctx, map) {
    for (let i = 0; i < map.shockwaves.length; i++) {
      const sw = map.shockwaves[i];
      const currentRadius = sw.maxRadius * sw.progress;
      const alpha = Math.max(0, 1 - sw.progress);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 8 * (1 - sw.progress * 0.6);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, currentRadius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(250, 204, 21, 0.15)';
      ctx.fill();
      ctx.restore();
    }
  }

  drawVehicle(ctx, v) {
    ctx.save();

    if (v.eliminated) {
      const scale = Math.max(0.05, 1 - v.fallingAnim * 0.88);
      ctx.globalAlpha = Math.max(0, 1 - v.fallingAnim);
      ctx.translate(v.x, v.y + v.fallingAnim * 135);
      ctx.rotate(v.angle);
      ctx.scale(scale, scale);
    } else {
      ctx.translate(v.x, v.y);

      // Si resbala por aceite, añadir oscilación visual al chasis
      const visualAngle = v.oilSlipTimer > 0
        ? v.angle + Math.sin(v.oilSlideAngle * 2.5) * 0.38
        : v.angle;

      ctx.rotate(visualAngle);
    }

    // Efecto de Ancla Pesada debajo del vehículo
    if (v.anchorTimer > 0 && !v.eliminated) {
      ctx.save();
      ctx.strokeStyle = '#a855f7';
      ctx.fillStyle = 'rgba(168, 85, 247, 0.22)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, v.length * 0.72, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Efecto de llama trasera de Turbopropulsor
    if (v.turboTimer > 0 && !v.eliminated) {
      ctx.save();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(-v.length * 0.5, -10);
      ctx.lineTo(-v.length * 0.5 - 28 - Math.random() * 14, 0);
      ctx.lineTo(-v.length * 0.5, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Dibujar el modelo específico del vehículo (Camión Blindado, Muscle Car o Buggy)
    BumperRenderer.drawCarModel(
      ctx,
      v.modelId,
      v.length,
      v.width,
      v.palette,
      v.hitFlashTimer > 0
    );

    ctx.restore();

    // Etiquetas flotantes sobre el vehículo (Nombre, % de Chatarra, Habilidad equipada, Avisos)
    if (!v.eliminated) {
      this.drawVehicleHUD(ctx, v);
    }
  }

  /**
   * Método estático reutilizable tanto en la Arena como en el Carrusel del Menú Principal
   */
  static drawCarModel(ctx, modelId, length, width, palette, isHitFlash = false) {
    const halfL = length * 0.5;
    const halfW = width * 0.5;

    const primary = isHitFlash ? '#ffffff' : palette.primary;
    const secondary = isHitFlash ? '#f8fafc' : palette.secondary;
    const accent = palette.accent || '#ffffff';

    // Sombra bajo el chasis
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(-halfL + 2, -halfW + 4, length, width);

    if (modelId === 'heavy') {
      // PESADO: CAMIÓN BLINDADO (6 ruedas, pala frontal de embestida, blindaje pesado)
      ctx.fillStyle = '#0f172a';
      const wheelW = 12, wheelH = 6;
      [-halfL + 10, 0, halfL - 16].forEach(wx => {
        ctx.fillRect(wx, -halfW - 3, wheelW, wheelH);
        ctx.fillRect(wx, halfW - 3, wheelW, wheelH);
      });

      // Chasis blindado principal
      ctx.fillStyle = secondary;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.fillRect(-halfL, -halfW, length - 6, width);
      ctx.strokeRect(-halfL, -halfW, length - 6, width);

      // Placas superiores blindadas
      ctx.fillStyle = primary;
      ctx.fillRect(-halfL + 5, -halfW + 4, length - 16, width - 8);

      // Cabina reforzada con visor estrecho
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(4, -halfW + 7, 14, width - 14);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(12, -halfW + 9, 4, width - 18);

      // Pala frontal / Ariete de acero (Bullbar)
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(halfL - 6, -halfW - 2);
      ctx.lineTo(halfL + 5, -halfW + 5);
      ctx.lineTo(halfL + 5, halfW - 5);
      ctx.lineTo(halfL - 6, halfW + 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Detalles de torreta superior
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.arc(-8, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (modelId === 'light') {
      // LIGERO: BUGGY (Ruedas todoterreno expuestas, jaula antivuelco tubular, morro afilado)
      ctx.fillStyle = '#0f172a';
      // 4 Ruedas grandes expuestas
      ctx.fillRect(-halfL + 2, -halfW - 5, 14, 7);
      ctx.fillRect(-halfL + 2, halfW - 2, 14, 7);
      ctx.fillRect(halfL - 16, -halfW - 4, 12, 6);
      ctx.fillRect(halfL - 16, halfW - 2, 12, 6);

      // Carrocería aerodinámica tipo diamante/buggy
      ctx.fillStyle = primary;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(halfL, 0);
      ctx.lineTo(halfL - 12, -halfW + 4);
      ctx.lineTo(-halfL + 4, -halfW + 2);
      ctx.lineTo(-halfL, -halfW + 8);
      ctx.lineTo(-halfL, halfW - 8);
      ctx.lineTo(-halfL + 4, halfW - 2);
      ctx.lineTo(halfL - 12, halfW - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Jaula antivuelco (Roll cage)
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-10, -halfW + 6);
      ctx.lineTo(10, -halfW + 8);
      ctx.lineTo(10, halfW - 8);
      ctx.lineTo(-10, halfW - 6);
      ctx.closePath();
      ctx.stroke();

      // Barras cruzadas de la jaula
      ctx.beginPath();
      ctx.moveTo(-10, -halfW + 6);
      ctx.lineTo(10, halfW - 8);
      ctx.moveTo(10, -halfW + 8);
      ctx.lineTo(-10, halfW - 6);
      ctx.stroke();
    } else {
      // EQUILIBRADO: MUSCLE CAR (Franjas de competición, toma de aire V8, alerón trasero)
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-halfL + 6, -halfW - 2, 13, 4);
      ctx.fillRect(-halfL + 6, halfW - 2, 13, 4);
      ctx.fillRect(halfL - 18, -halfW - 2, 12, 4);
      ctx.fillRect(halfL - 18, halfW - 2, 12, 4);

      // Carrocería Muscle Car
      ctx.fillStyle = primary;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(-halfL, -halfW, length, width, 6);
      ctx.fill();
      ctx.stroke();

      // Doble franja deportiva longitudinal
      ctx.fillStyle = accent;
      ctx.fillRect(-halfL + 2, -5, length - 4, 3.5);
      ctx.fillRect(-halfL + 2, 1.5, length - 4, 3.5);

      // Parabrisas y techo
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-12, -halfW + 5, 24, width - 10);

      // Toma de aire del motor (Blower V8) en el capó
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(14, -5, 8, 10);

      // Alerón trasero
      ctx.fillStyle = secondary;
      ctx.fillRect(-halfL + 2, -halfW + 2, 5, width - 4);
    }

    // Faros delanteros
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(halfL - 3, -halfW + 5, 3, 5);
    ctx.fillRect(halfL - 3, halfW - 10, 3, 5);
  }

  drawVehicleHUD(ctx, v) {
    ctx.save();
    ctx.translate(v.x, v.y - v.width * 0.85 - 14);

    // Indicador de peligro si parte del chasis asoma al abismo
    if (v.supportRatio < 0.78) {
      ctx.fillStyle = '#ef4444';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('¡BORDE!', 0, -22);
    } else if (v.oilSlipTimer > 0) {
      ctx.fillStyle = '#10b981';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('¡RESBALANDO!', 0, -22);
    } else if (v.anchorTimer > 0) {
      ctx.fillStyle = '#a855f7';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('⚓ ANCLADO', 0, -22);
    }

    // Etiqueta con Nombre y % de Chatarra
    const scrapInt = Math.round(v.scrap);
    const labelText = `${v.name} · ${scrapInt}%`;
    ctx.font = 'bold 11px "Segoe UI", system-ui, sans-serif';
    const textWidth = ctx.measureText(labelText).width;
    const boxW = textWidth + (v.ability ? 30 : 14);
    const boxH = 20;

    ctx.fillStyle = v.isPlayer ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.78)';
    ctx.strokeStyle = v.isPlayer ? '#38bdf8' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = v.isPlayer ? 2 : 1;
    this.roundRect(ctx, -boxW * 0.5, -boxH * 0.5, boxW, boxH, 5);
    ctx.fill();
    ctx.stroke();

    // Color del texto según el % de Chatarra
    let scrapColor = '#f8fafc';
    if (scrapInt >= 140) scrapColor = '#ef4444';
    else if (scrapInt >= 75) scrapColor = '#f59e0b';
    else if (v.isPlayer) scrapColor = '#38bdf8';

    ctx.fillStyle = scrapColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, v.ability ? -7 : 0, 0);

    // Icono de habilidad equipada al lado del nombre
    if (v.ability) {
      const ab = window.Bumper.Config.ABILITIES[v.ability];
      if (ab) {
        ctx.font = '12px sans-serif';
        ctx.fillText(ab.icon, boxW * 0.5 - 11, 1);
      }
    }

    ctx.restore();
  }

  drawParticles(ctx, particleSystem) {
    if (!particleSystem) return;

    for (let i = 0; i < particleSystem.particles.length; i++) {
      const p = particleSystem.particles[i];
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (let i = 0; i < particleSystem.floatingTexts.length; i++) {
      const ft = particleSystem.floatingTexts[i];
      ctx.save();
      ctx.globalAlpha = ft.alpha;
      ctx.font = '900 15px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 4;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
}

window.Bumper.ParticleSystem = BumperParticleSystem;
window.Bumper.Renderer = BumperRenderer;
