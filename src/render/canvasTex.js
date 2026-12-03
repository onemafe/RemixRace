// White soft-shape textures drawn on a 2D canvas (glows, cloud puffs, rings): only their alpha is used,
// the colour comes from the material. Uploaded as a plain canvas they break up on iPhones: Safari dithers
// canvas gradients per channel, and WebGL un-premultiplies the canvas (rgb / alpha), so where the alpha
// is small that ±1 of dither becomes ±50 in each channel: red / green / blue speckles all over a faint
// cloud. Here the alpha is kept and the colour is set to pure white.
import * as THREE from 'three';

export function whiteAlphaTexture(canvas, colorSpace = THREE.NoColorSpace) {
  const w = canvas.width;
  const h = canvas.height;
  const src = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const data = new Uint8Array(w * h * 4);
  // rows flipped: the same orientation as a CanvasTexture (flipY)
  for (let y = 0; y < h; y++) {
    const from = (h - 1 - y) * w * 4;
    const to = y * w * 4;
    for (let x = 0; x < w * 4; x += 4) {
      data[to + x] = data[to + x + 1] = data[to + x + 2] = 255;
      data[to + x + 3] = src[from + x + 3];
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = colorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
