import { ARENA_HALF_W, ARENA_HALF_D, WALL_THICKNESS, ARENA_OBSTACLES } from './arena.js';

export function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * clamp(t, 0, 1);
}

export function distSq2D(ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  return dx * dx + dz * dz;
}

/**
 * Resolves a circle against all static AABB arena obstacles + arena bounds.
 * Returns { x, z, collided } for smooth sliding along cover and walls.
 */
export function resolveCircleObstacles(x, z, radius) {
  let cx = x;
  let cz = z;
  let collided = false;

  const innerW = ARENA_HALF_W - WALL_THICKNESS * 0.5 - radius;
  const innerD = ARENA_HALF_D - WALL_THICKNESS * 0.5 - radius;

  if (cx < -innerW) {
    cx = -innerW;
    collided = true;
  } else if (cx > innerW) {
    cx = innerW;
    collided = true;
  }
  if (cz < -innerD) {
    cz = -innerD;
    collided = true;
  } else if (cz > innerD) {
    cz = innerD;
    collided = true;
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
      const box = ARENA_OBSTACLES[i];
      if (box.kind === 'perimeter') continue;

      const closestX = clamp(cx, box.minX, box.maxX);
      const closestZ = clamp(cz, box.minZ, box.maxZ);
      const dx = cx - closestX;
      const dz = cz - closestZ;
      const d2 = dx * dx + dz * dz;

      if (d2 < radius * radius) {
        collided = true;
        if (d2 > 1e-8) {
          const dist = Math.sqrt(d2);
          const push = radius - dist;
          cx += (dx / dist) * push;
          cz += (dz / dist) * push;
        } else {
          // Center inside AABB: push out along shallowest axis
          const penLeft = Math.abs(cx - box.minX);
          const penRight = Math.abs(box.maxX - cx);
          const penTop = Math.abs(cz - box.minZ);
          const penBottom = Math.abs(box.maxZ - cz);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) cx = box.minX - radius;
          else if (minPen === penRight) cx = box.maxX + radius;
          else if (minPen === penTop) cz = box.minZ - radius;
          else cz = box.maxZ + radius;
        }
      }
    }
  }

  return { x: cx, z: cz, collided };
}

/**
 * Segment vs AABB intersection in XZ plane using slab method.
 * Returns parameter t in [0, 1] for earliest hit, or null if no hit.
 */
export function segmentIntersectsAABB(ax, az, bx, bz, box, pad = 0) {
  const dx = bx - ax;
  const dz = bz - az;
  let tMin = 0;
  let tMax = 1;

  const minX = box.minX - pad;
  const maxX = box.maxX + pad;
  const minZ = box.minZ - pad;
  const maxZ = box.maxZ + pad;

  if (Math.abs(dx) < 1e-8) {
    if (ax < minX || ax > maxX) return null;
  } else {
    let t1 = (minX - ax) / dx;
    let t2 = (maxX - ax) / dx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-8) {
    if (az < minZ || az > maxZ) return null;
  } else {
    let t1 = (minZ - az) / dz;
    let t2 = (maxZ - az) / dz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin;
}

/**
 * Segment vs circle intersection in XZ plane.
 * Returns earliest t in [0, 1] or null.
 */
export function segmentIntersectsCircle(ax, az, bx, bz, cx, cz, radius) {
  const dx = bx - ax;
  const dz = bz - az;
  const fx = ax - cx;
  const fz = az - cz;

  const a = dx * dx + dz * dz;
  if (a < 1e-8) {
    return fx * fx + fz * fz <= radius * radius ? 0 : null;
  }

  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;

  if (c <= 0) return 0; // Starts inside circle

  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;

  const sqrtDisc = Math.sqrt(disc);
  const t1 = (-b - sqrtDisc) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  return null;
}

/**
 * Raycast segment against all arena obstacles.
 * Returns { t, x, z, obstacle } for the closest wall hit, or null.
 */
export function raycastObstacles(ax, az, bx, bz, pad = 0) {
  let bestT = Infinity;
  let bestObs = null;

  for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
    const obs = ARENA_OBSTACLES[i];
    const t = segmentIntersectsAABB(ax, az, bx, bz, obs, pad);
    if (t !== null && t < bestT) {
      bestT = t;
      bestObs = obs;
    }
  }

  if (!bestObs) return null;
  return {
    t: bestT,
    x: ax + (bx - ax) * bestT,
    z: az + (bz - az) * bestT,
    obstacle: bestObs,
  };
}

/**
 * Checks whether there is clear line-of-sight between (ax, az) and (bx, bz).
 */
export function hasLineOfSight(ax, az, bx, bz) {
  return raycastObstacles(ax, az, bx, bz, 0.05) === null;
}
