// Look tuning panel: sliders for the light (render/stylize.js `look`) and the post grade (GradePass
// uniforms). Key L (or ?tune in the URL, for phones) shows / hides it. Values are saved in localStorage,
// so a tuned look survives a reload; "Сброс" returns to the defaults in code, "Копировать" puts the
// current values on the clipboard (to bake them into the code later).
import { look } from '../render/stylize.js';
import { glowUniforms } from '../world/LampGlow.js';
import { skyLook } from '../world/Clouds.js';
import { skyFogUniforms } from '../render/bend.js';

const KEY = 'rr.look2';

// knob = [label, get, set, min, max, step]
function uni(u, name, comp) {
  return [() => (comp ? u[name].value[comp] : u[name].value), (v) => (comp ? (u[name].value[comp] = v) : (u[name].value = v))];
}
const lk = (k) => [() => look[k], (v) => (look[k] = v)];

function knobs(grade) {
  const u = grade.uniforms;
  return [
    ['Свет'],
    ['Луна (ключевой свет, тени)', ...lk('moon'), 0, 5, 0.05],
    ['Заполняющий свет ночью', ...lk('ambient'), 0, 1.5, 0.01],
    ['Отражения неба', ...lk('env'), 0, 1.5, 0.01],
    ['Тона света (toon)', ...lk('toon'), 0, 1, 0.01],
    ['Мягкость перехода', ...lk('toonSoft'), 0.02, 0.5, 0.01],
    ['Обхват света (wrap)', ...lk('toonWrap'), 0, 1, 0.01],
    ['Тона от ближних ламп', ...lk('toonLocal'), 0, 1, 0.01],
    ['Затемнение у земли', ...lk('contact'), 0, 1, 0.01],
    ['Затемнение у земли: высота, м', ...lk('contactHeight'), 0.1, 2, 0.05],
    ['Контур-подсветка (rim)', ...lk('rim'), 0, 2, 0.01],
    ['Палитра'],
    ['Минимальная яркость цвета', ...lk('albedoFloor'), 0, 0.15, 0.002],
    ['Насыщенность цвета', ...lk('albedoSat'), 0.5, 2, 0.01],
    ['Сила подъёма', ...lk('albedoLift'), 0, 1, 0.01],
    ['Запечённое затенение (AO)', ...lk('bakedAO'), 0, 1, 0.01],
    ['Фонари'],
    ['Яркость фонарей', ...lk('lampGain'), 0, 10, 0.1],
    ['Радиус света, м', ...lk('lampRange'), 8, 40, 0.5],
    ['Узость конуса', ...lk('lampCone'), 0, 0.6, 0.01],
    ['Кольца в пятне (шаг)', ...lk('lampBand'), 0, 1, 0.01],
    ['Блики от фонарей', ...lk('lampSpec'), 0, 3, 0.05],
    ['Тени гасят фонари', ...lk('lampShadow'), 0, 1, 0.01],
    ['Сила теней', ...lk('shadow'), 0, 1, 0.01],
    ['Чёткость края теней', ...lk('shadowCrisp'), 0, 1, 0.01],
    ['Ореол: размер, м', ...uni(glowUniforms, 'uHalo', 'x'), 0, 10, 0.1],
    ['Ореол: яркость', ...uni(glowUniforms, 'uHalo', 'y'), 0, 3, 0.05],
    ['Конусы в дождь: яркость', ...uni(glowUniforms, 'uCone', 'y'), 0, 1, 0.01],
    ['Глянец (кузов, стекло)'],
    ['Чёткий блик', ...lk('paintSpec'), 0, 1, 0.01],
    ['Яркость блика', ...lk('paintSpecGain'), 0, 10, 0.1],
    ['Отражение неба', ...lk('paintSky'), 0, 1, 0.01],
    ['Линия горизонта', ...lk('paintHorizon'), 0, 5, 0.05],
    ['Дальние планы'],
    ['Дымка слоями', ...uni(skyFogUniforms, 'uFogLayers', 'x'), 0, 1, 0.01],
    ['Число слоёв', ...uni(skyFogUniforms, 'uFogLayers', 'y'), 2, 8, 1],
    ['Свечение'],
    ['Неон отбойников', ...lk('neon'), 0, 2, 0.01],
    ['Блум: сила', ...lk('bloom'), 0, 2, 0.01],
    ['Блум: радиус', ...lk('bloomRadius'), 0, 1, 0.01],
    ['Блум: порог', ...lk('bloomThreshold'), 0.2, 3, 0.05],
    ['Небо'],
    ['Облака: рисованность', ...uni(skyLook, 'uPaint'), 0, 1, 0.01],
    ['Облака: светлая кромка', ...uni(skyLook, 'uEdgeGlow'), 0, 3, 0.05],
    ['Пост-обработка'],
    ['Вид вкл/выкл', ...uni(u, 'uFilm'), 0, 1, 1],
    ['Обводка: сила', ...uni(u, 'uInk'), 0, 1, 0.01],
    ['Обводка: толщина', ...uni(u, 'uInkWidth'), 0.5, 3, 0.1],
    ['Обводка: дальность, м', ...uni(u, 'uInkFade', 'y'), 20, 400, 5],
    ['Обводка: чувствительность', ...uni(u, 'uInkEdge', 'x'), 0.005, 0.2, 0.005],
    ['Тона кадра (toon)', ...uni(u, 'uToon'), 0, 1, 0.01],
    ['Шаг тонов, ступени', ...uni(u, 'uToonStep'), 0.4, 2.5, 0.05],
    ['Контраст', ...uni(u, 'uContrast'), 0.7, 1.3, 0.01],
    ['Насыщенность', ...uni(u, 'uLookSat'), 0.5, 1.5, 0.01],
    ['Виньетка', ...uni(u, 'uVignette'), 0, 1, 0.01],
    ['Зерно', ...uni(u, 'uGrain'), 0, 0.4, 0.01],
  ];
}

export class LookPanel {
  constructor(grade) {
    const list = knobs(grade).filter((k) => k.length > 1);
    const all = knobs(grade);
    this.defaults = list.map((k) => k[1]());
    // saved values first, so the look is the same with the panel closed (the on/off switch isn't saved)
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {}
    for (const [label, , set] of list) if (typeof saved[label] === 'number' && label !== 'Вид вкл/выкл') set(saved[label]);

    const el = (this.el = document.createElement('div'));
    el.style.cssText =
      'position:fixed;right:10px;top:50px;z-index:50;width:260px;padding:8px 12px 12px;border-radius:12px;' +
      'background:rgba(20,14,30,.85);color:#f4e8f0;font:12px/1.3 system-ui,sans-serif;backdrop-filter:blur(6px);' +
      'display:none;max-height:calc(100vh - 70px);overflow:auto;touch-action:pan-y';
    for (const t of ['pointerdown', 'touchstart', 'keydown']) el.addEventListener(t, (e) => e.stopPropagation()); // don't steer the car
    const save = () => {
      const o = {};
      for (const [label, get] of list) if (label !== 'Вид вкл/выкл') o[label] = get();
      localStorage.setItem(KEY, JSON.stringify(o));
    };
    const refresh = [];
    for (const k of all) {
      if (k.length === 1) {
        const h = document.createElement('div');
        h.textContent = k[0];
        h.style.cssText = 'margin:10px 0 2px;font-weight:600;color:#ff9ccf';
        el.append(h);
        continue;
      }
      const [label, get, set, min, max, step] = k;
      const row = document.createElement('label');
      row.style.cssText = 'display:block;margin:5px 0';
      const name = document.createElement('div');
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min, max, step });
      input.style.cssText = 'width:100%;accent-color:#ff4fa3';
      const show = () => (name.textContent = `${label}: ${(+get()).toFixed(step < 0.01 ? 3 : 2)}`);
      input.value = get();
      input.addEventListener('input', () => {
        set(+input.value);
        show();
        save();
      });
      show();
      refresh.push(() => ((input.value = get()), show()));
      row.append(name, input);
      el.append(row);
    }
    const btn = (text, fn) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.style.cssText = 'margin:8px 6px 0 0;padding:4px 10px;border:0;border-radius:8px;background:#ff4fa3;color:#fff;cursor:pointer';
      b.addEventListener('click', fn);
      el.append(b);
    };
    btn('Сброс', () => {
      list.forEach((k, i) => k[2](this.defaults[i]));
      localStorage.removeItem(KEY);
      refresh.forEach((f) => f());
    });
    btn('Копировать', () => {
      const o = {};
      for (const [label, get] of list) o[label] = get();
      navigator.clipboard?.writeText(JSON.stringify(o, null, 2));
    });
    btn('Закрыть', () => this.toggle(false));
    document.body.append(el);

    addEventListener('keydown', (e) => {
      if (e.code === 'KeyL' && !e.repeat) this.toggle();
    });
    if (new URLSearchParams(location.search).has('tune')) this.toggle(true);
  }

  toggle(on = this.el.style.display === 'none') {
    this.el.style.display = on ? 'block' : 'none';
  }
}
