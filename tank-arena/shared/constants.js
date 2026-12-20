export const MATCH_SECONDS = 150;
export const LOBBY_COUNTDOWN_SECONDS = 4;
export const MATCH_OVER_SECONDS = 10;

export const TICK_RATE = 30;
export const TICK_DT = 1 / TICK_RATE;
export const SNAPSHOT_RATE = 20;

export const MAX_PLAYERS_PER_ROOM = 8;
export const TARGET_TANK_COUNT = 6;

export const TANK_RADIUS = 1.05;
export const TANK_BASE_SPEED = 7.8;
export const TANK_SPEED_BOOST_MULT = 1.45;
export const TANK_ACCEL = 34.0;
export const TANK_DECEL = 28.0;
export const TANK_MAX_HEALTH = 100;
export const TANK_RESPAWN_DELAY = 3.0;
export const TANK_SPAWN_SHIELD_SECONDS = 2.0;
export const TANK_TURRET_HEIGHT = 1.1;
export const TANK_MUZZLE_OFFSET = 1.55;

export const SHELL_DAMAGE = 34;
export const SHELL_BASE_SPEED = 27.0;
export const SHELL_RAPID_SPEED = 33.0;
export const SHELL_LIFETIME = 2.2;
export const FIRE_COOLDOWN = 0.6;
export const RAPID_FIRE_COOLDOWN = 0.3;

export const SCORE_COIN = 1;
export const SCORE_BOUNTY = 2;
export const SCORE_ELIMINATION = 3;

export const PICKUP_COLLECT_RADIUS = 1.55;
export const BOUNTY_LIFETIME = 14.0;
export const COIN_REFILL_INTERVAL = 3.5;
export const MAX_ACTIVE_COINS = 9;
export const POWERUP_REFILL_INTERVAL = 11.0;
export const MAX_ACTIVE_POWERUPS = 3;

export const POWERUP_TYPES = ['shield', 'speed', 'rapid'];

export const POWERUP_DURATION = {
  shield: 14.0,
  speed: 9.0,
  rapid: 8.5,
};

export const TANK_COLORS = [
  { id: 'cobalt', name: 'Cobalt', hex: '#2e8cf5' },
  { id: 'crimson', name: 'Crimson', hex: '#f04740' },
  { id: 'amber', name: 'Amber', hex: '#f5b324' },
  { id: 'violet', name: 'Violet', hex: '#a855f7' },
  { id: 'emerald', name: 'Emerald', hex: '#14c99b' },
  { id: 'coral', name: 'Coral', hex: '#ff6b9d' },
  { id: 'titanium', name: 'Titanium', hex: '#cbd5e1' },
  { id: 'tangerine', name: 'Tangerine', hex: '#ff7a29' },
];

export const COSMETICS = [
  { id: 'classic', name: 'Classic' },
  { id: 'crown', name: 'Gold Crown' },
  { id: 'flag', name: 'Battle Flag' },
  { id: 'radar', name: 'Radar Dish' },
  { id: 'halo', name: 'Plasma Halo' },
];

export const BOT_NAMES = [
  'IRONCLAD',
  'VIPER',
  'BLITZ',
  'KODIAK',
  'COBALT-9',
  'MANTIS',
  'SCORPIO',
  'TITAN',
  'FALCON',
  'SENTINEL',
];
