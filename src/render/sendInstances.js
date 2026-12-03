// Send the GPU only the part of a buffer that is drawn.
//
// needsUpdate alone re-sends the whole array every frame: for the traffic that is every model's
// matrices and colours sized for 90 cars (and for types not on the road at all), ~220 KB a frame,
// 12 MB a second. On the iPhone rewriting buffers the GPU may still be reading can hold the main thread
// up. Only the first `count` instances (or drawn points) are drawn, so only they are sent; with none
// drawn nothing is sent (the next frame that draws some sends them).
export function sendInstances(mesh) {
  const n = mesh.count;
  if (n === 0) return;
  sendRange(mesh.instanceMatrix, n);
  if (mesh.instanceColor) sendRange(mesh.instanceColor, n);
}

// the first n items of a buffer attribute
export function sendRange(attr, n) {
  if (n === 0) return;
  attr.clearUpdateRanges();
  attr.addUpdateRange(0, n * attr.itemSize);
  attr.needsUpdate = true;
}
