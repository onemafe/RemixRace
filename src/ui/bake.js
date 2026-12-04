// The menus' filters, baked into bitmaps. The look of the screens (ui/Screens.js) comes from SVG
// filters (index.html: turbulence, displacement, a wide blur, a noisy threshold). Live on the page,
// Safari runs them on the CPU over the whole filtered area whenever a screen appears, fades or is
// painted again: a hitch as the start screen fades over the first frames, on pause, as the end card
// comes up (a full-screen pink mass at 3x pixel density is millions of pixels through a 26 px blur).
// Here each filtered drawing goes through the browser's own filter once, as an SVG image drawn into a
// canvas, and the page only shows that bitmap: the same picture, nothing left to filter. Baked again
// when the size changes (a resize, the fonts arriving).
const NS = 'http://www.w3.org/2000/svg';
const XLINK = 'http://www.w3.org/1999/xlink';

// pixel density for the bitmaps (capped: the grain is the filter's, not the screen's, so 2x is enough
// for the big masses; small things take up to 3x)
export const density = (cap) => Math.min(window.devicePixelRatio || 1, cap);

let defs = null;
const filterDefs = () => (defs ??= document.querySelector('svg.defs')?.innerHTML ?? '');

// SVG content (in the user units of viewBox vb = [x, y, w, h]) as an image of pw x ph pixels. The
// filters of index.html are copied in, so filter="url(#ragS)" etc. work as on the page.
function svgUrl(content, vb, pw, ph) {
  const svg =
    `<svg xmlns="${NS}" xmlns:xlink="${XLINK}" width="${pw}" height="${ph}" viewBox="${vb.join(' ')}" preserveAspectRatio="none">` +
    `${filterDefs()}${content}</svg>`;
  return URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
}

async function loadImage(url) {
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  if (img.decode) await img.decode();
  else await new Promise((ok, fail) => ((img.onload = ok), (img.onerror = fail)));
  return img;
}

// Bake SVG content into a canvas on the page: pxPerUnit pixels per viewBox unit. A newer bake of the
// same canvas (a resize while one is under way) wins; the old bitmap stays up until the new one is ready.
const jobs = new WeakMap();
export async function bakeCanvas(canvas, content, vb, pxPerUnit) {
  const job = {};
  jobs.set(canvas, job);
  const pw = Math.max(1, Math.round(vb[2] * pxPerUnit));
  const ph = Math.max(1, Math.round(vb[3] * pxPerUnit));
  const url = svgUrl(content, vb, pw, ph);
  try {
    const img = await loadImage(url);
    if (jobs.get(canvas) !== job) return false;
    canvas.width = pw;
    canvas.height = ph;
    canvas.getContext('2d').drawImage(img, 0, 0, pw, ph);
    return true;
  } catch (e) {
    console.warn('bake: SVG image failed', e);
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// The same, as an image URL (for CSS backgrounds): a PNG of the bitmap; where the canvas can't be read
// back (an SVG drawn into it once tainted canvases in Safari), the SVG image itself.
async function bakeUrl(content, vb, pxPerUnit) {
  const c = document.createElement('canvas');
  if (!(await bakeCanvas(c, content, vb, pxPerUnit))) return null;
  try {
    const blob = await new Promise((ok) => c.toBlob(ok));
    if (blob) return URL.createObjectURL(blob);
  } catch {
    // tainted: fall through
  }
  return svgUrl(content, vb, c.width, c.height);
}

// ---------- torn patches (.patch: buttons, stickers, the pause button) ----------
// Was: a ::before in the patch colour, through #ragS, then clipped to a polygon. Now the same drawing,
// baked per size / colour / shape, is the ::before's background (style.css .patch.baked).
const POLY = '1,10 28,2 61,7 99,0 96,52 100,97 57,92 22,100 0,90 3,46';
const POLY_ALT = '0,4 40,9 72,0 100,8 98,60 95,100 48,94 8,98 2,62 4,30';
const patchUrls = new Map();
function patchUrl(w, h, color, alt) {
  const key = `${w}x${h}|${color}|${alt ? 1 : 0}`;
  if (!patchUrls.has(key)) {
    const pts = (alt ? POLY_ALT : POLY)
      .split(' ')
      .map((p) => p.split(',').map(Number))
      .map(([x, y]) => `${((x / 100) * w).toFixed(2)},${((y / 100) * h).toFixed(2)}`)
      .join(' ');
    const content =
      `<defs><clipPath id="pc"><polygon points="${pts}"/></clipPath></defs>` +
      `<g clip-path="url(#pc)"><g filter="url(#mottle)"><g filter="url(#ragS)"><rect x="0" y="0" width="${w}" height="${h}" fill="${color}"/></g></g></g>`;
    patchUrls.set(key, bakeUrl(content, [0, 0, w, h], density(3)));
  }
  return patchUrls.get(key);
}

async function bakePatch(el) {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!w || !h) return; // not shown yet: the observer calls again once it is laid out
  const color = getComputedStyle(el).getPropertyValue('--pc').trim() || '#fff';
  const url = await patchUrl(w, h, color, el.classList.contains('alt'));
  if (!url || el.offsetWidth !== w || el.offsetHeight !== h) return;
  el.style.setProperty('--patch', `url("${url}")`);
  el.classList.add('baked');
}

// every .patch on the page, baked now and again whenever its size changes
export function watchPatches(root = document) {
  const ro = new ResizeObserver((entries) => entries.forEach((e) => bakePatch(e.target)));
  root.querySelectorAll('.patch').forEach((el) => ro.observe(el));
}

// ---------- torn type (.rag: the start title, "пауза"; the small type and the button labels too) ----------
// Was: the element's text through #rag. Now the text is drawn into a canvas glyph by glyph where the
// page laid it out (so the font, size, spacing and line breaks are the page's own), that goes through
// #rag as an image, and the result sits over the element, whose own text turns transparent (it stays
// for the layout and for screen readers).
const RAG_PAD = 8; // px around the text: the displacement reaches past its box
export async function bakeRag(el) {
  if (document.fonts) await document.fonts.ready;
  const box = el.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const cs = getComputedStyle(el);
  const W = Math.ceil(box.width) + RAG_PAD * 2;
  const H = Math.ceil(box.height) + RAG_PAD * 2;
  const s = density(3);
  const tc = document.createElement('canvas');
  tc.width = Math.round(W * s);
  tc.height = Math.round(H * s);
  const ctx = tc.getContext('2d');
  ctx.scale(s, s);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  ctx.fillStyle = el.dataset.ink || cs.color;
  if (!el.dataset.ink) el.dataset.ink = cs.color; // (the text turns transparent once baked)
  ctx.textBaseline = 'alphabetic';
  const m = ctx.measureText('Н');
  const ascent = m.fontBoundingBoxAscent ?? parseFloat(cs.fontSize) * 0.935;
  const upper = cs.textTransform === 'uppercase'; // (the page shows it so, the text node doesn't)
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === ' ' || t[i] === '\n') continue;
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const q = range.getClientRects()[0];
      if (q) ctx.fillText(upper ? t[i].toUpperCase() : t[i], q.left - box.left + RAG_PAD, q.top - box.top + RAG_PAD + ascent);
    }
  }
  const src = tc.toDataURL();
  // (small type: data-rag="ragT", a gentler filter that keeps it legible)
  const content = `<image x="0" y="0" width="${W}" height="${H}" href="${src}" xlink:href="${src}" filter="url(#${el.dataset.rag || 'rag'})"/>`;
  let art = el.querySelector(':scope > canvas.rag-art');
  if (!art) {
    art = document.createElement('canvas');
    art.className = 'rag-art';
    art.setAttribute('aria-hidden', 'true');
    el.appendChild(art);
  }
  art.style.left = art.style.top = `${-RAG_PAD}px`;
  art.style.width = `${W}px`;
  art.style.height = `${H}px`;
  if (await bakeCanvas(art, content, [0, 0, W, H], s)) el.classList.add('baked');
}
