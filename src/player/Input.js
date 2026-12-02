// Keyboard (A/D, ←/→) + touch: holding a finger on the left or right half of the screen steers like
// holding the arrow key on that side. Several fingers add up (both sides at once cancel out).
export class Input {
  constructor(el) {
    this.keys = new Set();
    this._touches = new Map(); // pointerId -> -1 | 1

    addEventListener('keydown', (e) => this.keys.add(e.code));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this._touches.clear();
    });

    const side = (e) => (e.clientX < innerWidth / 2 ? -1 : 1);
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this._touches.set(e.pointerId, side(e));
      el.setPointerCapture(e.pointerId);
    });
    // sliding the finger over to the other half switches sides
    el.addEventListener('pointermove', (e) => {
      if (this._touches.has(e.pointerId)) this._touches.set(e.pointerId, side(e));
    });
    const end = (e) => this._touches.delete(e.pointerId);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end); // finger slid off the screen edge
  }

  // -1..1 from keyboard and touch
  get steer() {
    let s = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) s -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) s += 1;
    for (const v of this._touches.values()) s += v;
    return Math.max(-1, Math.min(1, s));
  }
}
