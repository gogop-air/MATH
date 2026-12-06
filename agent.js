// agent.js — быстрые ответы: знакомые фразы разбираются локально, <1 мс, без нейронки
import { compile } from 'https://cdn.jsdelivr.net/npm/mathjs@13/+esm';

// ---- Словарь функций: как зовём → формула → ключ для поиска в списке ----
const NAMED = [
  { re: /синус/i,             expr: 'sin(x)',      key: 'sin('  },
  { re: /косинус/i,           expr: 'cos(x)',      key: 'cos('  },
  { re: /тангенс/i,           expr: 'tan(x)',      key: 'tan('  },
  { re: /парабол/i,           expr: 'x^2-4',       key: 'x^2'   },
  { re: /кубич/i,             expr: 'x^3-3*x',     key: 'x^3'   },
  { re: /гипербол/i,          expr: '1/x',         key: '1/x'   },
  { re: /корень|корн/i,       expr: 'sqrt(x)',     key: 'sqrt(' },
  { re: /экспонент/i,         expr: 'exp(x)',      key: 'exp('  },
  { re: /логарифм/i,          expr: 'ln(x)',       key: 'ln('   },
  { re: /модул/i,             expr: 'abs(x^2-4)',  key: 'abs('  },
  { re: /прям(ая|ую|ой)/i,    expr: 'x',           key: 'x'     }
];

const COLOR_WORDS = [
  [/циан|голуб|син(ий|юю)/, 'cyan'],
  [/маджент|розов|пурпур/,  'magenta'],
  [/лайм|зел[её]н/,         'lime'],
  [/ж[ёе]лт/,               'yellow'],
  [/оранж|рыж/,             'orange']
];

function exprWorks(e){
  try {
    const c = compile(e);
    for (const x of [0.5, 1, 2, -1.5]){
      const y = c.evaluate({ x });
      if (!Number.isFinite(y)) return false;
    }
    return true;
  } catch { return false; }
}

const rr = (a, b) => Math.round(a + Math.random() * (b - a));
const signed = n => n < 0 ? `(${n})` : `${n}`;

function randomPretty(){
  const kind = rr(0, 5);
  switch (kind){
    case 0: return `${rr(1, 3)}*sin(${rr(1, 4)}*x)*exp(-abs(x)/${rr(2, 5)})`;
    case 1: {
      const [r1, r2, r3] = [rr(-4, 4), rr(-4, 4), rr(-4, 4)];
      return `(x${r1 ? signed(-r1) : ''})*(x${r2 ? signed(-r2) : ''})*(x${r3 ? signed(-r3) : ''})/4`;
    }
    case 2: return `(${rr(1, 4)}*sin(${rr(1, 3)}*x)+${rr(1, 3)}*cos(${rr(2, 5)}*x))/2`;
    case 3: {
      const k = rr(-3, 3), a = rr(-2, 2);
      const shift = k === 0 ? '' : (k > 0 ? `-${k}` : `+${-k}`);
      return `exp(-(x${shift})^2/${rr(2, 6)})+${a}*x/3`;
    }
    case 4: return `(x^2-${rr(1, 9)})/(x^2+${rr(1, 6)})`;
    default: return `sin(${rr(2, 6)}*x)/(${rr(1, 4)}+x^2)`;
  }
}

export async function ensureLoaded(){ /* нейронка отключена — качать больше нечего */ }

export async function command(userText, state){
  // Быстрый путь: словарь — мгновенно и офлайн
  const local = parsePhrase(userText, state);
  if (local) return { reply: 'локальный разбор', cmd: local };

  // Умный путь отключён: нейронки больше нет
  return { reply: '', cmd: { action: 'chat',
    text: 'Не понял фразу. Скажи «что ты умеешь» — покажу список команд.' } };
}

// ---- Локальный разборчик знакомых фраз ----
function parsePhrase(text, state){
  const t = text.toLowerCase().replace(/ё/g, 'е').trim();

  if (!t) return { action: 'chat', text: 'Скажи что-нибудь — добавлю функцию, покрашу, объясню 🙂' };

  if (looksLikeFormula(t)){
    const e = cleanFormula(text);
    if (e && exprWorks(e)) return { action: 'add_function', expr: e };
    return { action: 'chat', text: 'Формулу не понял. Пример: 2*sin(3*x)+1 или x^3-3*x' };
  }

  const have = new Set(state.fns.map(norm));
  const wantsAdd = /добав|нарис|построй|начерт|хочу|давай|дай|нов(ая|ый|ую)|друг(ой|ая|ое)|еще/.test(t);
  const wantsDelete = /удал|убер|сотр|стир|очист|сброс/.test(t);
  const wantsColor = /крас|цвет|покрас/.test(t);
  const wantsShow = /показ|переключ|откр|верн/.test(t);
  const wantsExplain = /объясн|что такое|расскажи|почему|как видим/.test(t);

  if (wantsAdd){
    const freq = t.match(/частот\w*\s*(\d+(?:[.,]\d+)?)/);
    const amp  = t.match(/амплитуд\w*\s*(\d+(?:[.,]\d+)?)/);
    for (const n of NAMED){
      if (n.re.test(t)){
        let e = n.expr;
        if (freq && ['sin(x)', 'cos(x)', 'tan(x)'].includes(e))
          e = e.replace('x', num(freq[1]) + '*x');
        if (amp && (e === 'sin(x)' || e === 'cos(x)')) e = num(amp[1]) + '*' + e;
        return { action: 'add_function', expr: e };
      }
    }
    if (/красив|люб|случайн|друг|еще|нов|что нибудь|что-нибудь/.test(t)){
      for (let i = 0; i < 12; i++){
        const e = randomPretty();
        if (!have.has(norm(e)) && exprWorks(e)) return { action: 'add_function', expr: e };
      }
      const e = randomPretty() + `*${rr(2, 5)}`;
      return { action: 'add_function', expr: exprWorks(e) ? e : 'sin(x)+cos(2*x)' };
    }
  }

  if (wantsColor){
    const c = COLOR_WORDS.find(([re]) => re.test(t));
    if (c) return { action: 'set_color', index: namedIndex(t, state) ?? 0, color: c[1] };
    return { action: 'chat', text: 'Цвета: жёлтый, циан, маджента (розовый), оранжевый.' };
  }

  if (wantsDelete){
    // «удали все», «очисти всё», «сотри все графики» — полная очистка
    if (/все|всех/.test(t) || /очист|сброс/.test(t))
      return { action: 'clear_all' };
    const i = namedIndex(t, state) ?? wordsToNum(t);
    if (i) return { action: 'delete', index: i };
    if (state.fns.length === 1) return { action: 'delete', index: 1 };
    return { action: 'chat', text: 'Какую удалить? Скажи «первую», «вторую» или название — синус, парабола, косинус... Или скажи «удали все».' };
  }
  if (wantsShow || wordsToNum(t)){
    const i = namedIndex(t, state) ?? wordsToNum(t);
    if (i) return { action: 'select', index: i };
  }

  if (wantsExplain){
    const topic =
      /экстрем/.test(t) ? 'extrema' :
      /нул/.test(t) ? 'zeros' :
      /возраст|убыв|монотон/.test(t) ? 'monotonic' :
      /асимптот/.test(t) ? 'asymptotes' :
      /четн/.test(t) ? 'parity' :
      /область|определ/.test(t) ? 'domain' :
      /перегиб|выпукл/.test(t) ? 'convexity' :
      /период/.test(t) ? 'period' : 'general';
    return { action: 'explain', index: namedIndex(t, state) ?? 0, topic };
  }

  if (/привет|здравств|ку\b|хай/.test(t))
    return { action: 'chat', text: 'Привет! Скажи «добавь параболу», «нарисуй красивую», «удали первую» или «объясни экстремумы».' };
  if (/что ты умеешь|помощь|help|команд/.test(t))
    return { action: 'chat', text: 'Умею: добавлять функции (названием или формулой текстом: x^2-3), красить (жёлтый, циан, маджента, оранжевый), показывать/удалять по номеру или названию, удалять всё сразу («удали все», «очисти всё»), объяснять разбор. Максимум 4 графика, у каждого — 4 слайда: график, производная, экстремумы, асимптоты.' };
  if (/спасиб|благодар/.test(t))
    return { action: 'chat', text: 'Всегда пожалуйста 🙂' };

  return null;
}

// ---- Помощники ----

function looksLikeFormula(t){
  if (/[а-я]/.test(t)){
    const stripped = t.replace(/игрек|у равно|равно|у=|y=/g, '');
    if (/[а-я]/.test(stripped)) return false;
  }
  return /[a-z]/.test(t) || /[\^+*/-]/.test(t);
}

function cleanFormula(s){
  return String(s)
    .replace(/^(игрек|y|f\s*\(\s*x\s*\)|f)\s*(равно|знак равно)?\s*=?\s*/i, '')
    .replace(/равно/gi, '=')
    .replace(/,/g, '.')
    .replace(/\s+/g, '')
    .trim();
}

const num = s => String(s).replace(',', '.');
const norm = s => String(s).toLowerCase().replace(/\s+/g, '');

function namedIndex(t, state){
  for (const n of NAMED){
    if (n.re.test(t)){
      const i = state.fns.findIndex(f => norm(f).includes(n.key));
      if (i >= 0) return i + 1;
    }
  }
  return null;
}

function wordsToNum(t){
  const m = t.match(/(\d+)|перв\w*|втор\w*|трет\w*|четверт\w*|пят\w*/);
  if (!m) return null;
  if (/^\d+$/.test(m[0])) return Number(m[0]);
  const words = ['перв', 'втор', 'трет', 'четверт', 'пят'];
  return words.findIndex(w => m[0].startsWith(w)) + 1;
}

// ---- Человекочитаемое объяснение по теме (используется app.js) ----
const TOPIC_HINTS = {
  'Общее': 'Общий вид функции и её главные свойства по порядку.',
  'Нули функции': 'Точки, где график пересекает ось Ox — там y = 0.',
  'Экстремумы': 'Максимумы и минимумы — вершины и впадины графика. Ищутся там, где производная меняет знак.',
  'Монотонность': 'Где функция растёт, а где убывает — по знаку производной.',
  'Асимптоты': 'Прямые, к которым график прижимается, но не пересекает: вертикальные, горизонтальные, наклонные.',
  'Чётность / нечётность': 'Чётная — симметрична относительно оси Oy, нечётная — относительно начала координат.',
  'Область определения и значений': 'Какие x допустимы и какие y получаются на выходе.',
  'Выпуклость': 'Куда выгнут график — вверх или вниз, по второй производной.',
  'Периодичность': 'Повторяется ли график через равные промежутки по x.'
};

export function explain(topic, expr, analysis){
  const hint = TOPIC_HINTS[topic] ?? '';
  return [hint, analysis].filter(Boolean).join('\n\n');
}
