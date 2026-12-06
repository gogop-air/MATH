// analyze.js — численно-символьный разбор функции
import { parse, derivative } from 'https://cdn.jsdelivr.net/npm/mathjs@13/+esm';

const X_MIN = -10, X_MAX = 10, STEPS = 2000;

const safe = (f, x) => {
  try {
    const y = f(x);
    return Number.isFinite(y) ? y : null;
  } catch { return null; }
};

export function analyze(rawExpr){
  let node = parse(rawExpr);
  // "y = ..." math.js считает присваиванием — берём само выражение
  if (node.isAssignmentNode) node = node.value;
  const f = x => node.evaluate({ x });

  // Символьные производные; если не вышли — численный fallback
  let df = null, d2f = null;
  try {
    const d1 = derivative(node, 'x').simplify();
    df = x => d1.evaluate({ x });
    try {
      const d2 = derivative(d1, 'x').simplify();
      d2f = x => d2.evaluate({ x });
    } catch {}
  } catch {}
  if (!df)  df  = x => (f(x + 1e-4) - f(x - 1e-4)) / 2e-4;              // f'
  if (!d2f) d2f = x => (f(x + 1e-3) - 2 * f(x) + f(x - 1e-3)) / 1e-6;   // f''

  const xs = [], ys = [];
  for (let i = 0; i <= STEPS; i++){
    const x = X_MIN + (X_MAX - X_MIN) * i / STEPS;
    xs.push(x); ys.push(safe(f, x));
  }

  const sec = [];
  sec.push(domenAndRanges(f));
  sec.push(parity(f));
  sec.push(periodicity(f));
  const zeros = zerosAndSigns(xs, ys, f, sec);
  const extrema = monotonicAndExtrema(xs, f, df, sec);
  convexity(xs, d2f, sec);
  const asym = asymptotes(xs, ys, f, sec);
  table(f, sec);

  return { title: `y = ${rawExpr}`, sections: sec, df, zeros, extrema, asym };
}

// ---------- Секции ----------

function domenAndRanges(f){
  const defined = [];
  let start = null;
  for (let i = 0; i <= STEPS; i++){
    const x = X_MIN + (X_MAX - X_MIN) * i / STEPS;
    const ok = safe(f, x) !== null;
    if (ok && start === null) start = x;
    if (!ok && start !== null){ defined.push([start, x]); start = null; }
  }
  if (start !== null) defined.push([start, X_MAX]);

  let domTxt;
  if (defined.length === 1 && defined[0][0] <= X_MIN && defined[0][1] >= X_MAX)
    domTxt = 'все числа ℝ (на видимой области разрывов не найдено)';
  else
    domTxt = defined.map(([a, b]) =>
      a <= X_MIN ? `x < ${b.toFixed(2)}` :
      b >= X_MAX ? `x > ${a.toFixed(2)}` :
      `${a.toFixed(2)} < x < ${b.toFixed(2)}`).join('; ');

  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= STEPS; i++){
    const y = safe(f, X_MIN + (X_MAX - X_MIN) * i / STEPS);
    if (y !== null && Math.abs(y) < 1e4){ if (y < lo) lo = y; if (y > hi) hi = y; }
  }
  const rangeTxt = (lo === Infinity) ? 'не определена' :
    `примерно от ${lo.toFixed(3)} до ${hi.toFixed(3)}`;

  return { name: 'Область определения и значений',
    body: `D(y): ${domTxt}<br>E(y): ${rangeTxt}` };
}

function parity(f){
  let even = 0, odd = 0, total = 0;
  for (let i = 1; i <= 400; i++){
    const x = 0.05 + 6 * i / 400;
    const a = safe(f, x), b = safe(f, -x);
    if (a === null || b === null) continue;
    total++;
    if (Math.abs(a - b) < 1e-6) even++;
    if (Math.abs(a + b) < 1e-6) odd++;
  }
  if (!total) return { name: 'Чётность', body: 'определить не удалось' };
  const body = even / total > 0.95 ? '<b>чётная</b> — график симметричен относительно оси Oy'
    : odd / total > 0.95 ? '<b>нечётная</b> — график симметричен относительно начала координат'
    : 'функция общего вида (ни чётная, ни нечётная)';
  return { name: 'Чётность / нечётность', body };
}

function periodicity(f){
  const candidates = [];
  for (let k = 1; k <= 24; k++) candidates.push(Math.PI * k / 6);
  for (const T of candidates){
    let ok = 0, total = 0;
    for (let i = 0; i <= 200; i++){
      const x = -5 + 10 * i / 200;
      const a = safe(f, x), b = safe(f, x + T);
      if (a === null || b === null) continue;
      total++;
      if (Math.abs(a - b) < 1e-6) ok++;
    }
    if (total > 100 && ok / total > 0.98)
      return { name: 'Периодичность', body: `<b>периодическая</b>, T ≈ ${T.toFixed(4)}` };
  }
  return { name: 'Периодичность', body: 'непериодическая' };
}

function zerosAndSigns(xs, ys, f, sec){
  const zeros = [];
  for (let i = 1; i < xs.length; i++){
    if (ys[i-1] === null || ys[i] === null) continue;
    if (ys[i-1] === 0) zeros.push(xs[i-1]);
    if (ys[i-1] * ys[i] < 0){
      let a = xs[i-1], b = xs[i];
      for (let k = 0; k < 50; k++){
        const m = (a + b) / 2, fm = safe(f, m);
        if (fm === null) break;
        if (safe(f, a) * fm <= 0) b = m; else a = m;
      }
      zeros.push((a + b) / 2);
    }
  }
  const uniq = zeros.filter((z, i, a) => i === 0 || Math.abs(z - a[i-1]) > 1e-4);

  const parts = [];
  let seg = [X_MIN];
  for (const p of uniq) seg.push(p), parts.push(seg), seg = [p];
  seg.push(X_MAX); parts.push(seg);

  const signTxt = parts.map(([a, b]) => {
    const m = (a + b) / 2, v = safe(f, m);
    if (v === null) return null;
    const l = a <= X_MIN ? '(−∞' : `[${a.toFixed(2)}`;
    const r = b >= X_MAX ? '+∞)' : `${b.toFixed(2)}]`;
    return `${l}; ${r} → y ${v > 0 ? '>' : '<'} 0`;
  }).filter(Boolean);

  sec.push({ name: 'Нули функции',
    body: uniq.length ? uniq.map(z => `x ≈ ${z.toFixed(4)}`).join(', ')
      : 'не найдены на видимой области' });
  sec.push({ name: 'Промежутки знакопостоянства', body: signTxt.join('<br>') || '—' });
  return uniq;
}

function monotonicAndExtrema(xs, f, df, sec){
  // Критические точки: ищем смену знака f' между последними НЕнулевыми пробами.
  // Это важно: если производная в узле сетки ровно 0 (как у x^4-2x^2-3 при x=0),
  // старое условие prev*cur < 0 пропускало экстремум.
  const crit = [];
  let lastSign = null, lastX = null;
  for (let i = 0; i < xs.length; i++){
    const d = safe(df, xs[i]);
    if (d === null) continue;
    const s = Math.sign(d);
    if (s === 0) continue; // точный ноль — знак определят соседние ненулевые точки
    if (lastSign !== null && s !== lastSign){
      let a = lastX, b = xs[i];
      for (let k = 0; k < 50; k++){
        const m = (a + b) / 2;
        const dm = safe(df, m);
        if (dm === null || dm === 0) break;
        if (Math.sign(dm) === lastSign) a = m; else b = m;
      }
      crit.push((a + b) / 2);
    }
    lastSign = s;
    lastX = xs[i];
  }
  const critU = crit.filter((c, i, a) => i === 0 || Math.abs(c - a[i-1]) > 1e-4);

  const mono = [];
  const pts = [X_MIN, ...critU, X_MAX];
  for (let i = 0; i < pts.length - 1; i++){
    const m = (pts[i] + pts[i+1]) / 2;
    const d = safe(df, m);
    if (d === null) continue;
    const l = i === 0 ? '(−∞' : `[${pts[i].toFixed(2)}`;
    const r = i === pts.length - 2 ? '+∞)' : `${pts[i+1].toFixed(2)}]`;
    mono.push(`${l}; ${r} — функция ${d > 0 ? 'возрастает ↑' : 'убывает ↓'}`);
  }

  const extrema = [];
  for (const c of critU){
    const fl = safe(df, c - 0.01), fr = safe(df, c + 0.01);
    // y берём из самой функции, а не из производной — иначе все точки лягут на ось
    const y = safe(f, c);
    if (fl === null || fr === null || y === null) continue;
    const type = (fl > 0 && fr < 0) ? 'max' : (fl < 0 && fr > 0) ? 'min' : null;
    if (type) extrema.push({ x: c, y, type });
  }

  sec.push({ name: 'Монотонность', body: mono.join('<br>') || 'постоянна или не определена' });
  sec.push({ name: 'Экстремумы',
    body: extrema.length
      ? extrema.map(e => `${e.type === 'max' ? '<b>максимум</b>' : '<b>минимум</b>'}: x ≈ ${e.x.toFixed(4)}, y ≈ ${e.y.toFixed(4)}`).join('<br>')
      : 'не найдены на видимой области' });
  return extrema;
}

function convexity(xs, d2f, sec){
  const pts = [];
  let prev = safe(d2f, xs[0]);
  for (let i = 1; i < xs.length; i++){
    const cur = safe(d2f, xs[i]);
    if (prev !== null && cur !== null && prev * cur < 0){
      let a = xs[i-1], b = xs[i];
      for (let k = 0; k < 40; k++){
        const m = (a + b) / 2, dm = safe(d2f, m);
        if (dm === null) break;
        if (safe(d2f, a) * dm <= 0) b = m; else a = m;
      }
      pts.push((a + b) / 2);
    }
    prev = cur;
  }
  const up = safe(d2f, -1) > 0, down = safe(d2f, 1) > 0;
  sec.push({ name: 'Выпуклость',
    body: `выпуклость вниз (∪): ${up ? 'да (слева)' : 'нет'}; выпуклость вверх (∩): ${down ? 'да (справа)' : 'нет'}` +
      (pts.length ? `<br>точки перегиба: x ≈ ${pts.map(p => p.toFixed(3)).join(', x ≈ ')}` : '') });
}

function asymptotes(xs, ys, f, sec){
  const v = [];
  let prev = ys[0];
  for (let i = 1; i < xs.length; i++){
    if (prev !== null && ys[i] === null) v.push(xs[i]);
    else if (prev === null && ys[i] !== null) v.push(xs[i-1]);
    prev = ys[i];
  }

  let hLine = null, slantLine = null;
  const k1 = safe(f, 1e4) / 1e4, k2 = safe(f, -1e4) / -1e4;
  if (k1 !== null && k2 !== null && Math.abs(k1) < 1e4){
    const b1 = safe(f, 1e4) - k1 * 1e4;
    if (Math.abs(k1) > 1e-9) slantLine = { k: k1, b: b1 };
    else hLine = b1;
  }

  const lines = [
    ...v.map(x => `вертикальная: x ≈ ${x.toFixed(3)}`),
    hLine !== null ? `горизонтальная: y ≈ ${hLine.toFixed(3)} (при x→+∞)` : null,
    slantLine ? `наклонная (при x→+∞): y ≈ ${slantLine.k.toFixed(4)}x + ${slantLine.b.toFixed(3)}` : null
  ].filter(Boolean);

  sec.push({ name: 'Асимптоты', body: lines.join('<br>') || 'на видимой области не найдены' });
  return { v, h: hLine, slant: slantLine };
}

function table(f, sec){
  const rows = [-3, -2, -1, -0.5, 0, 0.5, 1, 2, 3].map(x => {
    const y = safe(f, x);
    return `<tr><td>${x}</td><td>${y === null ? '—' : y.toFixed(3)}</td></tr>`;
  }).join('');
  sec.push({ name: 'Таблица значений',
    body: `<table class="vals"><tr><th>x</th><th>y</th></tr>${rows}</table>` });
}
