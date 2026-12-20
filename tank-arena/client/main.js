import { TANK_COLORS, COSMETICS, TANK_MAX_HEALTH } from '@shared/constants.js';
import { ArenaRenderer } from './renderer.js';
import { SoundEngine } from './audio.js';
import { InputController } from './input.js';
import { NetClient } from './net.js';

const canvas = document.getElementById('game-canvas');
const worldOverlay = document.getElementById('world-overlay');
const hudEl = document.getElementById('hud');
const menuOverlay = document.getElementById('menu-overlay');
const matchoverOverlay = document.getElementById('matchover-overlay');
const centerBanner = document.getElementById('center-banner');
const centerBannerTitle = document.getElementById('center-banner-title');
const centerBannerValue = document.getElementById('center-banner-value');
const touchControls = document.getElementById('touch-controls');

const nameInput = document.getElementById('name-input');
const colorSwatchesEl = document.getElementById('color-swatches');
const cosmeticOptionsEl = document.getElementById('cosmetic-options');
const playBtn = document.getElementById('play-btn');
const onlinePill = document.getElementById('online-pill');
const onlineCountText = document.getElementById('online-count-text');

const timerValue = document.getElementById('timer-value');
const phaseSublabel = document.getElementById('phase-sublabel');
const roomBadge = document.getElementById('room-badge');
const leaderboardList = document.getElementById('leaderboard-list');
const killFeedEl = document.getElementById('kill-feed');
const pingBadge = document.getElementById('ping-badge');
const muteBtn = document.getElementById('mute-btn');
const leaveBtn = document.getElementById('leave-btn');
const hpFill = document.getElementById('hp-fill');
const hpLabel = document.getElementById('hp-label');
const scoreChip = document.getElementById('player-score-chip');
const killsChip = document.getElementById('player-kills-chip');
const powerupBadges = document.getElementById('powerup-badges');

const winnerHeadline = document.getElementById('winner-headline');
const rematchCountdown = document.getElementById('rematch-countdown');
const finalScoreboard = document.getElementById('final-scoreboard');
const playAgainBtn = document.getElementById('play-again-btn');
const customizeBtn = document.getElementById('customize-btn');

const renderer = new ArenaRenderer(canvas);
const sound = new SoundEngine();
const input = new InputController(renderer, touchControls);

// Persisted player preferences
const savedProfile = (() => {
  try {
    return JSON.parse(localStorage.getItem('tank_arena_profile') || '{}');
  } catch {
    return {};
  }
})();

let selectedColor = savedProfile.color || TANK_COLORS[0].hex;
let selectedCosmetic = savedProfile.cosmetic || COSMETICS[0].id;
if (savedProfile.name) nameInput.value = savedProfile.name;

let inMatch = false;
let localPlayerId = null;
let latestState = null;
let lastPhase = null;

// Floating world overlay tracking
const tankTags = new Map(); // id -> DOM element
const popups = []; // { el, x, y, z, life, maxLife }

function saveProfile() {
  try {
    localStorage.setItem(
      'tank_arena_profile',
      JSON.stringify({
        name: nameInput.value.trim(),
        color: selectedColor,
        cosmetic: selectedCosmetic,
      })
    );
  } catch {
    // ignore storage failures
  }
}

function getProfile() {
  return {
    name: nameInput.value.trim(),
    color: selectedColor,
    cosmetic: selectedCosmetic,
  };
}

// Build customization UI
TANK_COLORS.forEach((c) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `swatch-btn${c.hex === selectedColor ? ' selected' : ''}`;
  btn.style.background = c.hex;
  btn.title = c.name;
  btn.addEventListener('click', () => {
    selectedColor = c.hex;
    colorSwatchesEl.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    saveProfile();
  });
  colorSwatchesEl.appendChild(btn);
});

COSMETICS.forEach((cos) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `cosmetic-btn${cos.id === selectedCosmetic ? ' selected' : ''}`;
  btn.textContent = cos.name;
  btn.addEventListener('click', () => {
    selectedCosmetic = cos.id;
    cosmeticOptionsEl.querySelectorAll('.cosmetic-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    saveProfile();
  });
  cosmeticOptionsEl.appendChild(btn);
});

nameInput.addEventListener('change', saveProfile);

function updateOnlinePill(connected, stats) {
  onlinePill.classList.toggle('offline', !connected);
  if (!connected) {
    onlineCountText.textContent = 'Reconnecting...';
    playBtn.disabled = true;
    return;
  }
  playBtn.disabled = false;
  const players = stats?.onlinePlayers ?? 0;
  const rooms = stats?.activeRooms ?? 0;
  onlineCountText.textContent =
    players === 1
      ? `1 player online (${rooms} arena)`
      : `${players} players online (${rooms} arena${rooms === 1 ? '' : 's'})`;
}

function addKillFeed(attackerName, attackerColor, victimName, victimColor) {
  const item = document.createElement('div');
  item.className = 'kill-item';
  item.innerHTML = `<span style="color:${attackerColor}">${escapeHtml(attackerName)}</span> eliminated <span style="color:${victimColor}">${escapeHtml(victimName)}</span> <span style="color:#facc15">+3</span>`;
  killFeedEl.prepend(item);
  while (killFeedEl.children.length > 4) {
    killFeedEl.removeChild(killFeedEl.lastChild);
  }
  setTimeout(() => {
    if (item.parentNode) item.remove();
  }, 5500);
}

function spawnWorldPopup(x, y, z, text, color = '#ffffff') {
  const el = document.createElement('div');
  el.className = 'float-popup';
  el.textContent = text;
  el.style.color = color;
  worldOverlay.appendChild(el);
  popups.push({ el, x, y, z, life: 0.9, maxLife: 0.9 });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function handleEvents(events, state) {
  if (!events || events.length === 0) return;
  const me = state.tanks.find((t) => t.id === localPlayerId);

  for (const evt of events) {
    if (evt.type === 'fire') {
      renderer.triggerFire(evt.tankId, evt.x, evt.z, evt.rapid);
      sound.playShot(evt.tankId === localPlayerId, evt.rapid);
    } else if (evt.type === 'hit') {
      const isVictim = evt.victimId === localPlayerId;
      const isAttacker = evt.attackerId === localPlayerId;
      renderer.triggerHit(evt.victimId, evt.x, evt.z, isVictim);
      sound.playHit(isAttacker, isVictim);
      if (isAttacker || isVictim) {
        spawnWorldPopup(evt.x, 1.9, evt.z, `-${evt.damage}`, isVictim ? '#f87171' : '#fde047');
      }
    } else if (evt.type === 'shield_block') {
      renderer.triggerShieldBlock(evt.x, evt.z, evt.spawn);
      if (evt.tankId === localPlayerId || !me || Math.hypot(me.x - evt.x, me.z - evt.z) < 22) {
        sound.playShieldBlock();
      }
      spawnWorldPopup(evt.x, 2.0, evt.z, evt.spawn ? 'IMMUNE' : 'BLOCKED!', '#22d3ee');
    } else if (evt.type === 'wall_hit') {
      renderer.triggerWallHit(evt.x, evt.z);
      if (!me || Math.hypot(me.x - evt.x, me.z - evt.z) < 16) {
        sound.playWallHit();
      }
    } else if (evt.type === 'destroy') {
      const isNear = !me || Math.hypot(me.x - evt.x, me.z - evt.z) < 22;
      renderer.triggerExplosion(evt.x, evt.z, evt.victimColor, isNear);
      sound.playExplosion(isNear);
      addKillFeed(evt.attackerName, evt.attackerColor, evt.victimName, evt.victimColor);
      if (evt.attackerId === localPlayerId) {
        spawnWorldPopup(evt.x, 2.2, evt.z, '+3 ELIMINATION!', '#facc15');
      }
    } else if (evt.type === 'pickup') {
      renderer.triggerPickupBurst(evt.x, evt.z, evt.kind, evt.powerType);
      if (evt.tankId === localPlayerId) {
        sound.playPickup(evt.kind);
        if (evt.kind === 'coin') {
          spawnWorldPopup(evt.x, 1.8, evt.z, '+1 COIN', '#facc15');
        } else if (evt.kind === 'bounty') {
          spawnWorldPopup(evt.x, 2.0, evt.z, '+2 BOUNTY!', '#fb923c');
        } else if (evt.kind === 'powerup') {
          const labels = { shield: 'SHIELD UP!', speed: 'SPEED BOOST!', rapid: 'RAPID FIRE!' };
          const colors = { shield: '#22d3ee', speed: '#34d399', rapid: '#f97316' };
          spawnWorldPopup(evt.x, 2.1, evt.z, labels[evt.powerType] || 'POWER UP!', colors[evt.powerType]);
        }
      }
    } else if (evt.type === 'match_start') {
      sound.playMatchCue(false);
    } else if (evt.type === 'match_end') {
      sound.playMatchCue(true);
    }
  }
}

function updateHud(state) {
  if (!inMatch || !state) return;

  roomBadge.textContent = `${state.roomId.toUpperCase()} (${state.humans}P)`;

  // Timer
  const secs = Math.ceil(state.timeLeft);
  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  timerValue.textContent = `${mm}:${ss}`;
  timerValue.classList.toggle('urgent', state.phase === 'active' && secs <= 15);
  phaseSublabel.textContent =
    state.phase === 'countdown'
      ? 'GET READY'
      : state.phase === 'ended'
        ? 'MATCH OVER'
        : 'POINT RUSH';

  // Leaderboard
  const sorted = [...state.tanks].sort((a, b) => b.score - a.score || b.kills - a.kills);
  const top = sorted.slice(0, 5);
  const meIndex = sorted.findIndex((t) => t.id === localPlayerId);
  if (meIndex >= 5) top.push(sorted[meIndex]);

  leaderboardList.innerHTML = top
    .map((t, idx) => {
      const rank = t.id === localPlayerId && meIndex >= 5 ? meIndex + 1 : idx + 1;
      const isMe = t.id === localPlayerId;
      return `<div class="lb-row${isMe ? ' me' : ''}">
        <div class="lb-left">
          <span style="color:#94a3b8;font-size:11px;width:14px">${rank}.</span>
          <span class="lb-swatch" style="background:${t.color}"></span>
          <span class="lb-name">${escapeHtml(t.name)}${t.isBot ? ' [BOT]' : ''}</span>
        </div>
        <span class="lb-score">${t.score}</span>
      </div>`;
    })
    .join('');

  // Local player bottom bar & banners
  const me = state.tanks.find((t) => t.id === localPlayerId);
  if (me) {
    const pct = Math.max(0, Math.min(100, (me.hp / TANK_MAX_HEALTH) * 100));
    hpFill.style.width = `${pct}%`;
    hpFill.className = `hp-fill${pct <= 35 ? ' low' : pct <= 68 ? ' mid' : ''}`;
    hpLabel.textContent = me.alive ? `${me.hp} / ${TANK_MAX_HEALTH}` : 'DESTROYED';
    scoreChip.textContent = `${me.score} PTS`;
    killsChip.textContent = `${me.kills} KILL${me.kills === 1 ? '' : 'S'}`;

    // Active power-up timers
    const badges = [];
    if (me.sh > 0) badges.push(`<span class="powerup-pill shield">SHIELD ${me.sh.toFixed(0)}s</span>`);
    if (me.sp > 0) badges.push(`<span class="powerup-pill speed">SPEED ${me.sp.toFixed(0)}s</span>`);
    if (me.rp > 0) badges.push(`<span class="powerup-pill rapid">RAPID ${me.rp.toFixed(0)}s</span>`);
    powerupBadges.innerHTML = badges.join('');

    // Center Banner (Countdown or Respawn)
    if (state.phase === 'countdown') {
      centerBanner.classList.remove('hidden');
      centerBannerTitle.textContent = 'BATTLE STARTS IN';
      centerBannerValue.textContent = Math.max(1, Math.ceil(state.countdown));
    } else if (state.phase === 'active' && !me.alive) {
      centerBanner.classList.remove('hidden');
      centerBannerTitle.textContent = 'RESPAWNING IN';
      centerBannerValue.textContent = Math.max(1, Math.ceil(me.rt));
    } else {
      centerBanner.classList.add('hidden');
    }
  }

  // Match Over modal
  if (state.phase === 'ended') {
    if (lastPhase !== 'ended') {
      input.setActive(false);
      matchoverOverlay.classList.remove('hidden');
      const winner = sorted[0];
      winnerHeadline.textContent =
        winner && winner.id === localPlayerId
          ? 'YOU WON THE ARENA!'
          : `${winner ? winner.name : 'ARENA'} WINS!`;
      finalScoreboard.innerHTML =
        `<div class="score-row head"><span>#</span><span>PILOT</span><span>KILLS</span><span>COINS</span><span>SCORE</span></div>` +
        sorted
          .map(
            (t, i) => `<div class="score-row${t.id === localPlayerId ? ' me' : ''}">
              <span style="font-weight:800;color:${i === 0 ? '#facc15' : '#94a3b8'}">#${i + 1}</span>
              <span style="display:flex;align-items:center;gap:6px;font-weight:700">
                <span class="lb-swatch" style="background:${t.color}"></span>
                ${escapeHtml(t.name)}${t.isBot ? ' <small style="color:#94a3b8">[BOT]</small>' : ''}
              </span>
              <span>${t.kills}</span>
              <span>${t.coins}</span>
              <span style="font-weight:900;color:#facc15">${t.score}</span>
            </div>`
          )
          .join('');
    }
    rematchCountdown.textContent = `Next match starting in ${Math.max(1, Math.ceil(state.endedTimer))}s...`;
  } else if (lastPhase === 'ended' && inMatch) {
    matchoverOverlay.classList.add('hidden');
    input.setActive(true);
  }

  lastPhase = state.phase;
}

function updateWorldOverlay(state, dt) {
  // Update floating nameplates & HP bars
  const seen = new Set();
  if (inMatch && state && state.tanks) {
    let leaderId = null;
    let bestScore = 0;
    for (const t of state.tanks) {
      if (t.score > bestScore) {
        bestScore = t.score;
        leaderId = t.id;
      }
    }

    for (const t of state.tanks) {
      if (!t.alive) continue;
      seen.add(t.id);

      let el = tankTags.get(t.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'tank-tag';
        el.innerHTML = `<div class="tank-tag-name"></div><div class="tank-hp-bar"><div class="tank-hp-fill"></div></div>`;
        worldOverlay.appendChild(el);
        tankTags.set(t.id, el);
      }

      const vis = renderer.tankMeshes.get(t.id);
      const wx = vis ? vis.renderX : t.x;
      const wz = vis ? vis.renderZ : t.z;
      const screen = renderer.projectToScreen(wx, 2.35, wz);
      if (!screen) {
        el.style.display = 'none';
        continue;
      }
      el.style.display = 'flex';
      el.style.left = `${screen.x}px`;
      el.style.top = `${screen.y}px`;

      const nameEl = el.querySelector('.tank-tag-name');
      const crown = t.id === leaderId && bestScore > 0 ? '<span class="leader-crown">&#9733;</span>' : '';
      const botTag = t.isBot ? '<span class="bot-pill">BOT</span>' : '';
      nameEl.innerHTML = `${crown}<span>${escapeHtml(t.name)}</span>${botTag}`;

      const bar = el.querySelector('.tank-hp-bar');
      bar.classList.toggle('shielded', t.sh > 0);
      const fill = el.querySelector('.tank-hp-fill');
      const pct = Math.max(0, Math.min(100, (t.hp / TANK_MAX_HEALTH) * 100));
      fill.style.width = `${pct}%`;
      fill.style.background = t.id === localPlayerId ? '#38bdf8' : pct <= 35 ? '#f87171' : '#4ade80';
    }
  }

  for (const [id, el] of tankTags.entries()) {
    if (!seen.has(id)) {
      el.remove();
      tankTags.delete(id);
    }
  }

  // Update floating popups
  for (let i = popups.length - 1; i >= 0; i--) {
    const p = popups[i];
    p.life -= dt;
    p.y += dt * 1.8;
    if (p.life <= 0) {
      p.el.remove();
      popups.splice(i, 1);
      continue;
    }
    const screen = renderer.projectToScreen(p.x, p.y, p.z);
    if (!screen) {
      p.el.style.display = 'none';
      continue;
    }
    p.el.style.display = 'block';
    p.el.style.left = `${screen.x}px`;
    p.el.style.top = `${screen.y}px`;
    p.el.style.opacity = String(Math.min(1, p.life / p.maxLife));
  }
}

const net = new NetClient({
  onConnectionChange(connected) {
    updateOnlinePill(connected, null);
  },
  onPing(ms, stats) {
    pingBadge.textContent = `${ms} ms`;
    if (stats) updateOnlinePill(true, stats);
  },
  onMessage(msg) {
    if (msg.type === 'welcome') {
      updateOnlinePill(true, msg.stats);
    } else if (msg.type === 'joined') {
      localPlayerId = msg.playerId;
      inMatch = true;
      lastPhase = null;
      menuOverlay.classList.add('hidden');
      matchoverOverlay.classList.add('hidden');
      hudEl.classList.remove('hidden');
      input.setActive(true);
    } else if (msg.type === 'left') {
      exitToMenu(msg.stats);
    } else if (msg.type === 'state') {
      latestState = msg;
      handleEvents(msg.events, msg);
      updateHud(msg);
    }
  },
});

function exitToMenu(stats = null) {
  inMatch = false;
  localPlayerId = null;
  latestState = null;
  lastPhase = null;
  input.setActive(false);
  hudEl.classList.add('hidden');
  centerBanner.classList.add('hidden');
  matchoverOverlay.classList.add('hidden');
  menuOverlay.classList.remove('hidden');
  killFeedEl.innerHTML = '';
  for (const el of tankTags.values()) el.remove();
  tankTags.clear();
  if (stats) updateOnlinePill(net.connected, stats);
}

// Button bindings
playBtn.addEventListener('click', () => {
  sound.unlock();
  saveProfile();
  net.join(getProfile());
});

playAgainBtn.addEventListener('click', () => {
  sound.unlock();
  net.playAgain(getProfile());
});

customizeBtn.addEventListener('click', () => {
  net.leave();
  exitToMenu();
});

leaveBtn.addEventListener('click', () => {
  net.leave();
  exitToMenu();
});

muteBtn.addEventListener('click', () => {
  sound.setMuted(!sound.muted);
  muteBtn.textContent = sound.muted ? 'SFX OFF' : 'SFX ON';
});

window.addEventListener('resize', () => renderer.resize());

// Input send loop (30 Hz)
setInterval(() => {
  if (!inMatch || !latestState || latestState.phase !== 'active') return;
  const me = latestState.tanks.find((t) => t.id === localPlayerId);
  const vis = localPlayerId ? renderer.tankMeshes.get(localPlayerId) : null;
  const aimRef = me
    ? {
        alive: me.alive,
        x: vis ? vis.renderX : me.x,
        z: vis ? vis.renderZ : me.z,
      }
    : null;
  net.sendInput(input.sample(aimRef));
}, 33);

// Render loop
let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  renderer.syncState(inMatch ? latestState : null, localPlayerId, dt);
  updateWorldOverlay(latestState, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

net.connect();
