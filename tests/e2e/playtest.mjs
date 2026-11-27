import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5173/';
const SCREENSHOT_DIR = path.resolve('qa-screenshots');

const EXPECTED_MODELS = [
  'car_light.glb',
  'car_medium.glb',
  'car_heavy.glb',
  'powerup_grenade.glb',
  'powerup_turbo.glb',
  'powerup_anchor.glb',
  'proj_grenade.glb',
];

const FALLBACK_CHROMIUM_PATHS = [
  'C:\\Users\\Pc\\AppData\\Local\\ms-playwright\\chromium-1148\\chrome-win\\chrome.exe',
  'C:\\Users\\Pc\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1148\\chrome-win\\headless_shell.exe',
];

async function launchBrowser() {
  const args = [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
  ];

  try {
    return await chromium.launch({ headless: true, args });
  } catch (err) {
    for (const candidate of FALLBACK_CHROMIUM_PATHS) {
      if (fs.existsSync(candidate)) {
        return await chromium.launch({
          headless: true,
          executablePath: candidate,
          args,
        });
      }
    }
    throw err;
  }
}

async function waitForCondition(page, predicateFn, timeoutMs = 5000, pollMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const result = await page.evaluate(predicateFn);
    if (result) return result;
    await page.waitForTimeout(pollMs);
  }
  return null;
}

async function run() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const consoleErrors = [];
  const pageErrors = [];
  const httpErrors = [];
  const modelStatuses = new Map();

  const browser = await launchBrowser();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  page.on('response', (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400) {
      httpErrors.push({ url, status });
    }
    for (const model of EXPECTED_MODELS) {
      if (url.includes(`/models/${model}`)) {
        modelStatuses.set(model, status);
      }
    }
  });

  try {
    console.log('[QA] Navigating to', BASE_URL);
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });

    // Wait for debug bridge and GLB preloading
    await page.waitForFunction(() => Boolean(window.__DEBUG_GAME__), null, {
      timeout: 10000,
    });
    await page.waitForTimeout(1000);

    // Verify all 7 .glb models returned HTTP 200
    for (const model of EXPECTED_MODELS) {
      const status = modelStatuses.get(model);
      assert.equal(
        status,
        200,
        `Expected HTTP 200 for /models/${model}, got ${status}`
      );
    }
    console.log('[QA] All 7 GLB models loaded with HTTP 200');

    // 1. Menu & Archetypes
    for (const arch of ['light', 'medium', 'heavy']) {
      await page.click(`.archetype-card[data-archetype="${arch}"]`);
      const selected = await page.evaluate(
        () => window.__DEBUG_GAME__.getState().selectedArchetype
      );
      assert.equal(
        selected,
        arch,
        `Expected selectedArchetype "${arch}", got "${selected}"`
      );
    }
    // Select medium for primary gameplay run
    await page.click('.archetype-card[data-archetype="medium"]');
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '01-menu.png'),
    });
    console.log('[QA] Menu & archetypes verified -> 01-menu.png');

    // 2. Start Game & WASD Driving
    await page.click('#btn-play');
    await page.waitForFunction(
      () => window.__DEBUG_GAME__.getState().phase === 'PLAYING',
      null,
      { timeout: 5000 }
    );

    const startState = await page.evaluate(() => ({
      state: window.__DEBUG_GAME__.getState(),
      arena: window.__DEBUG_GAME__.getArena(),
      player: window.__DEBUG_GAME__.getPlayer(),
    }));

    assert.equal(startState.state.phase, 'PLAYING');
    assert.equal(startState.state.aliveCount, 6);
    assert.equal(startState.arena.currentHalfExtent, 21);

    const initialZ = startState.player.z;
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(900);
    await page.keyboard.up('KeyW');

    const afterForward = await page.evaluate(() =>
      window.__DEBUG_GAME__.getPlayer()
    );
    assert.ok(
      afterForward.z < initialZ,
      `Expected player.z to decrease (move -Z). Initial=${initialZ}, After=${afterForward.z}`
    );
    assert.ok(
      afterForward.speed > 5,
      `Expected player.speed > 5 after 900ms W press, got ${afterForward.speed}`
    );

    // Steering check A/D
    await page.keyboard.down('KeyA');
    await page.waitForTimeout(300);
    await page.keyboard.up('KeyA');
    const yawAfterA = await page.evaluate(
      () => window.__DEBUG_GAME__.getPlayer().yaw
    );
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(450);
    await page.keyboard.up('KeyD');
    const yawAfterD = await page.evaluate(
      () => window.__DEBUG_GAME__.getPlayer().yaw
    );
    assert.notEqual(
      yawAfterA.toFixed(3),
      yawAfterD.toFixed(3),
      'Expected steering A/D to change player yaw'
    );

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '02-gameplay.png'),
    });
    console.log('[QA] Driving & steering verified -> 02-gameplay.png');

    // 3. Elastic Collision between cars
    const initialCollisions = await page.evaluate(() =>
      window.__DEBUG_GAME__.getCollisionCount()
    );
    if (initialCollisions === 0) {
      // Place player behind an active bot moving/standing inside arena and drive into it
      for (let attempt = 0; attempt < 3; attempt++) {
        const setup = await page.evaluate(() => {
          const bots = window.__DEBUG_GAME__.getBots();
          const bot = bots.find((b) => b.status === 'ACTIVE') ?? null;
          const player = window.__DEBUG_GAME__.getPlayer();
          return bot && player ? { bot, yaw: player.yaw } : null;
        });
        assert.ok(setup, 'Expected at least one active bot for collision test');

        // Teleport player 2.5m behind its facing direction toward the active bot
        await page.evaluate(
          ({ bx, bz, yaw }) => {
            const px = bx + Math.sin(yaw) * 2.5;
            const pz = bz + Math.cos(yaw) * 2.5;
            window.__DEBUG_GAME__.teleportPlayer(px, 0, pz);
          },
          { bx: setup.bot.x, bz: setup.bot.z, yaw: setup.yaw }
        );
        await page.keyboard.down('KeyW');
        await page.waitForTimeout(550);
        await page.keyboard.up('KeyW');

        const cNow = await page.evaluate(() =>
          window.__DEBUG_GAME__.getCollisionCount()
        );
        if (cNow > 0) break;
      }
    }
    const collisionCount = await page.evaluate(() =>
      window.__DEBUG_GAME__.getCollisionCount()
    );
    assert.ok(
      collisionCount > 0,
      `Expected collisionCount > 0 after car bump test, got ${collisionCount}`
    );
    console.log(`[QA] Elastic collision verified (count=${collisionCount})`);

    // 4. Power-Ups (TURBO, ANCHOR, GRENADE) with Space
    // 4a. TURBO
    await page.evaluate(() => {
      window.__DEBUG_GAME__.teleportPlayer(0, 0, 0);
      window.__DEBUG_GAME__.triggerEvent('give_powerup', 'TURBO');
    });
    await page.keyboard.press('Space');
    const turboState = await waitForCondition(page, () => {
      const p = window.__DEBUG_GAME__.getPlayer();
      return p && p.activePowerUp === 'TURBO' ? p : null;
    });
    assert.ok(turboState, 'Expected activePowerUp to become TURBO');
    assert.ok(
      turboState.activePowerUpTimer > 4,
      `Expected TURBO timer > 4, got ${turboState.activePowerUpTimer}`
    );
    const buffBarVisible = await page.isVisible('#hud-active-buff');
    assert.equal(buffBarVisible, true, 'Expected #hud-active-buff to be visible');

    // 4b. ANCHOR
    await page.evaluate(() => {
      window.__DEBUG_GAME__.triggerEvent('give_powerup', 'ANCHOR');
    });
    await page.keyboard.press('Space');
    const anchorState = await waitForCondition(page, () => {
      const p = window.__DEBUG_GAME__.getPlayer();
      return p && p.activePowerUp === 'ANCHOR' ? p : null;
    });
    assert.ok(anchorState, 'Expected activePowerUp to become ANCHOR');
    assert.ok(
      anchorState.activePowerUpTimer > 4,
      `Expected ANCHOR timer > 4, got ${anchorState.activePowerUpTimer}`
    );

    // 4c. GRENADE
    await page.evaluate(() => {
      window.__DEBUG_GAME__.triggerEvent('give_powerup', 'GRENADE');
    });
    await page.keyboard.press('Space');
    const projectileCheck = await waitForCondition(page, () => {
      const pu = window.__DEBUG_GAME__.getPowerUps();
      return pu.projectiles.length > 0 ? pu : null;
    });
    assert.ok(
      projectileCheck && projectileCheck.projectiles.length > 0,
      'Expected projectile spawned after GRENADE Space press'
    );
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '03-powerup-combat.png'),
    });
    console.log('[QA] Power-ups (TURBO, ANCHOR, GRENADE) verified -> 03-powerup-combat.png');

    // 5. Arena 3s Warning & Shrink
    await page.evaluate(() => {
      window.__DEBUG_GAME__.triggerEvent('trigger_warning');
    });
    await page.waitForTimeout(200);
    const warnArena = await page.evaluate(() =>
      window.__DEBUG_GAME__.getArena()
    );
    assert.equal(warnArena.isWarning, true, 'Expected arena.isWarning === true');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '04-arena-warning.png'),
    });

    await page.evaluate(() => {
      window.__DEBUG_GAME__.triggerEvent('shrink_arena');
    });
    await page.waitForTimeout(250);
    const shrunkArena = await page.evaluate(() =>
      window.__DEBUG_GAME__.getArena()
    );
    assert.equal(shrunkArena.shrinkStage, 1, 'Expected shrinkStage === 1');
    assert.equal(
      shrunkArena.currentHalfExtent,
      17.5,
      'Expected currentHalfExtent === 17.5'
    );
    assert.ok(
      shrunkArena.fallingTilesCount > 0,
      `Expected fallingTilesCount > 0, got ${shrunkArena.fallingTilesCount}`
    );
    console.log('[QA] Arena warning & shrink verified -> 04-arena-warning.png');

    // 6. GAME_OVER via falling outside arena & Restart with archetype change
    await page.evaluate(() => {
      window.__DEBUG_GAME__.teleportPlayer(25, 0, 0);
    });
    const gameOverPhase = await waitForCondition(
      page,
      () =>
        window.__DEBUG_GAME__.getState().phase === 'GAME_OVER'
          ? 'GAME_OVER'
          : null,
      4000,
      80
    );
    assert.equal(gameOverPhase, 'GAME_OVER', 'Expected phase === GAME_OVER after fall');
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '05-gameover.png'),
    });
    console.log('[QA] GAME_OVER verified -> 05-gameover.png');

    // Switch archetype in end screen & restart
    await page.click('.end-arch-pill[data-end-archetype="heavy"]');
    await page.click('#btn-restart');
    await page.waitForFunction(
      () => window.__DEBUG_GAME__.getState().phase === 'PLAYING',
      null,
      { timeout: 5000 }
    );
    const restarted = await page.evaluate(() => ({
      state: window.__DEBUG_GAME__.getState(),
      arena: window.__DEBUG_GAME__.getArena(),
      player: window.__DEBUG_GAME__.getPlayer(),
    }));
    assert.equal(restarted.state.phase, 'PLAYING');
    assert.equal(restarted.state.selectedArchetype, 'heavy');
    assert.equal(restarted.state.aliveCount, 6);
    assert.equal(restarted.arena.currentHalfExtent, 21);
    assert.equal(restarted.player.archetype, 'heavy');
    console.log('[QA] Restart with archetype "heavy" verified');

    // 7. VICTORY via eliminate_bots
    await page.evaluate(() => {
      window.__DEBUG_GAME__.triggerEvent('eliminate_bots');
    });
    const victoryPhase = await waitForCondition(
      page,
      () =>
        window.__DEBUG_GAME__.getState().phase === 'VICTORY'
          ? 'VICTORY'
          : null,
      3000,
      50
    );
    assert.equal(victoryPhase, 'VICTORY', 'Expected phase === VICTORY');
    const victoryState = await page.evaluate(() =>
      window.__DEBUG_GAME__.getState()
    );
    assert.equal(victoryState.aliveCount, 1, 'Expected aliveCount === 1 on VICTORY');
    await page.waitForTimeout(250);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, '06-victory.png'),
    });
    console.log('[QA] VICTORY verified -> 06-victory.png');

    // 8. FPS & Zero Errors Audit
    const fps = await page.evaluate(() => window.__DEBUG_GAME__.getFps());
    console.log('[QA] Reported FPS:', fps);
    assert.equal(
      consoleErrors.length,
      0,
      `Console errors detected: ${JSON.stringify(consoleErrors)}`
    );
    assert.equal(
      pageErrors.length,
      0,
      `Page errors detected: ${JSON.stringify(pageErrors)}`
    );
    assert.equal(
      httpErrors.length,
      0,
      `HTTP >= 400 errors detected: ${JSON.stringify(httpErrors)}`
    );

    console.log(
      JSON.stringify(
        {
          status: 'PASS',
          fps,
          collisionCount,
          modelsLoaded: Object.fromEntries(modelStatuses),
          consoleErrors: consoleErrors.length,
          pageErrors: pageErrors.length,
          httpErrors: httpErrors.length,
        },
        null,
        2
      )
    );
  } finally {
    await context.close();
    await browser.close();
  }
}

run().catch((err) => {
  console.error('[QA] Playtest FAILED:', err);
  process.exit(1);
});
