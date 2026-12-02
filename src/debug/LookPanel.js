// Look tuning panel: sliders for every knob of the look (render/look.js). Key L (or ?tune in the URL, for
// phones) shows / hides it. Values are saved in localStorage, so a tuned look survives a reload (in this
// browser only); "Сброс" returns to the defaults in code, "Копировать" puts the current values on the
// clipboard (to bake them into render/look.js later).
import { look } from '../render/look.js';

const KEY = 'rr.look2';

// knob = [label, key in look, min, max, step]; a one-element entry is a section header. Saved values are
// keyed by label.
const KNOBS = [
  ['Свет'],
  ['Луна (ключевой свет, тени)', 'moon', 0, 5, 0.05],
  ['Заполняющий свет ночью', 'ambient', 0, 1.5, 0.01],
  ['Отражения неба', 'env', 0, 1.5, 0.01],
  ['Тона света (toon)', 'toon', 0, 1, 0.01],
  ['Жёсткость переходов на объектах', 'hardness', 0, 1, 0.01],
  ['Обхват света (wrap)', 'toonWrap', 0, 1, 0.01],
  ['Тона от ближних ламп', 'toonLocal', 0, 1, 0.01],
  ['Затемнение у земли', 'contact', 0, 1, 0.01],
  ['Затемнение у земли: высота, м', 'contactHeight', 0.1, 2, 0.05],
  ['Контур-подсветка (rim)', 'rim', 0, 2, 0.01],
  ['Свет ступенями'],
  ['Ступени света', 'bands', 0, 1, 0.01],
  ['Шаг ступени, стопы', 'bandStep', 0.2, 2, 0.05],
  ['Пятна на земле: уровни (0 = плавно)', 'groundBands', 0, 6, 1],
  ['Пятна на земле: мягкость края', 'groundBandSoft', 0, 0.5, 0.01],
  ['Палитра'],
  ['Минимальная яркость цвета', 'albedoFloor', 0, 0.15, 0.002],
  ['Насыщенность цвета', 'albedoSat', 0.5, 2, 0.01],
  ['Сила подъёма', 'albedoLift', 0, 1, 0.01],
  ['Запечённое затенение (AO)', 'bakedAO', 0, 1, 0.01],
  ['Фонари'],
  ['Яркость фонарей', 'lampGain', 0, 10, 0.1],
  ['Радиус света, м', 'lampRange', 8, 40, 0.5],
  ['Узость конуса', 'lampCone', 0, 0.6, 0.01],
  ['Кольца в пятне (шаг)', 'lampBand', 0, 1, 0.01],
  ['Блики от фонарей', 'lampSpec', 0, 3, 0.05],
  ['Тени гасят фонари', 'lampShadow', 0, 1, 0.01],
  ['Сила теней', 'shadow', 0, 1, 0.01],
  ['Чёткость края теней', 'shadowCrisp', 0, 1, 0.01],
  ['Ореол: размер, м', 'haloSize', 0, 10, 0.1],
  ['Ореол: яркость', 'haloGain', 0, 3, 0.05],
  ['Конусы в дождь: яркость', 'coneGain', 0, 1, 0.01],
  ['Мокрая дорога (отражения)'],
  ['Яркость отражений', 'wetGain', 0, 3, 0.05],
  ['Длина полос', 'wetStretch', 0.05, 1, 0.01],
  ['Ширина полос, м', 'wetWidth', 0.02, 1, 0.01],
  ['Рябь', 'wetRipple', 0, 2, 0.05],
  ['Пятнистость', 'wetPatchy', 0, 1, 0.01],
  ['Размер пятен', 'wetPatchSize', 0.3, 3, 0.05],
  ['Глянец (кузов, стекло)'],
  ['Чёткий блик', 'paintSpec', 0, 1, 0.01],
  ['Яркость блика', 'paintSpecGain', 0, 10, 0.1],
  ['Отражение неба', 'paintSky', 0, 1, 0.01],
  ['Линия горизонта', 'paintHorizon', 0, 5, 0.05],
  ['Дальние планы'],
  ['Дымка слоями', 'fogLayers', 0, 1, 0.01],
  ['Число слоёв', 'fogLayerCount', 2, 8, 1],
  ['Свечение'],
  ['Неон отбойников', 'neon', 0, 2, 0.01],
  ['Блум: сила', 'bloom', 0, 2, 0.01],
  ['Блум: радиус', 'bloomRadius', 0, 1, 0.01],
  ['Блум: порог', 'bloomThreshold', 0.2, 3, 0.05],
  ['Небо'],
  ['Облака: рисованность', 'cloudPaint', 0, 1, 0.01],
  ['Облака: светлая кромка', 'cloudEdge', 0, 3, 0.05],
  ['Пост-обработка (G — сравнить вкл/выкл)'],
  ['Обводка: сила', 'ink', 0, 1, 0.01],
  ['Обводка: толщина', 'inkWidth', 0.5, 3, 0.1],
  ['Обводка: дальность, м', 'inkFar', 20, 400, 5],
  ['Обводка: чувствительность', 'inkEdge', 0.005, 0.2, 0.005],
  ['Линии внутренних граней', 'crease', 0, 1, 0.01],
  ['Линии граней: темнее заливки на', 'creaseDark', 0.2, 1, 0.01],
  ['Линии граней: порог (меньше = больше линий)', 'creaseEdge', 0.0002, 0.01, 0.0001],
  ['Контраст', 'contrast', 0.7, 1.3, 0.01],
  ['Насыщенность', 'saturation', 0.5, 1.5, 0.01],
  ['Виньетка', 'vignette', 0, 1, 0.01],
];

export class LookPanel {
  constructor() {
    const list = KNOBS.filter((k) => k.length > 1);
    this.defaults = list.map(([, key]) => look[key]);
    // saved values first, so the look is the same with the panel closed
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {}
    for (const [label, key] of list) if (typeof saved[label] === 'number') look[key] = saved[label];

    const el = (this.el = document.createElement('div'));
    el.style.cssText =
      'position:fixed;right:10px;top:50px;z-index:50;width:260px;padding:8px 12px 12px;border-radius:12px;' +
      'background:rgba(20,14,30,.85);color:#f4e8f0;font:12px/1.3 system-ui,sans-serif;backdrop-filter:blur(6px);' +
      'display:none;max-height:calc(100vh - 70px);overflow:auto;touch-action:pan-y';
    for (const t of ['pointerdown', 'touchstart', 'keydown']) el.addEventListener(t, (e) => e.stopPropagation()); // don't steer the car
    const save = () => {
      const o = {};
      for (const [label, key] of list) o[label] = look[key];
      localStorage.setItem(KEY, JSON.stringify(o));
    };
    const refresh = [];
    for (const k of KNOBS) {
      if (k.length === 1) {
        const h = document.createElement('div');
        h.textContent = k[0];
        h.style.cssText = 'margin:10px 0 2px;font-weight:600;color:#ff9ccf';
        el.append(h);
        continue;
      }
      const [label, key, min, max, step] = k;
      const get = () => look[key];
      const row = document.createElement('label');
      row.style.cssText = 'display:block;margin:5px 0';
      const name = document.createElement('div');
      const input = document.createElement('input');
      Object.assign(input, { type: 'range', min, max, step });
      input.style.cssText = 'width:100%;accent-color:#ff4fa3';
      const show = () => (name.textContent = `${label}: ${(+get()).toFixed(step < 0.001 ? 4 : step < 0.01 ? 3 : 2)}`);
      input.value = get();
      input.addEventListener('input', () => {
        look[key] = +input.value;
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
      list.forEach(([, key], i) => (look[key] = this.defaults[i]));
      localStorage.removeItem(KEY);
      refresh.forEach((f) => f());
    });
    btn('Копировать', () => {
      const o = {};
      for (const [, key] of list) o[key] = look[key];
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
