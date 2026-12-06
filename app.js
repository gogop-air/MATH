// app.js — NEON MATH: стопка слайдов (graph.js) + разбор (analyze.js) + чат быстрых ответов
import { compile } from 'https://cdn.jsdelivr.net/npm/mathjs@13/+esm';
import { analyze } from './analyze.js';
import { GraphStack } from './graph.js';
import { ensureLoaded, command, explain } from './agent.js';
import { initPhotoCapture, showPhotoToast } from './photo.js';

/* ---------- DOM ---------- */
const canvas     = document.getElementById('graph');
const badge      = document.getElementById('chatModel');
const chatLog    = document.getElementById('chatLog');
const input      = document.getElementById('chatInput');
const sendBtn    = document.getElementById('chatSend');
const chatCard   = document.getElementById('chat');
const agentBtn   = document.getElementById('agentBtn');

const panelBody  = document.getElementById('panelBody');
const slideTitle = document.getElementById('slideTitle');
const slideLabel = document.getElementById('slideLabel');
const slideExpr  = document.getElementById('slideExpr');
const dots       = document.getElementById('dots');
const prevBtn    = document.getElementById('prev');
const nextBtn    = document.getElementById('next');
const addBtn     = document.getElementById('add');
const analyzeBtn = document.getElementById('analyze');
const addDialog  = document.getElementById('addDialog');
const exprInput  = document.getElementById('exprInput');
const addOk      = document.getElementById('addOk');
const addCancel  = document.getElementById('addCancel');
const statusEl   = document.getElementById('status');

/* ---------- Состояние ---------- */
const MAX_FNS = 4; // четыре функции, у каждой 4 слайда
const COLORS = ['yellow', 'cyan', 'magenta', 'orange'];
const CSS_COLOR = { yellow:'#ffd83d', cyan:'#53d7e8', magenta:'#e06ac8', orange:'#ff9f1c' };

const state = { fns: [], results: [], colors: [], slideIdx: 0 };
let slides = [];

const stack = new GraphStack(canvas);

const callState = () => {
  const s = slides[state.slideIdx];
  return { fns: state.fns, active: (s ? s.fnIdx : 0) + 1 };
};

/* ---------- Стопка слайдов: функция / производная / экстремумы / асимптоты ---------- */
function buildSlides(){
  slides = [];
  state.fns.forEach((expr, fi) => {
    const r = state.results[fi];
    const color = CSS_COLOR[state.colors[fi]] ?? '#ffd83d';
    const c = compile(expr);
    const f = x => { try { const y = c.evaluate({ x }); return Number.isFinite(y) ? y : NaN; } catch { return NaN; } };
    slides.push({ type: 'function',   f, color, fnIdx: fi });
    slides.push({ type: 'derivative', df: r.df,     fnIdx: fi });
    slides.push({ type: 'extrema',    f, color, extrema: r.extrema, fnIdx: fi });
    slides.push({ type: 'asymptotes', f, color, asym: r.asym, fnIdx: fi });
  });
  stack.setSlides(slides);
}

function slideLabelOf(s){
  if (s.type === 'function')   return 'График функции';
  if (s.type === 'derivative') return 'Производная у';
  if (s.type === 'extrema')    return 'Экстремумы';
  const a = s.asym;
  const has = a && ((Array.isArray(a.v) && a.v.length) ||
    (a.h !== null && a.h !== undefined && Number.isFinite(a.h)) || a.slant);
  return has ? 'Асимптоты' : 'Асимптоты (нет)';
}

function setSlide(i){
  if (!slides.length){ state.slideIdx = 0; stack.setIndex(0); renderChrome(); return; }
  state.slideIdx = Math.max(0, Math.min(slides.length - 1, i));
  stack.setIndex(state.slideIdx); // первый показ — анимация, дальше статичный кадр (это в graph.js)
  renderChrome();
}

/* ---------- Оформление слайда и панель разбора ---------- */
function renderChrome(){
  if (!slides.length){
    if (slideTitle) slideTitle.textContent = 'стопка графиков';
    if (slideLabel) slideLabel.textContent = '—';
    if (slideExpr)  slideExpr.textContent = '—';
    renderDots();
    renderPanel();
    return;
  }
  const s = slides[state.slideIdx];
  const label = slideLabelOf(s);
  const expr = state.fns[s.fnIdx];
  if (slideTitle) slideTitle.textContent = `график ${state.slideIdx + 1} из ${slides.length} — задача №${s.fnIdx + 1} (${label})`;
  if (slideLabel) slideLabel.textContent = label;
  if (slideExpr)  slideExpr.textContent = expr;
  renderDots();
  renderPanel();
}

function renderDots(){
  if (!dots) return;
  dots.innerHTML = '';
  slides.forEach((_, i) => {
    const d = document.createElement('span');
    d.className = 'dot' + (i === state.slideIdx ? ' active' : '');
    d.onclick = () => setSlide(i);
    dots.appendChild(d);
  });
}

// секции analyze.js содержат HTML (<b>, <br>) — превращаем в читаемый текст для чата
const plain = html => String(html).replace(/<br\s*\/?>/gi, '; ').replace(/<[^>]+>/g, '').trim();

function analysisTextOf(fi){
  const r = state.results[fi];
  if (!r) return '';
  return [`Общее: y = ${state.fns[fi]}`,
    ...r.sections.map(s => `${s.name}: ${plain(s.body)}`)].join('\n');
}

function renderPanel(){
  if (!panelBody) return;
  panelBody.innerHTML = '';
  if (!state.fns.length){
    panelBody.innerHTML = '<div class="empty-hint">Добавьте функцию «+» — здесь появится её разбор</div>';
    return;
  }
  const idx = slides[state.slideIdx] ? slides[state.slideIdx].fnIdx : 0;
  const r = state.results[idx];
  for (const sec of r.sections){
    const p = document.createElement('p');
    p.innerHTML = `<b>${sec.name}</b><br>${sec.body}`;
    panelBody.appendChild(p);
  }
}

/* ---------- Применение команд ---------- */
const TOPIC_NAMES = {
  general: 'Общее', zeros: 'Нули функции', extrema: 'Экстремумы',
  monotonic: 'Монотонность', asymptotes: 'Асимптоты', parity: 'Чётность / нечётность',
  domain: 'Область определения и значений', convexity: 'Выпуклость', period: 'Периодичность'
};

function applyCmd(cmd, silent = false){
  if (!cmd || typeof cmd.action !== 'string') return 'Команда не распознана.';
  const clampIdx = i => Math.max(1, Math.min(state.fns.length, Math.round(Number(i)) || 1));
  let reply = '';

  switch (cmd.action){
    case 'add_function': {
      const e = String(cmd.expr ?? '').trim();
      if (!e) { reply = 'Формула пустая.'; break; }
      if (state.fns.length >= MAX_FNS){ reply = `Максимум ${MAX_FNS} графиков — сначала удали какой-нибудь.`; break; }
      try { compile(e); } catch { reply = `Формулу «${e}» не понял. Пример: 2*sin(3*x)+1`; break; }
      try {
        state.fns.push(e);
        state.colors.push(COLORS[(state.fns.length - 1) % COLORS.length]);
        state.results.push(analyze(e));
        buildSlides();
        setSlide((state.fns.length - 1) * 4); // прыгаем на первый слайд новой функции
        reply = `Добавил: y = ${e} — 4 слайда: функция, производная, экстремумы, асимптоты.`;
      } catch (err) {
        state.fns.pop(); state.colors.pop(); state.results.pop();
        reply = `Формулу «${e}» не понял. Пример: 2*sin(3*x)+1`;
      }
      break;
    }
    case 'select': {
      const i = clampIdx(cmd.index);
      if (i > state.fns.length){ reply = 'Такой функции нет.'; break; }
      setSlide((i - 1) * 4);
      reply = `Активна задача №${i}: y = ${state.fns[i - 1]}`;
      break;
    }
    case 'delete': {
      if (!state.fns.length){ reply = 'Удалять нечего — список функций пуст.'; break; }
      const i = clampIdx(cmd.index);
      if (i > state.fns.length){ reply = 'Такой функции нет.'; break; }
      const [gone] = state.fns.splice(i - 1, 1);
      state.colors.splice(i - 1, 1);
      state.results.splice(i - 1, 1);
      buildSlides();
      setSlide(Math.min(state.slideIdx, Math.max(slides.length - 1, 0)));
      reply = state.fns.length ? `Удалил y = ${gone}` : 'Удалил последнюю функцию — стопка пуста. Скажи «добавь синус».';
      break;
    }
    case 'clear_all': {
      if (!state.fns.length){ reply = 'Очищать нечего — список функций пуст.'; break; }
      const n = state.fns.length;
      state.fns = [];
      state.colors = [];
      state.results = [];
      state.slideIdx = 0;
      stack.clear();              // graph.js чистит canvas — никакого кадра-призрака
      renderChrome();             // шапка, точки, панель — в пустое состояние
      reply = `Удалил все ${n} ${n === 1 ? 'функцию' : n < 5 ? 'функции' : 'функций'} — стопка пуста. Скажи «добавь синус».`;
      break;
    }
    case 'set_color': {
      const i = clampIdx(cmd.index);
      if (i > state.fns.length){ reply = 'Такой функции нет.'; break; }
      const c = COLORS.includes(cmd.color) ? cmd.color : 'cyan';
      state.colors[i - 1] = c;
      buildSlides();
      stack.setIndex(state.slideIdx); // перерисовать текущий слайд новым цветом, без анимации
      reply = `Покрасил задачу №${i} в ${c}`;
      break;
    }
    case 'analyze': {
      const i = clampIdx(cmd.index);
      setSlide((i - 1) * 4);
      reply = analysisTextOf(i - 1) || 'Сначала добавь функцию.';
      break;
    }
    case 'explain': {
      if (!state.fns.length){ reply = 'Сначала добавь функцию — скажи «добавь синус».'; break; }
      const s = slides[state.slideIdx];
      const fi = s ? s.fnIdx : 0;
      if (slideLabel) slideLabel.textContent = TOPIC_NAMES[cmd.topic] ?? 'Общее';
      reply = explain(TOPIC_NAMES[cmd.topic] ?? 'Общее', state.fns[fi], analysisTextOf(fi));
      break;
    }
    case 'chat':
      reply = cmd.text ?? 'Хм, пусто.';
      break;
    default:
      reply = 'Не понял команду.';
  }
  if (!silent && chatLog) addMsg('bot', reply);
  return reply;
}

/* ---------- Чат ---------- */
function addMsg(kind, text){
  if (!chatLog) return null;
  const div = document.createElement('div');
  div.className = `msg ${kind}`;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
  return div;
}

const chatStyle = document.createElement('style');
chatStyle.textContent = `
  #chatLog{display:flex;flex-direction:column;gap:10px;overflow-y:auto;padding:8px;max-height:320px}
  .msg{max-width:78%;padding:9px 13px;border-radius:14px;line-height:1.45;white-space:pre-wrap;word-break:break-word}
  .msg.user{align-self:flex-end;background:#2f4536;color:#eaf2ec;border-bottom-right-radius:4px}
  .msg.bot{align-self:flex-start;background:#1c222b;color:#e6ecf3;border-bottom-left-radius:4px}
`;
document.head.appendChild(chatStyle);

async function onSend(){
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  addMsg('user', text);
  const bubble = addMsg('bot', '…думаю…');
  if (sendBtn) sendBtn.disabled = true;
  try {
    const { cmd } = await command(text, callState());
    bubble.textContent = applyCmd(cmd, true);
    chatLog.scrollTop = chatLog.scrollHeight;
  } catch (e) {
    console.warn('app:', e);
    bubble.textContent = 'Что-то сломалось: ' + (e?.message ?? e);
  }
  if (sendBtn) sendBtn.disabled = false;
  input.focus();
}

input?.addEventListener('keydown', e => { if (e.key === 'Enter') onSend(); });
sendBtn?.addEventListener('click', onSend);

/* ---------- Тулбар и диалоги ---------- */
addBtn?.addEventListener('click', () => {
  addDialog?.classList.toggle('hidden');
  exprInput?.focus();
});
addCancel?.addEventListener('click', () => addDialog?.classList.add('hidden'));
exprInput?.addEventListener('keydown', e => { if (e.key === 'Enter') addOk?.click(); });
addOk?.addEventListener('click', () => {
  const e = exprInput.value.trim();
  if (!e) return;
  const reply = applyCmd({ action: 'add_function', expr: e }, true);
  if (statusEl) statusEl.textContent = reply;
  exprInput.value = '';
  addDialog?.classList.add('hidden');
});
analyzeBtn?.addEventListener('click', () => {
  if (!state.fns.length){
    if (statusEl) statusEl.textContent = 'Сначала добавь функцию — «+».';
    return;
  }
  renderPanel();
  panelBody?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
prevBtn?.addEventListener('click', () => setSlide(state.slideIdx - 1));
nextBtn?.addEventListener('click', () => setSlide(state.slideIdx + 1));

// кнопка агента просто открывает чат
agentBtn?.addEventListener('click', () => {
  chatCard?.classList.toggle('hidden');
  input?.focus();
});

/* ---------- Бейдж ---------- */
async function loadModel(){
  if (badge) badge.textContent = 'быстрые ответы'; // качать больше нечего
}

/* ---------- Фото → график → разбор ---------- */
initPhotoCapture({
  onSuccess(expr){
    applyCmd({ action: 'add_function', expr });                // график строится сразу
    applyCmd({ action: 'analyze', index: state.fns.length });  // объяснение уходит в чат и панель
  },
  onFail(){
    showPhotoToast(); // плашка «Фото не распознано», единственная кнопка «ОК»
  }
});

/* ---------- Старт ---------- */
renderChrome();
loadModel();
