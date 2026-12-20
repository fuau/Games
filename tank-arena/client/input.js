export class InputController {
  constructor(renderer, touchContainer) {
    this.renderer = renderer;
    this.touchContainer = touchContainer;

    this.keys = new Set();
    this.mouseDown = false;
    this.mouseX = window.innerWidth * 0.5;
    this.mouseY = window.innerHeight * 0.5;
    this.mouseActive = false;

    this.isTouchDevice =
      'ontouchstart' in window || (navigator.maxTouchPoints && navigator.maxTouchPoints > 0);
    this.touchVisible = false;

    this.moveStick = { active: false, id: null, vx: 0, vz: 0, el: null, knob: null, radius: 56 };
    this.aimStick = { active: false, id: null, vx: 0, vz: 0, el: null, knob: null, radius: 56 };
    this.touchFireDown = false;

    this.aimDir = { x: 0, z: 1 };
    this.active = false;

    this._bindDesktop();
    this._bindTouch();
  }

  setActive(active) {
    this.active = active;
    if (!active) {
      this.keys.clear();
      this.mouseDown = false;
      this.touchFireDown = false;
      this._resetStick(this.moveStick);
      this._resetStick(this.aimStick);
      this.renderer.setAimReticle(0, 0, false);
    }
    this._updateTouchVisibility();
  }

  _updateTouchVisibility() {
    const show = this.active && this.isTouchDevice;
    this.touchVisible = show;
    if (this.touchContainer) {
      this.touchContainer.classList.toggle('hidden', !show);
    }
  }

  _bindDesktop() {
    window.addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });

    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseActive = true;
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.active || e.button !== 0) return;
      if (e.target.closest('button, input, select, .modal-card')) return;
      this.mouseDown = true;
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
  }

  _bindTouch() {
    window.addEventListener(
      'touchstart',
      () => {
        if (!this.isTouchDevice) {
          this.isTouchDevice = true;
          this._updateTouchVisibility();
        }
      },
      { passive: true }
    );

    if (!this.touchContainer) return;

    this.moveStick.el = this.touchContainer.querySelector('#move-stick');
    this.moveStick.knob = this.touchContainer.querySelector('#move-knob');
    this.aimStick.el = this.touchContainer.querySelector('#aim-stick');
    this.aimStick.knob = this.touchContainer.querySelector('#aim-knob');
    const fireBtn = this.touchContainer.querySelector('#touch-fire-btn');

    const attachStick = (stick) => {
      if (!stick.el) return;
      stick.el.addEventListener(
        'touchstart',
        (e) => {
          if (!this.active) return;
          e.preventDefault();
          const t = e.changedTouches[0];
          if (!t || stick.active) return;
          stick.active = true;
          stick.id = t.identifier;
          this._updateStickFromPoint(stick, t.clientX, t.clientY);
        },
        { passive: false }
      );

      stick.el.addEventListener(
        'touchmove',
        (e) => {
          if (!stick.active) return;
          e.preventDefault();
          for (const t of e.changedTouches) {
            if (t.identifier === stick.id) {
              this._updateStickFromPoint(stick, t.clientX, t.clientY);
              break;
            }
          }
        },
        { passive: false }
      );

      const endStick = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier === stick.id) {
            this._resetStick(stick);
            break;
          }
        }
      };
      stick.el.addEventListener('touchend', endStick, { passive: true });
      stick.el.addEventListener('touchcancel', endStick, { passive: true });
    };

    attachStick(this.moveStick);
    attachStick(this.aimStick);

    if (fireBtn) {
      fireBtn.addEventListener(
        'touchstart',
        (e) => {
          if (!this.active) return;
          e.preventDefault();
          this.touchFireDown = true;
          fireBtn.classList.add('pressed');
        },
        { passive: false }
      );
      const releaseFire = () => {
        this.touchFireDown = false;
        fireBtn.classList.remove('pressed');
      };
      fireBtn.addEventListener('touchend', releaseFire, { passive: true });
      fireBtn.addEventListener('touchcancel', releaseFire, { passive: true });
    }
  }

  _updateStickFromPoint(stick, clientX, clientY) {
    const rect = stick.el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = (clientX - cx) / stick.radius;
    let dy = (clientY - cy) / stick.radius;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    stick.vx = dx;
    stick.vz = dy;
    if (stick.knob) {
      stick.knob.style.transform = `translate(${dx * stick.radius}px, ${dy * stick.radius}px)`;
    }
  }

  _resetStick(stick) {
    stick.active = false;
    stick.id = null;
    stick.vx = 0;
    stick.vz = 0;
    if (stick.knob) {
      stick.knob.style.transform = 'translate(0px, 0px)';
    }
  }

  sample(playerTank) {
    if (!this.active) {
      return { mx: 0, mz: 0, ax: this.aimDir.x, az: this.aimDir.z, fire: false };
    }

    let mx = 0;
    let mz = 0;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;

    mx += this.moveStick.vx;
    mz += this.moveStick.vz;
    const mLen = Math.hypot(mx, mz);
    if (mLen > 1) {
      mx /= mLen;
      mz /= mLen;
    }

    const aimStickMag = Math.hypot(this.aimStick.vx, this.aimStick.vz);
    if (aimStickMag > 0.18) {
      this.aimDir.x = this.aimStick.vx / aimStickMag;
      this.aimDir.z = this.aimStick.vz / aimStickMag;
      this.renderer.setAimReticle(0, 0, false);
    } else if (!this.touchVisible && this.mouseActive && playerTank && playerTank.alive) {
      const worldAim = this.renderer.screenToAimWorld(this.mouseX, this.mouseY);
      if (worldAim) {
        const dx = worldAim.x - playerTank.x;
        const dz = worldAim.z - playerTank.z;
        const len = Math.hypot(dx, dz);
        if (len > 0.15) {
          this.aimDir.x = dx / len;
          this.aimDir.z = dz / len;
        }
        this.renderer.setAimReticle(worldAim.x, worldAim.z, true);
      }
    } else {
      this.renderer.setAimReticle(0, 0, false);
    }

    const fire =
      this.mouseDown ||
      this.keys.has('Space') ||
      this.touchFireDown ||
      aimStickMag > 0.78; // Pushing aim stick past outer ring also auto-fires on mobile!

    return {
      mx: Number(mx.toFixed(3)),
      mz: Number(mz.toFixed(3)),
      ax: Number(this.aimDir.x.toFixed(3)),
      az: Number(this.aimDir.z.toFixed(3)),
      fire,
    };
  }
}
