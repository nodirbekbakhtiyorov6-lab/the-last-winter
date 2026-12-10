// Keyboard + mouse (pointer lock, with drag fallback) + touch (virtual stick,
// look pad and buttons). Exposes a polled, frame-consumed state.
export class Input {
  constructor(canvas, ui) {
    this.canvas = canvas;
    this.keys = new Set();
    this.look = { dx: 0, dy: 0 };
    this.zoom = 0;
    this.edges = new Set();
    this.locked = false;
    this.dragging = false;
    this.touch = { active: false, stickId: null, lookId: null, sx: 0, sy: 0, mx: 0, my: 0, lx: 0, ly: 0, run: false };
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.enabled = false;

    addEventListener('keydown', (e) => {
      if (e.repeat) { if (['Space', 'KeyE'].includes(e.code)) e.preventDefault(); return; }
      this.keys.add(e.code);
      this.edges.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (was && !this.locked) this.edges.add('LockLost');
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      if (this.locked || this.dragging) {
        this.look.dx += e.movementX || 0;
        if (this.dragging) this.dragMoved = (this.dragMoved || 0) + Math.abs(e.movementX || 0) + Math.abs(e.movementY || 0);
        this.look.dy += e.movementY || 0;
      }
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || this.isTouchEvent) return;
      if (!this.locked) { this.dragging = true; this.dragMoved = 0; this.dragAt = performance.now(); if (e.button !== 2) return; }
      // mouse buttons as keys: Mouse0 strike, Mouse2 lantern (only once the pointer is captured)
      this.keys.add('Mouse' + e.button); this.edges.add('Mouse' + e.button);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mouseup', (e) => {
      // without pointer lock (drag to look), a short still click is a strike
      if (this.dragging && e.button === 0 && this.dragMoved < 8 && performance.now() - this.dragAt < 350) this.edges.add('Mouse0');
      this.dragging = false; this.keys.delete('Mouse' + e.button);
    });
    addEventListener('wheel', (e) => { if (this.enabled) this.zoom += Math.sign(e.deltaY); }, { passive: true });

    if (this.isTouch) this.setupTouch(ui);
  }

  requestLock() {
    if (this.isTouch) return;
    try {
      const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* sandboxed: drag-to-look fallback */ }
  }
  exitLock() { if (document.pointerLockElement) document.exitPointerLock(); }

  setupTouch(ui) {
    const t = this.touch;
    const stick = ui.stick, knob = ui.knob, pad = ui.touchLayer;
    pad.addEventListener('touchstart', (e) => {
      if (!this.enabled) return;
      for (const ch of e.changedTouches) {
        if (ch.clientX < innerWidth * 0.45 && t.stickId === null) {
          t.stickId = ch.identifier; t.sx = ch.clientX; t.sy = ch.clientY; t.mx = 0; t.my = 0;
          stick.style.left = `${ch.clientX}px`; stick.style.top = `${ch.clientY}px`;
          stick.classList.add('on');
        } else if (t.lookId === null) {
          t.lookId = ch.identifier; t.lx = ch.clientX; t.ly = ch.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    pad.addEventListener('touchmove', (e) => {
      for (const ch of e.changedTouches) {
        if (ch.identifier === t.stickId) {
          let dx = ch.clientX - t.sx, dy = ch.clientY - t.sy;
          const R = 55, l = Math.hypot(dx, dy);
          if (l > R) { dx *= R / l; dy *= R / l; }
          t.mx = dx / R; t.my = -dy / R;
          knob.style.transform = `translate(${dx}px, ${dy}px)`;
        } else if (ch.identifier === t.lookId) {
          this.look.dx += (ch.clientX - t.lx) * 1.6;
          this.look.dy += (ch.clientY - t.ly) * 1.6;
          t.lx = ch.clientX; t.ly = ch.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const ch of e.changedTouches) {
        if (ch.identifier === t.stickId) { t.stickId = null; t.mx = t.my = 0; knob.style.transform = ''; stick.classList.remove('on'); }
        if (ch.identifier === t.lookId) t.lookId = null;
      }
    };
    pad.addEventListener('touchend', end);
    pad.addEventListener('touchcancel', end);
    const btn = (el, code, toggle) => {
      el.addEventListener('touchstart', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (toggle) { t.run = !t.run; el.classList.toggle('on', t.run); }
        else { this.edges.add(code); this.keys.add(code); el.classList.add('on'); }
      }, { passive: false });
      el.addEventListener('touchend', (e) => { e.preventDefault(); if (!toggle) { this.keys.delete(code); el.classList.remove('on'); } });
    };
    btn(ui.btnJump, 'Space');
    btn(ui.btnUse, 'KeyE');
    btn(ui.btnRun, 'Run', true);
    btn(ui.btnPause, 'Escape');
    if (ui.btnView) btn(ui.btnView, 'KeyV');
    if (ui.btnCrouch) btn(ui.btnCrouch, 'Crouch');
    if (ui.btnStrike) btn(ui.btnStrike, 'Strike');
    if (ui.btnLamp) btn(ui.btnLamp, 'Lamp');
  }

  get move() {
    let x = 0, y = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    x += this.touch.mx; y += this.touch.my;
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    return { x, y };
  }
  get run() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touch.run; }
  pressed(code) { return this.edges.has(code); }
  endFrame() { this.edges.clear(); this.look.dx = this.look.dy = 0; this.zoom = 0; }
}
