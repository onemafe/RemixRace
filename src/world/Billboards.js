// Lyric billboards. One roadside billboard per sung line (trackmap.lyrics), alternating sides. Each
// one is placed so we drive past it towards the end of its line; it stays dark until the line starts,
// then switches on with a neon flicker. Text is drawn on a canvas.
import * as THREE from 'three';
import { bendMaterial } from '../render/bend.js';
import { ROAD_HALF, AHEAD } from './road.js';
import { cssOf, themedCanvas } from '../theme.js';
import { glowMat, loadParts, partsGroup } from './Factories.js';

const W = 21;
const H = 6;
const FLICKER = [1, 0.1, 0.9, 0.2, 1, 0.6, 1];

// role: the light-theme channel of the frame and glow (theme.js); redrawn when the theme changes
function textTexture(text, role) {
  const c = { width: 1536, height: 430 };
  const tex = themedCanvas(c.width, c.height, (g) => draw(g, cssOf(role)));
  tex.anisotropy = 4;
  return tex;
  function draw(g, accent) {
  g.fillStyle = '#0b0a14';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = accent;
  g.lineWidth = 10;
  g.strokeRect(18, 18, c.width - 36, c.height - 36);
  // wrap to at most two lines
  const words = text.toUpperCase().split(/\s+/);
  let size = 120;
  let lines;
  for (;;) {
    g.font = `800 ${size}px "Segoe UI", system-ui, sans-serif`;
    lines = [''];
    for (const w of words) {
      const t = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${w}` : w;
      if (g.measureText(t).width > c.width - 140 && lines[lines.length - 1]) lines.push(w);
      else lines[lines.length - 1] = t;
    }
    if (lines.length <= 2 || size < 60) break;
    size -= 8;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = accent;
  g.shadowBlur = 14;
  g.fillStyle = '#f3e9f0';
  const lh = size * 1.12;
  lines.forEach((l, k) => g.fillText(l, c.width / 2, c.height / 2 + (k - (lines.length - 1) / 2) * lh));
  }
}

export class Billboards {
  constructor(scene, map, biomes, mats) {
    this.map = map;
    this.boards = [];
    const accents = ['accent', 'second', 'accentSoft', 'third'];
    const frameMat = bendMaterial(new THREE.MeshStandardMaterial({ color: 0x2a2a34, roughness: 0.6, metalness: 0.4 }));
    map.data.lyrics.forEach((line, k) => {
      const tOn = map.timeAtBeat(line.b);
      let s = map.distanceAt(map.timeAtBeat(line.b + (line.e - line.b) * 0.7));
      // never inside the tunnel: move it to just after the exit
      const bio = biomes.at(s);
      if (bio.tunnel) s = bio.s1 + 45;
      const side = k % 2 === 0 ? 1 : -1;
      // where the roadside is rock or a drop (cliff) or water (bridge), hang it over the road instead
      const overhead = true; // gantries over the road read best: the line is right in front of you
      const g = new THREE.Group();
      const accent = accents[k % accents.length];
      const panelMat = bendMaterial(new THREE.MeshBasicMaterial({ map: textTexture(line.text, accent), color: 0xffffff }));
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(W, H), panelMat);
      panel.position.y = 9.8;
      const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, H + 0.5, 0.35), frameMat);
      back.position.set(0, 9.8, -0.2);
      g.add(back, panel);
      const blocking = [back]; // replaced by the Blender gantry (firstpart.glb) once loaded
      const lamp = glowMat(0xffe6c8, 0); // floodlights over the board, on with the line
      if (overhead) {
        // gantry: two masts at the road edges and a beam carrying the board above the lanes
        for (const px of [-(ROAD_HALF + 1.2), ROAD_HALF + 1.2]) {
          const mast = new THREE.Mesh(new THREE.BoxGeometry(0.5, 13.2, 0.5), mats.pole);
          mast.position.set(px, 6.6, -0.4);
          g.add(mast);
          blocking.push(mast);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2 + 3, 0.45, 0.45), mats.pole);
        beam.position.set(0, 13.0, -0.4);
        g.add(beam);
        blocking.push(beam);
        loadParts('firstpart.glb').then((parts) => {
          const gantry = partsGroup(parts, 'Gantry', () => lamp);
          if (!gantry) return;
          for (const o of blocking) o.removeFromParent();
          g.add(gantry);
        });
        g.position.x = 0;
      } else {
        for (const px of [-W * 0.3, W * 0.3]) {
          const pole = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6.6, 0.35), mats.pole);
          pole.position.set(px, 3.3, -0.3);
          g.add(pole);
        }
        g.position.x = side * (ROAD_HALF + 3 + W / 2);
        g.rotation.y = -side * 0.42; // turned towards the oncoming driver
      }
      g.traverse((o) => (o.frustumCulled = false));
      scene.add(g);
      this.boards.push({ g, s, tOn, mat: panelMat, lamp });
    });
  }

  update(t, D) {
    for (const b of this.boards) {
      const rel = b.s - D;
      b.g.visible = rel > -40 && rel < AHEAD + 20;
      if (!b.g.visible) continue;
      b.g.position.z = -rel;
      // dark until the line is sung, then a neon flicker into full brightness
      const age = t - b.tOn;
      let on = age < 0 ? 0.06 : age > 0.7 ? 1 : FLICKER[Math.floor(age * 10)] ?? 1;
      b.mat.color.setScalar(on * 0.92); // under 1: crisp letters, no bloom smear
      b.lamp.color.copy(b.lamp.userData.baseColor).multiplyScalar(0.3 + 2.2 * on);
    }
  }
}
