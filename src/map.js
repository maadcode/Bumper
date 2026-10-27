/**
 * BUMPER - Mapa Dinámico (Cuadrícula 10x10 con reducción progresiva hasta 2x2)
 * Gestiona bloques, colapso al vacío, cajas de habilidades, manchas de aceite y huellas de derrape.
 */
window.Bumper = window.Bumper || {};

class BumperMap {
  constructor() {
    const cfg = window.Bumper.Config;
    this.gridSize = cfg.GRID_SIZE; // 10
    this.tileSize = cfg.TILE_SIZE; // 92
    this.totalSize = this.gridSize * this.tileSize; // 920x920
    this.halfSize = this.totalSize / 2;

    this.reset();
  }

  reset() {
    const cfg = window.Bumper.Config;
    this.tiles = [];
    this.currentRing = 0; // 0 -> 10x10, 1 -> 8x8, 2 -> 6x6, 3 -> 4x4, 4 -> 2x2 (máximo 4 anillos colapsados)
    this.maxRingsToCollapse = (this.gridSize - cfg.MIN_GRID_SIZE) / 2; // (10 - 2) / 2 = 4

    this.shrinkTimer = cfg.SHRINK_INTERVAL; // Cuenta atrás de 20s para el próximo aviso
    this.warningActive = false;
    this.warningTimer = 0;
    this.lastWarningBeepSecond = -1;

    this.crates = [];
    this.crateSpawnTimer = 2.0; // Primera caja aparece rápido

    this.oilPuddles = [];
    this.skidMarks = [];
    this.shockwaves = [];

    // Inicializar cuadrícula 10x10 centrada en (0, 0)
    for (let row = 0; row < this.gridSize; row++) {
      const rowArr = [];
      for (let col = 0; col < this.gridSize; col++) {
        const ringIndex = Math.min(row, col, this.gridSize - 1 - row, this.gridSize - 1 - col);
        const x = -this.halfSize + col * this.tileSize;
        const y = -this.halfSize + row * this.tileSize;
        rowArr.push({
          row,
          col,
          ringIndex,
          x,
          y,
          centerX: x + this.tileSize / 2,
          centerY: y + this.tileSize / 2,
          state: 'intact', // 'intact' | 'warning' | 'falling' | 'void'
          fallProgress: 0, // 0 a 1 mientras cae al vacío
          warningFlash: 0,
          shakeX: 0,
          shakeY: 0,
          rotOffset: (Math.random() - 0.5) * 0.6
        });
      }
      this.tiles.push(rowArr);
    }
  }

  // Límites actuales de la plataforma sólida (excluyendo bloques caídos)
  getActiveBounds(excludeWarning = false) {
    const activeRing = excludeWarning && this.warningActive
      ? Math.min(this.maxRingsToCollapse, this.currentRing + 1)
      : this.currentRing;

    const minCoord = -this.halfSize + activeRing * this.tileSize;
    const maxCoord = this.halfSize - activeRing * this.tileSize;
    return {
      minX: minCoord,
      maxX: maxCoord,
      minY: minCoord,
      maxY: maxCoord,
      width: maxCoord - minCoord,
      height: maxCoord - minCoord,
      halfSpan: (maxCoord - minCoord) / 2
    };
  }

  // Obtiene el bloque en coordenadas de mundo (x, y)
  getTileAt(worldX, worldY) {
    const col = Math.floor((worldX + this.halfSize) / this.tileSize);
    const row = Math.floor((worldY + this.halfSize) / this.tileSize);
    if (row < 0 || row >= this.gridSize || col < 0 || col >= this.gridSize) {
      return null;
    }
    return this.tiles[row][col];
  }

  isPointOnSolidGround(worldX, worldY) {
    const tile = this.getTileAt(worldX, worldY);
    if (!tile) return false;
    return tile.state === 'intact' || tile.state === 'warning';
  }

  /**
   * Comprueba si el 100% del chasis del vehículo ha cruzado el borde hacia el abismo.
   * Devuelve:
   * - isEliminated: true solo cuando el 100% del chasis está fuera de los bloques activos.
   * - supportRatio: proporción del chasis (0.0 a 1.0) que aún está sobre la plataforma.
   */
  checkChassisSupport(vehicle) {
    const corners = vehicle.getCorners();
    const bounds = this.getActiveBounds(false);

    // Muestreamos puntos del chasis (4 esquinas + 4 puntos medios de borde + centro)
    const samplePoints = [
      ...corners,
      { x: (corners[0].x + corners[1].x) * 0.5, y: (corners[0].y + corners[1].y) * 0.5 },
      { x: (corners[1].x + corners[2].x) * 0.5, y: (corners[1].y + corners[2].y) * 0.5 },
      { x: (corners[2].x + corners[3].x) * 0.5, y: (corners[2].y + corners[3].y) * 0.5 },
      { x: (corners[3].x + corners[0].x) * 0.5, y: (corners[3].y + corners[0].y) * 0.5 },
      { x: vehicle.x, y: vehicle.y }
    ];

    let supportedPoints = 0;
    for (let i = 0; i < samplePoints.length; i++) {
      const p = samplePoints[i];
      if (this.isPointOnSolidGround(p.x, p.y)) {
        supportedPoints++;
      }
    }

    const supportRatio = supportedPoints / samplePoints.length;

    // Además comprobación analítica SAT entre el OBB del chasis y el cuadrado activo de la plataforma
    // Si cualquier parte del OBB se solapa con la plataforma activa, aún NO ha cruzado el 100% del chasis.
    const overlapsPlatform = this.obbOverlapsAABB(corners, bounds);

    return {
      isEliminated: !overlapsPlatform && supportedPoints === 0,
      supportRatio: overlapsPlatform ? Math.max(0.05, supportRatio) : 0
    };
  }

  // Test de solapamiento exacto (Separating Axis Theorem) entre OBB (4 esquinas) y AABB (plataforma activa)
  obbOverlapsAABB(corners, aabb) {
    // 1. Ejes X e Y del AABB
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < 4; i++) {
      if (corners[i].x < minX) minX = corners[i].x;
      if (corners[i].x > maxX) maxX = corners[i].x;
      if (corners[i].y < minY) minY = corners[i].y;
      if (corners[i].y > maxY) maxY = corners[i].y;
    }
    if (maxX <= aabb.minX || minX >= aabb.maxX || maxY <= aabb.minY || minY >= aabb.maxY) {
      return false;
    }

    // 2. Ejes locales del OBB
    const aabbCorners = [
      { x: aabb.minX, y: aabb.minY },
      { x: aabb.maxX, y: aabb.minY },
      { x: aabb.maxX, y: aabb.maxY },
      { x: aabb.minX, y: aabb.maxY }
    ];

    const axes = [
      { x: corners[1].x - corners[0].x, y: corners[1].y - corners[0].y },
      { x: corners[3].x - corners[0].x, y: corners[3].y - corners[0].y }
    ];

    for (let a = 0; a < axes.length; a++) {
      const axis = axes[a];
      let obbMin = Infinity, obbMax = -Infinity;
      let boxMin = Infinity, boxMax = -Infinity;

      for (let i = 0; i < 4; i++) {
        const projObb = corners[i].x * axis.x + corners[i].y * axis.y;
        if (projObb < obbMin) obbMin = projObb;
        if (projObb > obbMax) obbMax = projObb;

        const projBox = aabbCorners[i].x * axis.x + aabbCorners[i].y * axis.y;
        if (projBox < boxMin) boxMin = projBox;
        if (projBox > boxMax) boxMax = projBox;
      }

      if (obbMax <= boxMin || boxMax <= obbMin) {
        return false;
      }
    }

    return true;
  }

  update(dt, onRingWarning, onRingCollapse) {
    const cfg = window.Bumper.Config;

    // 1. Actualizar temporizador de reducción progresiva (cada 20s hasta llegar a 2x2)
    if (this.currentRing < this.maxRingsToCollapse) {
      if (!this.warningActive) {
        this.shrinkTimer -= dt;
        if (this.shrinkTimer <= 0) {
          // Iniciar parpadeo rojo del anillo exterior durante 3 segundos
          this.warningActive = true;
          this.warningTimer = cfg.SHRINK_WARNING_TIME;
          this.lastWarningBeepSecond = Math.ceil(this.warningTimer);
          this.setRingState(this.currentRing, 'warning');
          window.Bumper.Audio.playRingWarning();
          if (onRingWarning) onRingWarning(this.currentRing);
        }
      } else {
        this.warningTimer -= dt;
        const currentCeil = Math.ceil(this.warningTimer);
        if (currentCeil !== this.lastWarningBeepSecond && currentCeil > 0) {
          this.lastWarningBeepSecond = currentCeil;
          window.Bumper.Audio.playRingWarning();
        }

        if (this.warningTimer <= 0) {
          // El anillo exterior se desploma al vacío
          this.collapseRing(this.currentRing);
          this.currentRing++;
          this.warningActive = false;
          this.shrinkTimer = cfg.SHRINK_INTERVAL;
          window.Bumper.Audio.playRingCollapse();
          if (onRingCollapse) onRingCollapse(this.currentRing);
        }
      }
    }

    // 2. Actualizar animación de bloques en alerta o cayendo al vacío
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const tile = this.tiles[r][c];
        if (tile.state === 'warning') {
          tile.warningFlash += dt * 11;
          tile.shakeX = (Math.random() - 0.5) * 3.5;
          tile.shakeY = (Math.random() - 0.5) * 3.5;
        } else if (tile.state === 'falling') {
          tile.fallProgress += dt * 1.45;
          if (tile.fallProgress >= 1) {
            tile.fallProgress = 1;
            tile.state = 'void';
          }
        }
      }
    }

    // 3. Actualizar Cajas de Habilidades
    this.crateSpawnTimer -= dt;
    if (this.crateSpawnTimer <= 0 && this.crates.length < cfg.MAX_CRATES_ON_MAP) {
      this.spawnRandomCrate();
      this.crateSpawnTimer = cfg.CRATE_SPAWN_INTERVAL;
    }

    for (let i = this.crates.length - 1; i >= 0; i--) {
      const crate = this.crates[i];
      crate.age += dt;
      crate.bobPhase += dt * 4.2;

      // Si el bloque debajo de la caja cayó al vacío, la caja también cae
      if (!this.isPointOnSolidGround(crate.x, crate.y)) {
        crate.falling = true;
      }
      if (crate.falling) {
        crate.fallProgress += dt * 2.2;
        if (crate.fallProgress >= 1) {
          this.crates.splice(i, 1);
        }
      }
    }

    // 4. Actualizar Manchas de Aceite
    for (let i = this.oilPuddles.length - 1; i >= 0; i--) {
      const puddle = this.oilPuddles[i];
      puddle.lifetime -= dt;
      if (puddle.lifetime <= 0 || !this.isPointOnSolidGround(puddle.x, puddle.y)) {
        this.oilPuddles.splice(i, 1);
      }
    }

    // 5. Actualizar Huellas de Derrape
    for (let i = this.skidMarks.length - 1; i >= 0; i--) {
      const mark = this.skidMarks[i];
      mark.alpha -= dt * 0.22;
      if (mark.alpha <= 0 || !this.isPointOnSolidGround(mark.x, mark.y)) {
        this.skidMarks.splice(i, 1);
      }
    }

    // 6. Actualizar Ondas de Choque visuales
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.progress += dt / sw.duration;
      if (sw.progress >= 1) {
        this.shockwaves.splice(i, 1);
      }
    }
  }

  setRingState(ringIndex, newState) {
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const tile = this.tiles[r][c];
        if (tile.ringIndex === ringIndex && tile.state === 'intact') {
          tile.state = newState;
          tile.warningFlash = 0;
        }
      }
    }
  }

  syncTilesToRingState(currentRing, warningActive) {
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const tile = this.tiles[r][c];
        if (tile.ringIndex < currentRing) {
          if (tile.state !== 'falling' && tile.state !== 'void') {
            tile.state = 'void';
            tile.fallProgress = 1;
          }
        } else if (tile.ringIndex === currentRing && warningActive) {
          if (tile.state === 'intact') {
            tile.state = 'warning';
          }
        } else {
          tile.state = 'intact';
          tile.fallProgress = 0;
        }
      }
    }
  }

  collapseRing(ringIndex) {
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const tile = this.tiles[r][c];
        if (tile.ringIndex === ringIndex) {
          tile.state = 'falling';
          tile.fallProgress = 0;
          tile.shakeX = 0;
          tile.shakeY = 0;
        }
      }
    }
  }

  spawnRandomCrate() {
    // Elegir bloques seguros (intactos, evitando los que están por caer)
    const safeTiles = [];
    for (let r = 0; r < this.gridSize; r++) {
      for (let c = 0; c < this.gridSize; c++) {
        const tile = this.tiles[r][c];
        if (tile.state === 'intact') {
          safeTiles.push(tile);
        }
      }
    }
    if (safeTiles.length === 0) return;

    const abilityTypes = ['turbo', 'shockwave', 'anchor', 'oil'];
    const chosenType = abilityTypes[Math.floor(Math.random() * abilityTypes.length)];

    // Intentar hasta 8 veces no solaparse con otra caja
    for (let attempt = 0; attempt < 8; attempt++) {
      const tile = safeTiles[Math.floor(Math.random() * safeTiles.length)];
      const x = tile.centerX + (Math.random() - 0.5) * 28;
      const y = tile.centerY + (Math.random() - 0.5) * 28;

      const tooClose = this.crates.some(c => Math.hypot(c.x - x, c.y - y) < 75);
      if (!tooClose) {
        this.crates.push({
          id: 'crate_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          x,
          y,
          abilityType: chosenType,
          age: 0,
          bobPhase: Math.random() * Math.PI * 2,
          falling: false,
          fallProgress: 0
        });
        break;
      }
    }
  }

  addOilPuddle(x, y, ownerId) {
    const cfg = window.Bumper.Config.ABILITIES.oil;
    this.oilPuddles.push({
      id: 'oil_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      x,
      y,
      radius: cfg.puddleRadius,
      ownerId,
      lifetime: cfg.puddleLifetime,
      maxLifetime: cfg.puddleLifetime,
      seed: Math.random() * 100
    });
  }

  addSkidMark(x, y, angle, isOil = false) {
    if (this.skidMarks.length > 260) {
      this.skidMarks.shift();
    }
    this.skidMarks.push({
      x,
      y,
      angle,
      alpha: isOil ? 0.65 : 0.42,
      color: isOil ? '#10b981' : '#0f172a'
    });
  }

  addShockwaveVisual(x, y, maxRadius, color = '#facc15') {
    this.shockwaves.push({
      x,
      y,
      maxRadius,
      color,
      progress: 0,
      duration: 0.42
    });
  }
}

window.Bumper.Map = BumperMap;
