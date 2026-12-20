import * as THREE from 'three';
import { ARENA_HALF_W, ARENA_HALF_D, ARENA_OBSTACLES, POWERUP_PADS } from '@shared/arena.js';
import { TANK_TURRET_HEIGHT } from '@shared/constants.js';
import { lerp, lerpAngle } from '@shared/physics.js';

const POWERUP_COLORS = {
  shield: 0x22d3ee,
  speed: 0x34d399,
  rapid: 0xf97316,
};

function makeGridFloorTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#2d4a3e';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle tactical tiles
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
  ctx.lineWidth = 2;
  const step = 64;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Subtle grain dots
  ctx.fillStyle = 'rgba(0, 0, 0, 0.06)';
  for (let i = 0; i < 240; i++) {
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(13, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16222f);
    this.scene.fog = new THREE.Fog(0x16222f, 48, 105);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.5, 180);
    this.camera.position.set(0, 22, 20);
    this.camera.lookAt(0, 0, 0);

    this.tankMeshes = new Map(); // id -> { root, hull, turret, barrel, shieldDome, speedRing, spawnRing, hitFlash, recoil, color, cosmetic }
    this.shellMeshes = new Map(); // id -> mesh
    this.pickupMeshes = new Map(); // id -> { mesh, kind, powerType }
    this.particles = [];
    this.shake = 0;
    this.clock = 0;

    this.aimReticle = null;
    this.raycaster = new THREE.Raycaster();
    this.aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TANK_TURRET_HEIGHT);
    this._tmpVec = new THREE.Vector3();
    this._tmpNDC = new THREE.Vector2();

    this._buildLighting();
    this._buildArena();
    this._buildAimReticle();
  }

  resize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  _buildLighting() {
    const hemi = new THREE.HemisphereLight(0xbbe0ff, 0x22332a, 0.9);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5e4, 1.35);
    sun.position.set(22, 36, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 95;
    const d = 34;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x4ea8de, 0.45);
    rim.position.set(-24, 18, -20);
    this.scene.add(rim);
  }

  _buildArena() {
    // Outer dark abyss skirt
    const skirtGeo = new THREE.PlaneGeometry(240, 240);
    const skirtMat = new THREE.MeshStandardMaterial({ color: 0x0f1822, roughness: 1 });
    const skirt = new THREE.Mesh(skirtGeo, skirtMat);
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = -0.25;
    this.scene.add(skirt);

    // Main arena floor
    const floorGeo = new THREE.PlaneGeometry(ARENA_HALF_W * 2 + 2, ARENA_HALF_D * 2 + 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: makeGridFloorTexture(),
      roughness: 0.88,
      metalness: 0.08,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Center contested plaza decal ring
    const centerRing = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.15, 48),
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
      })
    );
    centerRing.rotation.x = -Math.PI / 2;
    centerRing.position.y = 0.02;
    this.scene.add(centerRing);

    // Subtle pads for power-up locations
    POWERUP_PADS.forEach((pad) => {
      const padMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.35, 0.08, 24),
        new THREE.MeshStandardMaterial({
          color: pad.priority ? 0x3b4a62 : 0x2e3c4f,
          emissive: pad.priority ? 0x1e3a5f : 0x102033,
          roughness: 0.5,
          metalness: 0.4,
        })
      );
      padMesh.position.set(pad.x, 0.04, pad.z);
      padMesh.receiveShadow = true;
      this.scene.add(padMesh);
    });

    // Arena obstacles matching shared/arena.js 1:1
    const materials = {
      perimeter: new THREE.MeshStandardMaterial({ color: 0x263445, roughness: 0.72, metalness: 0.25 }),
      bastion: new THREE.MeshStandardMaterial({ color: 0x8b6b4a, roughness: 0.82, metalness: 0.1 }),
      pillar: new THREE.MeshStandardMaterial({ color: 0x4b5d73, roughness: 0.6, metalness: 0.32 }),
      bunker: new THREE.MeshStandardMaterial({ color: 0x5c6f64, roughness: 0.78, metalness: 0.18 }),
    };

    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1c2530, roughness: 0.5, metalness: 0.4 });

    for (const box of ARENA_OBSTACLES) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(box.w, box.h, box.d),
        materials[box.kind] || materials.bastion
      );
      mesh.position.set(box.x, box.h * 0.5, box.z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.scene.add(mesh);

      // Decorative top cap lip for visual depth
      if (box.kind !== 'perimeter') {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(box.w + 0.12, 0.16, box.d + 0.12), trimMat);
        cap.position.set(box.x, box.h + 0.05, box.z);
        cap.castShadow = true;
        this.scene.add(cap);
      }
    }
  }

  _buildAimReticle() {
    const group = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.62, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
    );
    outer.rotation.x = -Math.PI / 2;
    group.add(outer);

    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.14, 16),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    dot.rotation.x = -Math.PI / 2;
    group.add(dot);

    group.position.y = 0.08;
    group.visible = false;
    this.scene.add(group);
    this.aimReticle = group;
  }

  /**
   * Projects mouse screen coords onto the EXACT shell plane (y = TANK_TURRET_HEIGHT = 1.1)
   * fixing the Godot draft's y = 0 aim parallax bug.
   */
  screenToAimWorld(clientX, clientY) {
    this._tmpNDC.x = (clientX / window.innerWidth) * 2 - 1;
    this._tmpNDC.y = -(clientY / window.innerHeight) * 2 + 1;
    this.raycaster.setFromCamera(this._tmpNDC, this.camera);
    const hit = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(this.aimPlane, hit)) {
      return { x: hit.x, z: hit.z };
    }
    return null;
  }

  setAimReticle(x, z, visible) {
    if (!this.aimReticle) return;
    this.aimReticle.visible = visible;
    if (visible) {
      this.aimReticle.position.set(x, 0.08, z);
    }
  }

  _createTankVisual(colorHex, cosmetic) {
    const root = new THREE.Group();
    const baseColor = new THREE.Color(colorHex);
    const turretColor = baseColor.clone().lerp(new THREE.Color(0xffffff), 0.16);
    const hullMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.5, metalness: 0.25 });
    const turretMat = new THREE.MeshStandardMaterial({ color: turretColor, roughness: 0.42, metalness: 0.3 });
    const treadMat = new THREE.MeshStandardMaterial({ color: 0x1b222a, roughness: 0.85, metalness: 0.15 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.65 });

    // Hull group (rotates with movement)
    const hull = new THREE.Group();
    root.add(hull);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 2.02), hullMat);
    chassis.position.y = 0.5;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    hull.add(chassis);

    // Front bevel indicator so facing direction reads immediately
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.24, 0.24), metalMat);
    bumper.position.set(0, 0.44, 1.05);
    hull.add(bumper);

    const leftTread = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 2.18), treadMat);
    leftTread.position.set(-0.9, 0.34, 0);
    leftTread.castShadow = true;
    hull.add(leftTread);

    const rightTread = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 2.18), treadMat);
    rightTread.position.set(0.9, 0.34, 0);
    rightTread.castShadow = true;
    hull.add(rightTread);

    // Turret group (rotates independently with aim, points along +Z)
    const turret = new THREE.Group();
    turret.position.y = TANK_TURRET_HEIGHT;
    root.add(turret);

    const turretHead = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.52, 1.2), turretMat);
    turretHead.castShadow = true;
    turret.add(turretHead);

    // Barrel group (recoils back along -Z when firing!)
    const barrelGroup = new THREE.Group();
    turret.add(barrelGroup);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 1.35, 12), metalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 0.92);
    barrel.castShadow = true;
    barrelGroup.add(barrel);

    const muzzleTip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.18, 0.22, 12),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.75 })
    );
    muzzleTip.rotation.x = Math.PI / 2;
    muzzleTip.position.set(0, 0, 1.56);
    barrelGroup.add(muzzleTip);

    // Cosmetics
    if (cosmetic === 'crown') {
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0x5c3c00,
        roughness: 0.25,
        metalness: 0.8,
      });
      const crownBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.36, 0.24, 6), goldMat);
      crownBase.position.y = 0.38;
      turret.add(crownBase);
    } else if (cosmetic === 'flag') {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 1.0, 8),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.7, roughness: 0.3 })
      );
      pole.position.set(0.36, 0.72, -0.35);
      turret.add(pole);

      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(0.58, 0.34, 0.06),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x450a0a, roughness: 0.6 })
      );
      banner.position.set(0.08, 1.02, -0.35);
      turret.add(banner);
    } else if (cosmetic === 'radar') {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.32, 8), metalMat);
      mast.position.set(-0.28, 0.4, -0.25);
      turret.add(mast);

      const dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.34, 0.1, 0.14, 14),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0c4a6e, roughness: 0.3, metalness: 0.6 })
      );
      dish.position.set(-0.28, 0.62, -0.25);
      dish.rotation.x = 0.55;
      turret.add(dish);
    } else if (cosmetic === 'halo') {
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.52, 0.07, 10, 24),
        new THREE.MeshStandardMaterial({
          color: 0xa855f7,
          emissive: 0x9333ea,
          emissiveIntensity: 0.9,
          roughness: 0.2,
        })
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.64;
      turret.add(halo);
    }

    // Translucent cyan Shield power-up dome
    const shieldDome = new THREE.Mesh(
      new THREE.SphereGeometry(1.52, 22, 16),
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.28,
        roughness: 0.15,
        depthWrite: false,
      })
    );
    shieldDome.position.y = 0.8;
    shieldDome.visible = false;
    root.add(shieldDome);

    // Emerald Speed Boost ground aura ring
    const speedRing = new THREE.Mesh(
      new THREE.RingGeometry(1.18, 1.48, 24),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    speedRing.rotation.x = -Math.PI / 2;
    speedRing.position.y = 0.06;
    speedRing.visible = false;
    root.add(speedRing);

    // Rapid Fire glowing ring on turret
    const rapidRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.06, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85 })
    );
    rapidRing.rotation.x = Math.PI / 2;
    rapidRing.position.y = -0.15;
    rapidRing.visible = false;
    turret.add(rapidRing);

    // White spawn-protection ring
    const spawnRing = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 1.55, 24),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
      })
    );
    spawnRing.rotation.x = -Math.PI / 2;
    spawnRing.position.y = 0.08;
    spawnRing.visible = false;
    root.add(spawnRing);

    return {
      root,
      hull,
      turret,
      barrelGroup,
      hullMat,
      turretMat,
      shieldDome,
      speedRing,
      rapidRing,
      spawnRing,
      colorHex,
      cosmetic,
      recoil: 0,
      hitFlash: 0,
      renderX: 0,
      renderZ: 0,
      renderBA: 0,
      renderTA: 0,
      initialized: false,
    };
  }

  _createPickupVisual(pickup) {
    const group = new THREE.Group();

    if (pickup.kind === 'coin') {
      const coin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.48, 0.48, 0.16, 18),
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0xb45309,
          emissiveIntensity: 0.45,
          roughness: 0.25,
          metalness: 0.75,
        })
      );
      coin.rotation.x = Math.PI / 2;
      coin.castShadow = true;
      group.add(coin);
    } else if (pickup.kind === 'bounty') {
      // Glowing diamond star for +2 kill bounty
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshStandardMaterial({
          color: 0xffdf40,
          emissive: 0xf97316,
          emissiveIntensity: 0.85,
          roughness: 0.2,
          metalness: 0.6,
        })
      );
      star.castShadow = true;
      group.add(star);

      const halo = new THREE.Mesh(
        new THREE.RingGeometry(0.65, 0.9, 20),
        new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.65;
      group.add(halo);
    } else if (pickup.kind === 'powerup') {
      const col = POWERUP_COLORS[pickup.powerType] || 0x22d3ee;
      const coreGeo =
        pickup.powerType === 'shield'
          ? new THREE.IcosahedronGeometry(0.55, 0)
          : pickup.powerType === 'speed'
            ? new THREE.ConeGeometry(0.48, 0.95, 6)
            : new THREE.BoxGeometry(0.7, 0.7, 0.7);
      const core = new THREE.Mesh(
        coreGeo,
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.75,
          roughness: 0.2,
          metalness: 0.35,
        })
      );
      core.castShadow = true;
      group.add(core);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.78, 0.07, 8, 24),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8 })
      );
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
    }

    group.position.set(pickup.x, 0.75, pickup.z);
    return group;
  }

  triggerFire(tankId, x, z, rapid) {
    const vis = this.tankMeshes.get(tankId);
    if (vis) {
      vis.recoil = 0.35;
    }
    this.spawnParticles(x, TANK_TURRET_HEIGHT, z, rapid ? 0xf97316 : 0xfde047, 7, 5.5, 0.2);
  }

  triggerHit(victimId, x, z, isLocalVictim) {
    const vis = this.tankMeshes.get(victimId);
    if (vis) {
      vis.hitFlash = 0.16;
    }
    if (isLocalVictim) {
      this.shake = Math.max(this.shake, 0.32);
    }
    this.spawnParticles(x, TANK_TURRET_HEIGHT, z, 0xff8c42, 10, 7.5, 0.32);
  }

  triggerShieldBlock(x, z, isSpawn) {
    this.spawnParticles(x, TANK_TURRET_HEIGHT, z, isSpawn ? 0xffffff : 0x22d3ee, 14, 9.0, 0.38);
  }

  triggerWallHit(x, z) {
    this.spawnParticles(x, TANK_TURRET_HEIGHT, z, 0xfcd34d, 7, 6.0, 0.24);
  }

  triggerExplosion(x, z, colorHex, isNear) {
    this.spawnParticles(x, 0.9, z, 0xff6b2b, 22, 13.0, 0.65);
    this.spawnParticles(x, 1.1, z, new THREE.Color(colorHex).getHex(), 12, 10.5, 0.55);
    this.spawnParticles(x, 0.7, z, 0x334155, 10, 6.5, 0.75);
    if (isNear) {
      this.shake = Math.max(this.shake, 0.65);
    }
  }

  triggerPickupBurst(x, z, kind, powerType) {
    const col =
      kind === 'powerup'
        ? POWERUP_COLORS[powerType] || 0x22d3ee
        : kind === 'bounty'
          ? 0xfb923c
          : 0xfacc15;
    this.spawnParticles(x, 0.85, z, col, 14, 7.5, 0.42);
  }

  spawnParticles(x, y, z, colorHex, count, speed, life) {
    const geo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.65) * speed;
      const vy = 1.5 + Math.random() * speed * 0.55;
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy,
        vz: Math.sin(angle) * spd,
        life,
        maxLife: life,
      });
    }
  }

  syncState(state, localPlayerId, dt) {
    this.clock += dt;

    // 1. Sync Tanks with smooth interpolation
    const seenTanks = new Set();
    let focusX = 0;
    let focusZ = 0;
    let hasFocus = false;

    if (state && state.tanks) {
      for (const t of state.tanks) {
        seenTanks.add(t.id);
        let vis = this.tankMeshes.get(t.id);
        if (!vis || vis.colorHex !== t.color || vis.cosmetic !== t.cosmetic) {
          if (vis) this.scene.remove(vis.root);
          vis = this._createTankVisual(t.color, t.cosmetic);
          this.scene.add(vis.root);
          this.tankMeshes.set(t.id, vis);
        }

        const jumpDist = Math.hypot(t.x - vis.renderX, t.z - vis.renderZ);
        if (!vis.initialized || jumpDist > 8) {
          vis.renderX = t.x;
          vis.renderZ = t.z;
          vis.renderBA = t.ba;
          vis.renderTA = t.ta;
          vis.initialized = true;
        } else {
          const smooth = Math.min(1, dt * 16);
          vis.renderX = lerp(vis.renderX, t.x, smooth);
          vis.renderZ = lerp(vis.renderZ, t.z, smooth);
          vis.renderBA = lerpAngle(vis.renderBA, t.ba, smooth);
          vis.renderTA = lerpAngle(vis.renderTA, t.ta, Math.min(1, dt * 22));
        }

        vis.root.visible = t.alive;
        vis.root.position.set(vis.renderX, 0, vis.renderZ);
        vis.hull.rotation.y = vis.renderBA;
        vis.turret.rotation.y = vis.renderTA;

        // Barrel recoil recovery
        if (vis.recoil > 0) {
          vis.recoil = Math.max(0, vis.recoil - dt * 2.4);
        }
        vis.barrelGroup.position.z = -vis.recoil;

        // White hit-flash effect
        if (vis.hitFlash > 0) {
          vis.hitFlash = Math.max(0, vis.hitFlash - dt);
          vis.hullMat.emissive.setHex(0xffffff);
          vis.hullMat.emissiveIntensity = 0.7;
          vis.turretMat.emissive.setHex(0xffffff);
          vis.turretMat.emissiveIntensity = 0.7;
        } else {
          vis.hullMat.emissive.setHex(0x000000);
          vis.hullMat.emissiveIntensity = 0;
          vis.turretMat.emissive.setHex(0x000000);
          vis.turretMat.emissiveIntensity = 0;
        }

        // Power-up visuals
        vis.shieldDome.visible = t.sh > 0;
        if (t.sh > 0) {
          vis.shieldDome.rotation.y += dt * 1.4;
          const pulse = 1 + Math.sin(this.clock * 7) * 0.03;
          vis.shieldDome.scale.setScalar(pulse);
        }

        vis.speedRing.visible = t.sp > 0;
        if (t.sp > 0) {
          vis.speedRing.rotation.z -= dt * 5;
          if (t.alive && Math.random() < 0.45) {
            this.spawnParticles(vis.renderX, 0.25, vis.renderZ, 0x34d399, 1, 2.0, 0.22);
          }
        }

        vis.rapidRing.visible = t.rp > 0;
        if (t.rp > 0) {
          vis.rapidRing.rotation.z += dt * 6;
        }

        // Blinking spawn invulnerability indicator
        vis.spawnRing.visible = t.ss > 0;
        if (t.ss > 0) {
          vis.spawnRing.material.opacity = 0.3 + Math.abs(Math.sin(this.clock * 14)) * 0.6;
        }

        if (t.id === localPlayerId) {
          focusX = vis.renderX;
          focusZ = vis.renderZ;
          hasFocus = true;
        }
      }
    }

    for (const [id, vis] of this.tankMeshes.entries()) {
      if (!seenTanks.has(id)) {
        this.scene.remove(vis.root);
        this.tankMeshes.delete(id);
      }
    }

    // 2. Sync Shells
    const seenShells = new Set();
    if (state && state.shells) {
      for (const s of state.shells) {
        seenShells.add(s.id);
        let mesh = this.shellMeshes.get(s.id);
        if (!mesh) {
          const color = s.rapid ? 0xf97316 : 0xfde047;
          mesh = new THREE.Mesh(
            new THREE.SphereGeometry(s.rapid ? 0.24 : 0.21, 10, 10),
            new THREE.MeshBasicMaterial({ color })
          );
          mesh.position.set(s.x, TANK_TURRET_HEIGHT, s.z);
          this.scene.add(mesh);
          this.shellMeshes.set(s.id, mesh);
        } else {
          mesh.position.x = lerp(mesh.position.x, s.x, Math.min(1, dt * 28));
          mesh.position.z = lerp(mesh.position.z, s.z, Math.min(1, dt * 28));
        }
      }
    }
    for (const [id, mesh] of this.shellMeshes.entries()) {
      if (!seenShells.has(id)) {
        this.scene.remove(mesh);
        this.shellMeshes.delete(id);
      }
    }

    // 3. Sync Pickups (coins, bounty stars, power-ups)
    const seenPickups = new Set();
    if (state && state.pickups) {
      for (const p of state.pickups) {
        seenPickups.add(p.id);
        let entry = this.pickupMeshes.get(p.id);
        if (!entry) {
          const mesh = this._createPickupVisual(p);
          this.scene.add(mesh);
          entry = { mesh, kind: p.kind, powerType: p.powerType };
          this.pickupMeshes.set(p.id, entry);
        }
        entry.mesh.rotation.y += dt * (p.kind === 'powerup' ? 2.4 : 2.0);
        entry.mesh.position.y = 0.72 + Math.sin(this.clock * 3.5 + p.x) * 0.14;
      }
    }
    for (const [id, entry] of this.pickupMeshes.entries()) {
      if (!seenPickups.has(id)) {
        this.scene.remove(entry.mesh);
        this.pickupMeshes.delete(id);
      }
    }

    // 4. Step Particles
    const aliveParticles = [];
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        pt.mesh.material.dispose();
        continue;
      }
      pt.vy -= 18 * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.1, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      const ratio = pt.life / pt.maxLife;
      pt.mesh.material.opacity = ratio;
      pt.mesh.scale.setScalar(0.35 + ratio * 0.85);
      aliveParticles.push(pt);
    }
    this.particles = aliveParticles;

    // 5. Camera (smooth follow in match, scenic orbit on title screen)
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
    const shakeX = (Math.random() - 0.5) * this.shake * 1.1;
    const shakeZ = (Math.random() - 0.5) * this.shake * 1.1;

    if (hasFocus) {
      const desiredX = focusX + shakeX;
      const desiredY = 20.5;
      const desiredZ = focusZ + 17.5 + shakeZ;
      const camLerp = Math.min(1, dt * 6.5);
      this.camera.position.x = lerp(this.camera.position.x, desiredX, camLerp);
      this.camera.position.y = lerp(this.camera.position.y, desiredY, camLerp);
      this.camera.position.z = lerp(this.camera.position.z, desiredZ, camLerp);
      this.camera.lookAt(focusX, 0.5, focusZ);
    } else {
      const orbit = this.clock * 0.18;
      this.camera.position.set(Math.sin(orbit) * 32, 23, Math.cos(orbit) * 30);
      this.camera.lookAt(0, 0, 0);
    }

    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Projects a 3D world point to 2D screen coordinates for floating HUD overlays.
   */
  projectToScreen(x, y, z) {
    this._tmpVec.set(x, y, z).project(this.camera);
    if (this._tmpVec.z > 1) return null;
    return {
      x: (this._tmpVec.x * 0.5 + 0.5) * window.innerWidth,
      y: (-this._tmpVec.y * 0.5 + 0.5) * window.innerHeight,
    };
  }
}
