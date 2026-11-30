// Keyboard (A/D, ←/→) + relative thumb drag. The drag is relative to where the finger went down,
// so the car never jumps under the finger.
export class Input {
  constructor(el) {
    this.keys = new Set();
    this.dragging = false;
    this.dragDX = 0; // fraction of screen width since pointer down
    this._startX = 0;
    this._id = null;

    addEventListener('keydown', (e) => this.keys.add(e.code));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    el.addEventListener('pointerdown', (e) => {
      if (this._id !== null) return;
      this._id = e.pointerId;
      this._startX = e.clientX;
      this.dragDX = 0;
      this.dragging = true;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._id) return;
      this.dragDX = (e.clientX - this._startX) / innerWidth;
    });
    const end = (e) => {
      if (e.pointerId !== this._id) return;
      this._id = null;
      this.dragging = false;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  // -1..1 from keyboard
  get steer() {
    let s = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) s -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) s += 1;
    return s;
  }
}
