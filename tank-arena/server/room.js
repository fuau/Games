import {
  MATCH_SECONDS,
  LOBBY_COUNTDOWN_SECONDS,
  MATCH_OVER_SECONDS,
  TICK_DT,
  MAX_PLAYERS_PER_ROOM,
  TARGET_TANK_COUNT,
  TANK_RADIUS,
  TANK_BASE_SPEED,
  TANK_SPEED_BOOST_MULT,
  TANK_ACCEL,
  TANK_DECEL,
  TANK_MAX_HEALTH,
  TANK_RESPAWN_DELAY,
  TANK_SPAWN_SHIELD_SECONDS,
  TANK_MUZZLE_OFFSET,
  SHELL_DAMAGE,
  SHELL_BASE_SPEED,
  SHELL_RAPID_SPEED,
  SHELL_LIFETIME,
  FIRE_COOLDOWN,
  RAPID_FIRE_COOLDOWN,
  SCORE_COIN,
  SCORE_BOUNTY,
  SCORE_ELIMINATION,
  PICKUP_COLLECT_RADIUS,
  BOUNTY_LIFETIME,
  COIN_REFILL_INTERVAL,
  MAX_ACTIVE_COINS,
  POWERUP_REFILL_INTERVAL,
  MAX_ACTIVE_POWERUPS,
  POWERUP_TYPES,
  POWERUP_DURATION,
  TANK_COLORS,
  COSMETICS,
  BOT_NAMES,
} from '../shared/constants.js';
import { SPAWN_POINTS, COIN_PADS, POWERUP_PADS } from '../shared/arena.js';
import {
  clamp,
  lerpAngle,
  distSq2D,
  resolveCircleObstacles,
  raycastObstacles,
  segmentIntersectsCircle,
  hasLineOfSight,
} from '../shared/physics.js';

let nextEntityId = 1;
function genId(prefix) {
  return `${prefix}_${nextEntityId++}`;
}

function sanitizeName(name) {
  const cleaned = String(name || '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .slice(0, 14);
  return cleaned || `PILOT ${Math.floor(100 + Math.random() * 899)}`;
}

function sanitizeColor(hex) {
  const valid = TANK_COLORS.find((c) => c.hex.toLowerCase() === String(hex || '').toLowerCase());
  return valid ? valid.hex : TANK_COLORS[0].hex;
}

function sanitizeCosmetic(id) {
  const valid = COSMETICS.find((c) => c.id === id);
  return valid ? valid.id : 'classic';
}

export class GameRoom {
  constructor(id, onBroadcastEvent) {
    this.id = id;
    this.onBroadcastEvent = onBroadcastEvent || null;
    this.clients = new Map(); // clientId -> { ws, tankId }
    this.tanks = new Map(); // tankId -> tank
    this.shells = [];
    this.pickups = [];
    this.pendingEvents = [];

    this.phase = 'waiting'; // waiting | countdown | active | ended
    this.countdown = LOBBY_COUNTDOWN_SECONDS;
    this.timeLeft = MATCH_SECONDS;
    this.endedTimer = MATCH_OVER_SECONDS;
    this.coinRefillTimer = COIN_REFILL_INTERVAL;
    this.powerupRefillTimer = 4.0; // First powerup arrives early!
    this.emptySince = null;
    this.botCounter = 0;
    this.tickCount = 0;
  }

  get humanCount() {
    return this.clients.size;
  }

  canAcceptQuickPlay() {
    if (this.humanCount >= MAX_PLAYERS_PER_ROOM) return false;
    if (this.phase === 'ended') return false;
    if (this.phase === 'active' && this.timeLeft < 25) return false;
    return true;
  }

  addHuman(clientId, ws, profile = {}) {
    this.emptySince = null;

    // If room already has TARGET_TANK_COUNT or more and has bots, replace the lowest-scoring bot
    if (this.tanks.size >= TARGET_TANK_COUNT) {
      let lowestBot = null;
      for (const tank of this.tanks.values()) {
        if (tank.isBot && (!lowestBot || tank.score < lowestBot.score)) {
          lowestBot = tank;
        }
      }
      if (lowestBot) {
        this.tanks.delete(lowestBot.id);
      }
    }

    const spawn = this.chooseBestSpawn(null);
    const tank = this._createTank({
      id: clientId,
      name: sanitizeName(profile.name),
      isBot: false,
      color: sanitizeColor(profile.color),
      cosmetic: sanitizeCosmetic(profile.cosmetic),
      x: spawn.x,
      z: spawn.z,
    });

    this.tanks.set(tank.id, tank);
    this.clients.set(clientId, { ws, tankId: tank.id });

    this._ensureBotFill();

    if (this.phase === 'waiting') {
      this._startCountdown();
    }

    return tank;
  }

  removeHuman(clientId) {
    const entry = this.clients.get(clientId);
    if (!entry) return;
    this.clients.delete(clientId);
    this.tanks.delete(entry.tankId);

    if (this.clients.size === 0) {
      this.emptySince = Date.now();
    } else if (this.phase === 'active' || this.phase === 'countdown') {
      this._ensureBotFill();
    }
  }

  updateHumanInput(clientId, input) {
    const entry = this.clients.get(clientId);
    if (!entry) return;
    const tank = this.tanks.get(entry.tankId);
    if (!tank) return;

    const mx = Number(input.mx) || 0;
    const mz = Number(input.mz) || 0;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      tank.input.mx = mx / len;
      tank.input.mz = mz / len;
    } else {
      tank.input.mx = clamp(mx, -1, 1);
      tank.input.mz = clamp(mz, -1, 1);
    }

    const ax = Number(input.ax);
    const az = Number(input.az);
    if (Number.isFinite(ax) && Number.isFinite(az) && ax * ax + az * az > 0.0025) {
      const aLen = Math.hypot(ax, az);
      tank.input.ax = ax / aLen;
      tank.input.az = az / aLen;
      tank.input.hasAim = true;
    }

    tank.input.fire = Boolean(input.fire);
  }

  _createTank({ id, name, isBot, color, cosmetic, x, z }) {
    const faceCenterAngle = Math.atan2(-x, -z);
    return {
      id,
      name,
      isBot,
      color,
      cosmetic,
      x,
      z,
      vx: 0,
      vz: 0,
      bodyAngle: faceCenterAngle,
      turretAngle: faceCenterAngle,
      health: TANK_MAX_HEALTH,
      maxHealth: TANK_MAX_HEALTH,
      score: 0,
      kills: 0,
      coins: 0,
      alive: true,
      cooldown: 0,
      respawnTime: 0,
      spawnShield: TANK_SPAWN_SHIELD_SECONDS,
      hasShield: false,
      shieldTime: 0,
      speedTime: 0,
      rapidTime: 0,
      input: {
        mx: 0,
        mz: 0,
        ax: Math.sin(faceCenterAngle),
        az: Math.cos(faceCenterAngle),
        hasAim: false,
        fire: false,
      },
      ai: {
        rethink: 0,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        aimNoise: (Math.random() - 0.5) * 0.14,
        moveX: 0,
        moveZ: 0,
      },
    };
  }

  _ensureBotFill() {
    const usedNames = new Set(Array.from(this.tanks.values()).map((t) => t.name));
    while (this.tanks.size < TARGET_TANK_COUNT) {
      const spawn = this.chooseBestSpawn(null);
      const botIdx = this.botCounter++;
      let baseName = BOT_NAMES[botIdx % BOT_NAMES.length];
      let botName = baseName;
      let suffix = 2;
      while (usedNames.has(botName)) {
        botName = `${baseName}-${suffix++}`;
      }
      usedNames.add(botName);

      const color = TANK_COLORS[(botIdx + 1) % TANK_COLORS.length].hex;
      const cosmetic = COSMETICS[botIdx % COSMETICS.length].id;
      const bot = this._createTank({
        id: genId('bot'),
        name: botName,
        isBot: true,
        color,
        cosmetic,
        x: spawn.x,
        z: spawn.z,
      });
      this.tanks.set(bot.id, bot);
    }
  }

  _startCountdown() {
    this.phase = 'countdown';
    this.countdown = LOBBY_COUNTDOWN_SECONDS;
    this.timeLeft = MATCH_SECONDS;
    this.shells = [];
    this.pickups = [];
    this._resetTanksForNewMatch();
    this._spawnInitialPickups();
  }

  _startActiveMatch() {
    this.phase = 'active';
    this.timeLeft = MATCH_SECONDS;
    this.coinRefillTimer = COIN_REFILL_INTERVAL;
    this.powerupRefillTimer = 4.0;
    this._pushEvent({ type: 'match_start' });
  }

  _resetTanksForNewMatch() {
    const shuffledSpawns = [...SPAWN_POINTS].sort(() => Math.random() - 0.5);
    let idx = 0;
    for (const tank of this.tanks.values()) {
      const sp = shuffledSpawns[idx % shuffledSpawns.length];
      idx++;
      const angle = Math.atan2(-sp.x, -sp.z);
      tank.x = sp.x;
      tank.z = sp.z;
      tank.vx = 0;
      tank.vz = 0;
      tank.bodyAngle = angle;
      tank.turretAngle = angle;
      tank.health = TANK_MAX_HEALTH;
      tank.score = 0;
      tank.kills = 0;
      tank.coins = 0;
      tank.alive = true;
      tank.cooldown = 0;
      tank.respawnTime = 0;
      tank.spawnShield = TANK_SPAWN_SHIELD_SECONDS;
      tank.hasShield = false;
      tank.shieldTime = 0;
      tank.speedTime = 0;
      tank.rapidTime = 0;
    }
  }

  _spawnInitialPickups() {
    const padIndices = COIN_PADS.map((_, i) => i).sort(() => Math.random() - 0.5);
    const count = Math.min(MAX_ACTIVE_COINS, padIndices.length);
    for (let i = 0; i < count; i++) {
      const padIndex = padIndices[i];
      const pad = COIN_PADS[padIndex];
      this.pickups.push({
        id: genId('coin'),
        kind: 'coin',
        x: pad.x,
        z: pad.z,
        padIndex,
      });
    }
    // Spawn 1 center power-up right at match start to spark mid fights!
    this._spawnPowerupOnPad(0);
  }

  _spawnPowerupOnPad(padIndex) {
    const pad = POWERUP_PADS[padIndex];
    const powerType = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
    const pickup = {
      id: genId('pwr'),
      kind: 'powerup',
      powerType,
      x: pad.x,
      z: pad.z,
      padIndex,
    };
    this.pickups.push(pickup);
    this._pushEvent({ type: 'powerup_spawn', powerType, x: pad.x, z: pad.z });
  }

  _refillCoins() {
    const activeCoins = this.pickups.filter((p) => p.kind === 'coin');
    if (activeCoins.length >= MAX_ACTIVE_COINS) return;

    const occupied = new Set(activeCoins.map((c) => c.padIndex));
    const freeIndices = [];
    for (let i = 0; i < COIN_PADS.length; i++) {
      if (!occupied.has(i)) freeIndices.push(i);
    }
    if (freeIndices.length === 0) return;

    // Pick a RANDOM free pad (fixes draft's index-0 farming bug)
    const padIndex = freeIndices[Math.floor(Math.random() * freeIndices.length)];
    const pad = COIN_PADS[padIndex];
    this.pickups.push({
      id: genId('coin'),
      kind: 'coin',
      x: pad.x,
      z: pad.z,
      padIndex,
    });
  }

  _refillPowerups() {
    const activePowerups = this.pickups.filter((p) => p.kind === 'powerup');
    if (activePowerups.length >= MAX_ACTIVE_POWERUPS) return;

    const occupied = new Set(activePowerups.map((p) => p.padIndex));
    const freeIndices = [];
    for (let i = 0; i < POWERUP_PADS.length; i++) {
      if (!occupied.has(i)) freeIndices.push(i);
    }
    if (freeIndices.length === 0) return;

    // Prefer center pad (0) 60% of the time if free
    let padIndex;
    if (freeIndices.includes(0) && Math.random() < 0.6) {
      padIndex = 0;
    } else {
      padIndex = freeIndices[Math.floor(Math.random() * freeIndices.length)];
    }
    this._spawnPowerupOnPad(padIndex);
  }

  chooseBestSpawn(ignoreTankId) {
    let best = SPAWN_POINTS[0];
    let bestScore = -1;
    for (const sp of SPAWN_POINTS) {
      let nearest = Infinity;
      for (const tank of this.tanks.values()) {
        if (tank.id === ignoreTankId || !tank.alive) continue;
        const d2 = distSq2D(sp.x, sp.z, tank.x, tank.z);
        if (d2 < nearest) nearest = d2;
      }
      // Small jitter breaks ties naturally
      const jitter = Math.random() * 4.0;
      if (nearest + jitter > bestScore) {
        bestScore = nearest + jitter;
        best = sp;
      }
    }
    return best;
  }

  _pushEvent(evt) {
    this.pendingEvents.push(evt);
  }

  step(dt = TICK_DT) {
    this.tickCount++;

    if (this.phase === 'waiting') {
      return;
    }

    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this._startActiveMatch();
      }
      return;
    }

    if (this.phase === 'ended') {
      this.endedTimer -= dt;
      if (this.endedTimer <= 0 && this.clients.size > 0) {
        this._ensureBotFill();
        this._startCountdown();
      }
      return;
    }

    // ACTIVE MATCH SIMULATION
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0) {
      this._endMatch();
      return;
    }

    // 1. Update tanks (AI, timers, movement, turret, firing)
    for (const tank of this.tanks.values()) {
      this._stepTank(tank, dt);
    }

    // 2. Tank-to-tank separation + re-clamp to arena obstacles
    this._resolveTankPairs();

    // 3. Step shells (swept raycast against obstacles & tanks)
    this._stepShells(dt);

    // 4. Pickups (collect, expire bounties, refill coins & power-ups)
    this._stepPickups(dt);
  }

  _stepTank(tank, dt) {
    if (!tank.alive) {
      tank.respawnTime -= dt;
      if (tank.respawnTime <= 0) {
        this._respawnTank(tank);
      }
      return;
    }

    tank.cooldown = Math.max(0, tank.cooldown - dt);
    tank.spawnShield = Math.max(0, tank.spawnShield - dt);
    tank.speedTime = Math.max(0, tank.speedTime - dt);
    tank.rapidTime = Math.max(0, tank.rapidTime - dt);
    if (tank.hasShield) {
      tank.shieldTime = Math.max(0, tank.shieldTime - dt);
      if (tank.shieldTime <= 0) {
        tank.hasShield = false;
      }
    }

    if (tank.isBot) {
      this._updateBotAI(tank, dt);
    }

    // Smooth arcade tank acceleration & braking
    const speedMult = tank.speedTime > 0 ? TANK_SPEED_BOOST_MULT : 1.0;
    const maxSpeed = TANK_BASE_SPEED * speedMult;
    const targetVx = tank.input.mx * maxSpeed;
    const targetVz = tank.input.mz * maxSpeed;

    const moving = tank.input.mx * tank.input.mx + tank.input.mz * tank.input.mz > 0.01;
    const accelRate = moving ? TANK_ACCEL * speedMult : TANK_DECEL;
    const dvx = targetVx - tank.vx;
    const dvz = targetVz - tank.vz;
    const dLen = Math.hypot(dvx, dvz);
    const maxStep = accelRate * dt;
    if (dLen <= maxStep) {
      tank.vx = targetVx;
      tank.vz = targetVz;
    } else if (dLen > 1e-6) {
      tank.vx += (dvx / dLen) * maxStep;
      tank.vz += (dvz / dLen) * maxStep;
    }

    const nextX = tank.x + tank.vx * dt;
    const nextZ = tank.z + tank.vz * dt;
    const resolved = resolveCircleObstacles(nextX, nextZ, TANK_RADIUS);
    tank.x = resolved.x;
    tank.z = resolved.z;

    if (tank.vx * tank.vx + tank.vz * tank.vz > 0.25) {
      const targetBodyAngle = Math.atan2(tank.vx, tank.vz);
      tank.bodyAngle = lerpAngle(tank.bodyAngle, targetBodyAngle, dt * 10.0);
    }

    if (tank.input.hasAim) {
      const desiredTurret = Math.atan2(tank.input.ax, tank.input.az);
      // Responsive turret turn (fast for humans, slightly smoother for bots)
      const turnRate = tank.isBot ? 7.5 : 18.0;
      tank.turretAngle = lerpAngle(tank.turretAngle, desiredTurret, dt * turnRate);
    }

    if (tank.input.fire && tank.cooldown <= 0) {
      this._fireShell(tank);
    }
  }

  _resolveTankPairs() {
    const aliveTanks = [];
    for (const t of this.tanks.values()) {
      if (t.alive) aliveTanks.push(t);
    }
    const minDist = TANK_RADIUS * 2.02;
    const minDistSq = minDist * minDist;

    for (let i = 0; i < aliveTanks.length; i++) {
      for (let j = i + 1; j < aliveTanks.length; j++) {
        const a = aliveTanks[i];
        const b = aliveTanks[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDistSq) {
          const dist = Math.sqrt(d2) || 0.001;
          const overlap = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const nz = dz / dist;
          const ra = resolveCircleObstacles(a.x - nx * overlap, a.z - nz * overlap, TANK_RADIUS);
          const rb = resolveCircleObstacles(b.x + nx * overlap, b.z + nz * overlap, TANK_RADIUS);
          a.x = ra.x;
          a.z = ra.z;
          b.x = rb.x;
          b.z = rb.z;
        }
      }
    }
  }

  _fireShell(tank) {
    tank.cooldown = tank.rapidTime > 0 ? RAPID_FIRE_COOLDOWN : FIRE_COOLDOWN;
    // Firing cancels spawn shield early to prevent abuse
    if (tank.spawnShield > 0) {
      tank.spawnShield = 0;
    }

    const dirX = Math.sin(tank.turretAngle);
    const dirZ = Math.cos(tank.turretAngle);
    const muzzleX = tank.x + dirX * TANK_MUZZLE_OFFSET;
    const muzzleZ = tank.z + dirZ * TANK_MUZZLE_OFFSET;

    this._pushEvent({
      type: 'fire',
      tankId: tank.id,
      x: muzzleX,
      z: muzzleZ,
      angle: tank.turretAngle,
      rapid: tank.rapidTime > 0,
    });

    // ANTI-WALL-CLIPPING CHECK: raycast from tank center to muzzle
    const wallHit = raycastObstacles(tank.x, tank.z, muzzleX, muzzleZ, 0.12);
    if (wallHit) {
      this._pushEvent({
        type: 'wall_hit',
        x: wallHit.x,
        z: wallHit.z,
      });
      return;
    }

    // Point-blank enemy check between tank center and muzzle
    let closestTank = null;
    let closestT = Infinity;
    for (const target of this.tanks.values()) {
      if (target.id === tank.id || !target.alive) continue;
      const t = segmentIntersectsCircle(
        tank.x,
        tank.z,
        muzzleX,
        muzzleZ,
        target.x,
        target.z,
        TANK_RADIUS + 0.2
      );
      if (t !== null && t < closestT) {
        closestT = t;
        closestTank = target;
      }
    }
    if (closestTank) {
      const hitX = tank.x + (muzzleX - tank.x) * closestT;
      const hitZ = tank.z + (muzzleZ - tank.z) * closestT;
      this._applyHit(closestTank, tank, hitX, hitZ);
      return;
    }

    const speed = tank.rapidTime > 0 ? SHELL_RAPID_SPEED : SHELL_BASE_SPEED;
    this.shells.push({
      id: genId('sh'),
      ownerId: tank.id,
      x: muzzleX,
      z: muzzleZ,
      vx: dirX * speed,
      vz: dirZ * speed,
      life: SHELL_LIFETIME,
      rapid: tank.rapidTime > 0,
    });
  }

  _stepShells(dt) {
    const surviving = [];
    for (let i = 0; i < this.shells.length; i++) {
      const sh = this.shells[i];
      sh.life -= dt;
      if (sh.life <= 0) continue;

      const nx = sh.x + sh.vx * dt;
      const nz = sh.z + sh.vz * dt;

      const wallHit = raycastObstacles(sh.x, sh.z, nx, nz, 0.14);
      let bestT = wallHit ? wallHit.t : Infinity;
      let hitTank = null;

      for (const target of this.tanks.values()) {
        if (target.id === sh.ownerId || !target.alive) continue;
        const t = segmentIntersectsCircle(
          sh.x,
          sh.z,
          nx,
          nz,
          target.x,
          target.z,
          TANK_RADIUS + 0.22
        );
        if (t !== null && t < bestT) {
          bestT = t;
          hitTank = target;
        }
      }

      if (hitTank) {
        const hx = sh.x + (nx - sh.x) * bestT;
        const hz = sh.z + (nz - sh.z) * bestT;
        const shooter = this.tanks.get(sh.ownerId) || null;
        this._applyHit(hitTank, shooter, hx, hz);
      } else if (wallHit) {
        this._pushEvent({
          type: 'wall_hit',
          x: wallHit.x,
          z: wallHit.z,
        });
      } else {
        sh.x = nx;
        sh.z = nz;
        surviving.push(sh);
      }
    }
    this.shells = surviving;
  }

  _applyHit(victim, attacker, hitX, hitZ) {
    if (!victim.alive) return;

    // Spawn invulnerability deflects hits
    if (victim.spawnShield > 0) {
      this._pushEvent({
        type: 'shield_block',
        tankId: victim.id,
        x: hitX,
        z: hitZ,
        spawn: true,
      });
      return;
    }

    // Power-up Shield absorbs one full shell hit!
    if (victim.hasShield) {
      victim.hasShield = false;
      victim.shieldTime = 0;
      this._pushEvent({
        type: 'shield_block',
        tankId: victim.id,
        x: hitX,
        z: hitZ,
        spawn: false,
      });
      return;
    }

    victim.health = Math.max(0, victim.health - SHELL_DAMAGE);
    this._pushEvent({
      type: 'hit',
      victimId: victim.id,
      attackerId: attacker ? attacker.id : null,
      damage: SHELL_DAMAGE,
      x: hitX,
      z: hitZ,
    });

    if (victim.health <= 0) {
      victim.alive = false;
      victim.vx = 0;
      victim.vz = 0;
      victim.respawnTime = TANK_RESPAWN_DELAY;
      victim.hasShield = false;
      victim.shieldTime = 0;
      victim.speedTime = 0;
      victim.rapidTime = 0;

      if (attacker && attacker.id !== victim.id) {
        attacker.score += SCORE_ELIMINATION;
        attacker.kills += 1;
      }

      // Drop a glowing +2 Bounty Star at elimination location
      this.pickups.push({
        id: genId('bounty'),
        kind: 'bounty',
        x: victim.x,
        z: victim.z,
        ttl: BOUNTY_LIFETIME,
      });

      this._pushEvent({
        type: 'destroy',
        victimId: victim.id,
        victimName: victim.name,
        victimColor: victim.color,
        attackerId: attacker ? attacker.id : null,
        attackerName: attacker ? attacker.name : 'ARENA',
        attackerColor: attacker ? attacker.color : '#ffffff',
        x: victim.x,
        z: victim.z,
      });
    }
  }

  _respawnTank(tank) {
    const sp = this.chooseBestSpawn(tank.id);
    const angle = Math.atan2(-sp.x, -sp.z);
    tank.x = sp.x;
    tank.z = sp.z;
    tank.vx = 0;
    tank.vz = 0;
    tank.bodyAngle = angle;
    tank.turretAngle = angle;
    tank.health = TANK_MAX_HEALTH;
    tank.alive = true;
    tank.cooldown = 0.25;
    tank.spawnShield = TANK_SPAWN_SHIELD_SECONDS;
    this._pushEvent({
      type: 'respawn',
      tankId: tank.id,
      x: tank.x,
      z: tank.z,
    });
  }

  _stepPickups(dt) {
    const collectSq = PICKUP_COLLECT_RADIUS * PICKUP_COLLECT_RADIUS;
    const remaining = [];

    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.kind === 'bounty') {
        p.ttl -= dt;
        if (p.ttl <= 0) continue;
      }

      let collectedBy = null;
      for (const tank of this.tanks.values()) {
        if (!tank.alive) continue;
        if (distSq2D(tank.x, tank.z, p.x, p.z) <= collectSq) {
          collectedBy = tank;
          break;
        }
      }

      if (collectedBy) {
        if (p.kind === 'coin') {
          collectedBy.score += SCORE_COIN;
          collectedBy.coins += 1;
          this._pushEvent({
            type: 'pickup',
            kind: 'coin',
            tankId: collectedBy.id,
            points: SCORE_COIN,
            x: p.x,
            z: p.z,
          });
        } else if (p.kind === 'bounty') {
          collectedBy.score += SCORE_BOUNTY;
          collectedBy.coins += 2;
          this._pushEvent({
            type: 'pickup',
            kind: 'bounty',
            tankId: collectedBy.id,
            points: SCORE_BOUNTY,
            x: p.x,
            z: p.z,
          });
        } else if (p.kind === 'powerup') {
          if (p.powerType === 'shield') {
            collectedBy.hasShield = true;
            collectedBy.shieldTime = POWERUP_DURATION.shield;
          } else if (p.powerType === 'speed') {
            collectedBy.speedTime = POWERUP_DURATION.speed;
          } else if (p.powerType === 'rapid') {
            collectedBy.rapidTime = POWERUP_DURATION.rapid;
          }
          this._pushEvent({
            type: 'pickup',
            kind: 'powerup',
            powerType: p.powerType,
            tankId: collectedBy.id,
            x: p.x,
            z: p.z,
          });
        }
      } else {
        remaining.push(p);
      }
    }

    this.pickups = remaining;

    this.coinRefillTimer -= dt;
    if (this.coinRefillTimer <= 0) {
      this.coinRefillTimer = COIN_REFILL_INTERVAL;
      this._refillCoins();
    }

    this.powerupRefillTimer -= dt;
    if (this.powerupRefillTimer <= 0) {
      this.powerupRefillTimer = POWERUP_REFILL_INTERVAL;
      this._refillPowerups();
    }
  }

  _updateBotAI(bot, dt) {
    bot.ai.rethink -= dt;

    // Find best enemy (preferring those with clear LOS)
    let bestTarget = null;
    let bestScore = Infinity;
    for (const other of this.tanks.values()) {
      if (other.id === bot.id || !other.alive) continue;
      const dist = Math.hypot(other.x - bot.x, other.z - bot.z);
      const visible = hasLineOfSight(bot.x, bot.z, other.x, other.z);
      const priority = dist * (visible ? 0.65 : 1.35) + (other.spawnShield > 0 ? 12 : 0);
      if (priority < bestScore) {
        bestScore = priority;
        bestTarget = { tank: other, dist, visible };
      }
    }

    // Aiming with slight lead + natural human inaccuracy
    if (bestTarget) {
      const t = bestTarget.tank;
      const leadTime = clamp(bestTarget.dist / SHELL_BASE_SPEED, 0, 0.45) * 0.6;
      const aimX = t.x + t.vx * leadTime - bot.x;
      const aimZ = t.z + t.vz * leadTime - bot.z;
      const baseAngle = Math.atan2(aimX, aimZ) + bot.ai.aimNoise;
      bot.input.ax = Math.sin(baseAngle);
      bot.input.az = Math.cos(baseAngle);
      bot.input.hasAim = true;

      // Only fire when clear line-of-sight AND aligned within ~20 degrees
      const angleDiff = Math.abs(
        ((baseAngle - bot.turretAngle + Math.PI * 3) % (Math.PI * 2)) - Math.PI
      );
      bot.input.fire =
        bestTarget.visible &&
        bestTarget.dist < 24.0 &&
        t.spawnShield <= 0 &&
        angleDiff < 0.34;
    } else {
      bot.input.fire = false;
    }

    // Periodic tactical decision
    if (bot.ai.rethink <= 0) {
      bot.ai.rethink = 0.65 + Math.random() * 0.7;
      bot.ai.aimNoise = (Math.random() - 0.5) * 0.16;
      if (Math.random() < 0.35) bot.ai.strafeDir *= -1;

      // Evaluate highest-value nearby pickup (power-ups > bounty > coins)
      let desiredPickup = null;
      let bestPickupScore = Infinity;
      for (const p of this.pickups) {
        const d = Math.hypot(p.x - bot.x, p.z - bot.z);
        const weight = p.kind === 'powerup' ? 0.45 : p.kind === 'bounty' ? 0.55 : 1.0;
        const s = d * weight;
        if (s < bestPickupScore && d < 18) {
          bestPickupScore = s;
          desiredPickup = p;
        }
      }

      let gx = 0;
      let gz = 0;
      if (desiredPickup && (bestPickupScore < 8.5 || !bestTarget || !bestTarget.visible)) {
        const dx = desiredPickup.x - bot.x;
        const dz = desiredPickup.z - bot.z;
        const len = Math.hypot(dx, dz) || 1;
        gx = dx / len;
        gz = dz / len;
      } else if (bestTarget) {
        const dx = bestTarget.tank.x - bot.x;
        const dz = bestTarget.tank.z - bot.z;
        const dist = Math.hypot(dx, dz) || 1;
        const nx = dx / dist;
        const nz = dz / dist;
        // Strafe around target while maintaining optimal combat range (9-15 units)
        const tx = -nz * bot.ai.strafeDir;
        const tz = nx * bot.ai.strafeDir;
        const pushFactor = dist > 14 ? 0.75 : dist < 8 ? -0.55 : 0.15;
        const rawX = tx + nx * pushFactor;
        const rawZ = tz + nz * pushFactor;
        const rLen = Math.hypot(rawX, rawZ) || 1;
        gx = rawX / rLen;
        gz = rawZ / rLen;
      }

      bot.ai.moveX = gx;
      bot.ai.moveZ = gz;
    }

    // Smooth obstacle feeler steering (prevents wall jitter!)
    let mx = bot.ai.moveX;
    let mz = bot.ai.moveZ;
    const feelDist = 2.6;
    const aheadBlocked = raycastObstacles(
      bot.x,
      bot.z,
      bot.x + mx * feelDist,
      bot.z + mz * feelDist,
      TANK_RADIUS * 0.7
    );
    if (aheadBlocked) {
      const baseAngle = Math.atan2(mx, mz);
      const leftAngle = baseAngle + 0.9;
      const rightAngle = baseAngle - 0.9;
      const leftClear = !raycastObstacles(
        bot.x,
        bot.z,
        bot.x + Math.sin(leftAngle) * feelDist,
        bot.z + Math.cos(leftAngle) * feelDist,
        TANK_RADIUS * 0.65
      );
      const rightClear = !raycastObstacles(
        bot.x,
        bot.z,
        bot.x + Math.sin(rightAngle) * feelDist,
        bot.z + Math.cos(rightAngle) * feelDist,
        TANK_RADIUS * 0.65
      );
      const steerAngle = leftClear && !rightClear
        ? leftAngle
        : rightClear && !leftClear
          ? rightAngle
          : baseAngle + bot.ai.strafeDir * 1.15;
      mx = Math.sin(steerAngle);
      mz = Math.cos(steerAngle);
    }

    bot.input.mx = mx;
    bot.input.mz = mz;
  }

  _endMatch() {
    this.phase = 'ended';
    this.endedTimer = MATCH_OVER_SECONDS;
    this.shells = [];
    this._pushEvent({
      type: 'match_end',
      standings: this.getStandings(),
    });
  }

  getStandings() {
    return Array.from(this.tanks.values())
      .map((t) => ({
        id: t.id,
        name: t.name,
        isBot: t.isBot,
        color: t.color,
        cosmetic: t.cosmetic,
        score: t.score,
        kills: t.kills,
        coins: t.coins,
      }))
      .sort((a, b) => b.score - a.score || b.kills - a.kills);
  }

  buildSnapshot() {
    const events = this.pendingEvents;
    this.pendingEvents = [];

    return {
      type: 'state',
      roomId: this.id,
      serverTime: Date.now(),
      phase: this.phase,
      countdown: Number(this.countdown.toFixed(2)),
      timeLeft: Number(this.timeLeft.toFixed(2)),
      endedTimer: Number(this.endedTimer.toFixed(2)),
      humans: this.humanCount,
      tanks: Array.from(this.tanks.values()).map((t) => ({
        id: t.id,
        name: t.name,
        isBot: t.isBot,
        color: t.color,
        cosmetic: t.cosmetic,
        x: Number(t.x.toFixed(2)),
        z: Number(t.z.toFixed(2)),
        vx: Number(t.vx.toFixed(2)),
        vz: Number(t.vz.toFixed(2)),
        ba: Number(t.bodyAngle.toFixed(3)),
        ta: Number(t.turretAngle.toFixed(3)),
        hp: t.health,
        score: t.score,
        kills: t.kills,
        coins: t.coins,
        alive: t.alive,
        rt: Number(t.respawnTime.toFixed(2)),
        ss: Number(t.spawnShield.toFixed(2)),
        sh: t.hasShield ? Number(t.shieldTime.toFixed(1)) : 0,
        sp: Number(t.speedTime.toFixed(1)),
        rp: Number(t.rapidTime.toFixed(1)),
      })),
      shells: this.shells.map((s) => ({
        id: s.id,
        ownerId: s.ownerId,
        x: Number(s.x.toFixed(2)),
        z: Number(s.z.toFixed(2)),
        vx: Number(s.vx.toFixed(1)),
        vz: Number(s.vz.toFixed(1)),
        rapid: s.rapid,
      })),
      pickups: this.pickups.map((p) => ({
        id: p.id,
        kind: p.kind,
        powerType: p.powerType || null,
        x: Number(p.x.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        ttl: p.ttl ? Number(p.ttl.toFixed(1)) : null,
      })),
      events,
    };
  }

  broadcastSnapshot() {
    if (this.clients.size === 0) {
      this.pendingEvents = [];
      return;
    }
    const payload = JSON.stringify(this.buildSnapshot());
    for (const { ws } of this.clients.values()) {
      if (ws.readyState === 1) {
        ws.send(payload);
      }
    }
  }
}
