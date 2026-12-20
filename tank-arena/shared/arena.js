export const ARENA_HALF_W = 26;
export const ARENA_HALF_D = 23;
export const WALL_THICKNESS = 1.5;

function buildObstacles() {
  const boxes = [];

  // Perimeter walls
  boxes.push({
    id: 'wall_n',
    x: 0,
    z: -ARENA_HALF_D,
    w: ARENA_HALF_W * 2 + WALL_THICKNESS,
    h: 2.6,
    d: WALL_THICKNESS,
    kind: 'perimeter',
  });
  boxes.push({
    id: 'wall_s',
    x: 0,
    z: ARENA_HALF_D,
    w: ARENA_HALF_W * 2 + WALL_THICKNESS,
    h: 2.6,
    d: WALL_THICKNESS,
    kind: 'perimeter',
  });
  boxes.push({
    id: 'wall_w',
    x: -ARENA_HALF_W,
    z: 0,
    w: WALL_THICKNESS,
    h: 2.6,
    d: ARENA_HALF_D * 2 - WALL_THICKNESS,
    kind: 'perimeter',
  });
  boxes.push({
    id: 'wall_e',
    x: ARENA_HALF_W,
    z: 0,
    w: WALL_THICKNESS,
    h: 2.6,
    d: ARENA_HALF_D * 2 - WALL_THICKNESS,
    kind: 'perimeter',
  });

  // 4 Corner L-bastions for cover & peeking
  const quadrants = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  quadrants.forEach(([sx, sz], idx) => {
    boxes.push({
      id: `bastion_h_${idx}`,
      x: sx * 14.0,
      z: sz * 13.0,
      w: 5.6,
      h: 2.1,
      d: 1.8,
      kind: 'bastion',
    });
    boxes.push({
      id: `bastion_v_${idx}`,
      x: sx * 16.0,
      z: sz * 10.6,
      w: 1.8,
      h: 2.1,
      d: 4.6,
      kind: 'bastion',
    });
  });

  // 4 Center plaza pillars framing the contested mid zone
  quadrants.forEach(([sx, sz], idx) => {
    boxes.push({
      id: `pillar_${idx}`,
      x: sx * 5.2,
      z: sz * 4.8,
      w: 2.2,
      h: 2.4,
      d: 2.2,
      kind: 'pillar',
    });
  });

  // 2 Mid-flank bunkers creating flank lanes
  boxes.push({
    id: 'bunker_w',
    x: -18.5,
    z: 0,
    w: 2.2,
    h: 2.0,
    d: 5.4,
    kind: 'bunker',
  });
  boxes.push({
    id: 'bunker_e',
    x: 18.5,
    z: 0,
    w: 2.2,
    h: 2.0,
    d: 5.4,
    kind: 'bunker',
  });

  // 2 North/South mid cover barriers
  boxes.push({
    id: 'barrier_n',
    x: 0,
    z: -15.5,
    w: 5.2,
    h: 2.0,
    d: 1.8,
    kind: 'bunker',
  });
  boxes.push({
    id: 'barrier_s',
    x: 0,
    z: 15.5,
    w: 5.2,
    h: 2.0,
    d: 1.8,
    kind: 'bunker',
  });

  return boxes.map((b) => ({
    ...b,
    minX: b.x - b.w * 0.5,
    maxX: b.x + b.w * 0.5,
    minZ: b.z - b.d * 0.5,
    maxZ: b.z + b.d * 0.5,
  }));
}

export const ARENA_OBSTACLES = buildObstacles();

export const SPAWN_POINTS = [
  { x: -21.0, z: -17.5 },
  { x: 21.0, z: 17.5 },
  { x: -21.0, z: 17.5 },
  { x: 21.0, z: -17.5 },
  { x: 0.0, z: -19.5 },
  { x: 0.0, z: 19.5 },
  { x: -22.4, z: 0.0 },
  { x: 22.4, z: 0.0 },
];

export const COIN_PADS = [
  { x: -11.0, z: -17.5 },
  { x: 11.0, z: -17.5 },
  { x: -11.0, z: 17.5 },
  { x: 11.0, z: 17.5 },
  { x: -21.8, z: -9.0 },
  { x: 21.8, z: -9.0 },
  { x: -21.8, z: 9.0 },
  { x: 21.8, z: 9.0 },
  { x: -10.5, z: -7.5 },
  { x: 10.5, z: -7.5 },
  { x: -10.5, z: 7.5 },
  { x: 10.5, z: 7.5 },
];

export const POWERUP_PADS = [
  { x: 0.0, z: 0.0, priority: true },
  { x: -11.8, z: 0.0, priority: false },
  { x: 11.8, z: 0.0, priority: false },
];
