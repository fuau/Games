import assert from 'node:assert/strict';
import WebSocket from 'ws';
import {
  TANK_RADIUS,
  TARGET_TANK_COUNT,
  SHELL_DAMAGE,
  SCORE_ELIMINATION,
  SCORE_BOUNTY,
  FIRE_COOLDOWN,
  RAPID_FIRE_COOLDOWN,
} from '../shared/constants.js';
import { SPAWN_POINTS, COIN_PADS, POWERUP_PADS } from '../shared/arena.js';
import { resolveCircleObstacles } from '../shared/physics.js';
import { GameRoom } from '../server/room.js';
import { createTankServer } from '../server/index.js';

function testArenaPadsClear() {
  for (const sp of SPAWN_POINTS) {
    const r = resolveCircleObstacles(sp.x, sp.z, TANK_RADIUS);
    assert.equal(r.collided, false, `Spawn point (${sp.x}, ${sp.z}) overlaps obstacle!`);
  }
  for (const cp of COIN_PADS) {
    const r = resolveCircleObstacles(cp.x, cp.z, 0.7);
    assert.equal(r.collided, false, `Coin pad (${cp.x}, ${cp.z}) overlaps obstacle!`);
  }
  for (const pp of POWERUP_PADS) {
    const r = resolveCircleObstacles(pp.x, pp.z, 0.9);
    assert.equal(r.collided, false, `Powerup pad (${pp.x}, ${pp.z}) overlaps obstacle!`);
  }
  console.log('PASS: All spawn points, coin pads, and power-up pads are clear of obstacles');
}

function testWallClippingPrevented() {
  const room = new GameRoom('test-wall');
  const fakeWs = { readyState: 1, send() {} };
  const tank = room.addHuman('p1', fakeWs, { name: 'Tester' });
  room.phase = 'active';
  tank.spawnShield = 0;

  // Position tank flush against barrier_n (center z=-15.5, d=1.8 -> south face at z=-14.6)
  tank.x = 0;
  tank.z = -14.6 + TANK_RADIUS + 0.01;
  tank.turretAngle = Math.PI; // Aiming north (-Z) straight into barrier_n
  tank.input.hasAim = true;
  tank.input.ax = 0;
  tank.input.az = -1;
  tank.input.fire = true;

  room.shells = [];
  room.pendingEvents = [];
  room._fireShell(tank);

  assert.equal(room.shells.length, 0, 'Shell must NOT spawn behind or through a wall');
  const wallHitEvt = room.pendingEvents.find((e) => e.type === 'wall_hit');
  assert.ok(wallHitEvt, 'Firing flush into a wall should emit a wall_hit event');
  console.log('PASS: Anti-wall-clipping shot raycast blocks shooting through walls');
}

function testCombatShieldBountyAndPowerups() {
  const room = new GameRoom('test-combat');
  const fakeWs = { readyState: 1, send() {} };
  const p1 = room.addHuman('p1', fakeWs, { name: 'Alpha' });
  const p2 = room.addHuman('p2', fakeWs, { name: 'Bravo' });
  room.phase = 'active';

  // Keep only these two tanks for deterministic combat check
  for (const [id] of room.tanks) {
    if (id !== p1.id && id !== p2.id) room.tanks.delete(id);
  }
  room.pickups = [];

  p1.x = -5;
  p1.z = 0;
  p2.x = 5;
  p2.z = 0;

  // 1. Spawn shield blocks hit
  p2.spawnShield = 2.0;
  room._applyHit(p2, p1, p2.x, p2.z);
  assert.equal(p2.health, 100, 'Spawn shield must block damage');

  // 2. Power-up shield blocks 1 hit and gets consumed
  p2.spawnShield = 0;
  p2.hasShield = true;
  p2.shieldTime = 10;
  room._applyHit(p2, p1, p2.x, p2.z);
  assert.equal(p2.health, 100, 'Shield power-up must absorb full hit');
  assert.equal(p2.hasShield, false, 'Shield power-up must be consumed after blocking');

  // 3. 3 hits eliminate p2, grant +3 to p1, and drop +2 bounty
  room._applyHit(p2, p1, p2.x, p2.z);
  assert.equal(p2.health, 100 - SHELL_DAMAGE);
  room._applyHit(p2, p1, p2.x, p2.z);
  room._applyHit(p2, p1, p2.x, p2.z);
  assert.equal(p2.alive, false, '3 hits should eliminate tank');
  assert.equal(p1.score, SCORE_ELIMINATION, 'Elimination should award +3 points');
  assert.equal(p1.kills, 1);

  const bounty = room.pickups.find((p) => p.kind === 'bounty');
  assert.ok(bounty, 'Eliminated tank must drop a bounty star');

  // Move p1 onto bounty star and step pickups
  p1.x = bounty.x;
  p1.z = bounty.z;
  room._stepPickups(1 / 30);
  assert.equal(p1.score, SCORE_ELIMINATION + SCORE_BOUNTY, 'Collecting bounty star awards +2 points');

  // 4. Rapid fire cuts cooldown in half
  p1.x = 0;
  p1.z = 0;
  p1.turretAngle = 0;
  p1.cooldown = 0;
  p1.rapidTime = 0;
  room._fireShell(p1);
  assert.equal(p1.cooldown, FIRE_COOLDOWN);

  p1.cooldown = 0;
  p1.rapidTime = 5;
  room._fireShell(p1);
  assert.equal(p1.cooldown, RAPID_FIRE_COOLDOWN);

  console.log('PASS: Spawn shield, Shield power-up, 3-hit TTK, +3 kill, +2 bounty drop, and Rapid Fire verified');
}

function waitForMessage(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    function onMsg(raw) {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

async function testLiveMultiplayerMatchmaking() {
  const srv = createTankServer({ port: 0 });
  const addr = await srv.start();
  const port = addr.port;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  const ws1 = new WebSocket(wsUrl);
  const ws2 = new WebSocket(wsUrl);

  try {
    await Promise.all([
      waitForMessage(ws1, (m) => m.type === 'welcome'),
      waitForMessage(ws2, (m) => m.type === 'welcome'),
    ]);

    ws1.send(JSON.stringify({ type: 'join', name: 'PlayerOne', color: '#2e8cf5', cosmetic: 'crown' }));
    const joined1 = await waitForMessage(ws1, (m) => m.type === 'joined');
    const state1 = await waitForMessage(ws1, (m) => m.type === 'state');

    assert.equal(state1.tanks.length, TARGET_TANK_COUNT, 'Room should backfill with AI bots to target count');

    // Second player joins public quick-play -> should land in the SAME room!
    ws2.send(JSON.stringify({ type: 'join', name: 'PlayerTwo', color: '#f04740', cosmetic: 'halo' }));
    const joined2 = await waitForMessage(ws2, (m) => m.type === 'joined');
    assert.equal(joined2.roomId, joined1.roomId, 'Second quick-play player must match into existing open room');

    const state2 = await waitForMessage(ws2, (m) => m.type === 'state' && m.humans === 2);
    assert.equal(state2.tanks.length, TARGET_TANK_COUNT, 'Adding 2nd human replaces a bot to keep arena balanced');

    const statsRes = await fetch(`http://127.0.0.1:${port}/api/stats`);
    const stats = await statsRes.json();
    assert.equal(stats.onlinePlayers, 2);
    assert.equal(stats.activeRooms, 1);

    // Disconnect PlayerTwo -> room backfills a bot cleanly
    ws2.close();
    const afterLeave = await waitForMessage(ws1, (m) => m.type === 'state' && m.humans === 1);
    assert.equal(afterLeave.tanks.length, TARGET_TANK_COUNT, 'Leaving human should be backfilled by a bot');

    console.log('PASS: Live WebSocket quick-play matchmaking, bot backfill, and /api/stats verified');
  } finally {
    ws1.close();
    ws2.close();
    await srv.close();
  }
}

async function main() {
  testArenaPadsClear();
  testWallClippingPrevented();
  testCombatShieldBountyAndPowerups();
  await testLiveMultiplayerMatchmaking();
  console.log('\nALL MULTIPLAYER & GAMEPLAY TESTS PASSED!');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
