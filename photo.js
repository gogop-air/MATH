// photo.js — распознавание математической функции с фото
// Печатные формулы: Tesseract.js (движок и язык подгружаются с CDN один раз, дальше офлайн).
// Рукописные: слот под вашу нейронку — см. recognizeWithModel() и setCustomRecognizer().

import { parse } from 'https://cdn.jsdelivr.net/npm/mathjs@13/+esm';

/* =================== СЛОТ ДЛЯ ВАШЕЙ НЕЙРОНКИ ===================
   Когда обучите модель — замените/подключите здесь.
   Контракт: на вход — обработанный canvas (ч/б, белый фон),
             на выход — строка формулы ('2*sin(3*x)+1') или null.
   Пример (TensorFlow.js, модель обучена на данных математики):
     import * as tf from 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4/+esm';
     const model = await tf.loadLayersModel('./model/model.json');
     customRecognizer = (canvas) => {
       const t = tf.browser.fromPixels(canvas).resizeBilinear([64, 256]).expandDims(0);
       const out = model.predict(t); // ваши слои → вероятности символов
       // ... argmax по шагам времени, склейка символов в строку
       return 'x^2-4';
     };
   ============================================================= */
let customRecognizer = null;

export function setCustomRecognizer(fn){
  customRecognizer = typeof fn === 'function' ? fn : null;
}

async function recognizeWithModel(prep){
  if (customRecognizer){
    try { return (await customRecognizer(prep)) || null; } catch { return null; }
  }
  return null; // своей модели нет — работаем через Tesseract
}

/* =================== ДВИЖОК OCR =================== */

let _T = null, _worker = null;

export async function ensurePhotoLoaded(){
  if (!_T) _T = await import('https://cdn.jsdelivr.net/npm/tesseract.js@5/+esm');
  if (!_worker){
    _worker = await _T.createWorker('eng', 1, { logger: () => {} });
    // формула — это буквы, цифры и знаки, остальное только мешает
    await _worker.setParameters({
      tessedit_char_whitelist:
        'abcdefghijklmnopqrstuvwxyz0123456789+-*/^()=., '
    });
  }
  return _worker;
}

export async function recognizePhoto(source){
  const src = await toCanvas(source);
  const prep = preprocess(src);

  let text = await recognizeWithModel(prep);
  if (text == null){
    const worker = await ensurePhotoLoaded();
    const res = await worker.recognize(prep);
    text = (res && res.data && res.data.text) || '';
  }

  const expr = toFormula(text);
  return { raw: String(text || '').trim(), expr, ok: !!expr };
}

/* =================== ПРЕДОБРАБОТКА =================== */

async function toCanvas(source){
  if (source instanceof HTMLCanvasElement) return source;
  let img;
  if (source instanceof HTMLImageElement || source instanceof ImageBitmap){
    img = source;
  } else {
    img = await createImageBitmap(source); // File / Blob — фото с камеры или из галереи
  }
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').drawImage(img, 0, 0);
  return c;
}

function preprocess(src){
  // 1) масштаб: короткая сторона не меньше 800px — OCR любит крупные строки
  let k = 800 / Math.min(src.width, src.height);
  if (k > 3) k = 3;
  if (k < 1) k = 1;
  const w = Math.round(src.width * k), h = Math.round(src.height * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h);

  const d = ctx.getImageData(0, 0, w, h);
  const gray = new Uint8ClampedArray(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++){
    const g = (d.data[i*4]*0.299 + d.data[i*4+1]*0.587 + d.data[i*4+2]*0.114) | 0;
    gray[i] = g; hist[g]++;
  }

  // 2) порог Отсу — сама формула и фон отделяются автоматически
  const thr = otsu(hist, w * h);

  // 3) бинаризация; если текст светлее фона (фото экрана, тёмная тема) — инвертируем
  let dark = 0;
  for (let i = 0; i < w * h; i++) if (gray[i] < thr) dark++;
  const textDark = dark < w * h * 0.5;
  for (let i = 0; i < w * h; i++){
    const v = (gray[i] < thr) === textDark ? 255 : 0;
    d.data[i*4] = d.data[i*4+1] = d.data[i*4+2] = v;
    d.data[i*4+3] = 255;
  }
  ctx.putImageData(d, 0, 0);

  // 4) белая рамка — Tesseract лучше сегментирует строки с отступом
  const pad = 16;
  const out = document.createElement('canvas');
  out.width = w + pad * 2; out.height = h + pad * 2;
  const octx = out.getContext('2d');
  octx.fillStyle = '#fff';
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(c, pad, pad);
  return out;
}

function otsu(hist, total){
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let i = 0; i < 256; i++){
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best){ best = between; thr = i; }
  }
  return thr;
}

/* =================== ОЧИСТКА И ВАЛИДАЦИЯ =================== */

const SUP = { '⁰':'0','¹':'1','²':'2','³':'3','⁴':'4','⁵':'5','⁶':'6','⁷':'7','⁸':'8','⁹':'9' };

function cleanLine(line){
  let s = ' ' + line + ' ';
  // снести преамбулы вида «y =», «f(x)=», «игрек равно»
  s = s.replace(/(^|\s)(игрек|у|y|f)\s*(\(\s*x\s*\))?\s*(равно|=)\s*/i, ' ');

  // спецсимволы математики → синтаксис math.js
  s = s.replace(/[×·∗]/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, ch => '^' + SUP[ch])
    .replace(/√\s*\(([^()]*)\)/g, 'sqrt($1)')
    .replace(/√\s*([A-Za-z0-9.]+)/g, 'sqrt($1)')
    .replace(/π/g, 'pi')
    .replace(/\|([^|]+)\|/g, 'abs($1)');

  // типовые подмены OCR внутри чисел: O→0, I/l→1
  s = s.replace(/(\d)[OoОQ](\d)/g, '$10$2');
  s = s.replace(/(?<=\d)[OoОQ](?![a-zA-Z0-9])/g, '0');
  s = s.replace(/(?<!\d)[OoОQ](?=\d)/g, '0');
  s = s.replace(/(?<=\d)[lI](?![a-zA-Z0-9])/g, '1');
  s = s.replace(/[lI](?=\d)/g, '1');

  // остатки «=» и всё, что не похоже на формулу
  s = s.replace(/=/g, '');
  s = s.replace(/[^0-9a-z+\-*/^(). ]/gi, '');
  return s.trim();
}

function validFormula(e){
  if (!e) return false;
  // отсекаем мусор из шумов: одна цифра без x и без операций — не функция
  if (e.length < 2) return false;
  if (!/x/i.test(e) && !/[+\-*/^]/.test(e)) return false;
  try {
    const code = parse(e).compile();
    for (const x of [0.5, 1, 2, -1.5]){
      if (!Number.isFinite(code.evaluate({ x }))) return false;
    }
    return true;
  } catch { return false; }
}

export function toFormula(raw){
  if (!raw) return null;
  const cands = [];
  for (const line of String(raw).split(/\n+/)){
    const c = cleanLine(line);
    if (c) cands.push(c, c.replace(/\s+/g, ''));
  }
  const whole = cleanLine(String(raw).replace(/\n+/g, ' '));
  if (whole) cands.push(whole, whole.replace(/\s+/g, ''));
  for (const e of cands){
    if (validFormula(e)) return e;
  }
  return null;
}

/* =================== ПЛАШКА «ФОТО НЕ РАСПОЗНАНО» =================== */

export function showPhotoToast(){
  if (document.getElementById('photoToast')) return;
  const wrap = document.createElement('div');
  wrap.id = 'photoToast';
  wrap.style.cssText =
    'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;' +
    'background:rgba(0,0,0,.55);backdrop-filter:blur(3px)';
  const card = document.createElement('div');
  card.style.cssText =
    'background:#161b22;color:#dfe6f0;border:1px solid rgba(255,255,255,.15);border-radius:16px;' +
    'padding:22px 26px;max-width:320px;text-align:center;font:15px/1.45 system-ui,sans-serif;' +
    'box-shadow:0 12px 40px rgba(0,0,0,.5)';
  card.innerHTML =
    '<div style="font-size:34px">📷</div>' +
    '<b>Фото не распознано</b>' +
    '<p style="margin:8px 0 16px;opacity:.75">Не удалось прочитать формулу. ' +
    'Попробуйте ещё раз: крупнее, ровнее и контрастнее.</p>';
  const ok = document.createElement('button');
  ok.textContent = 'ОК';
  ok.style.cssText =
    'padding:8px 34px;border-radius:10px;border:none;background:#ffd83d;color:#101318;' +
    'font-weight:700;cursor:pointer;font-size:14px';
  ok.onclick = () => wrap.remove();
  card.appendChild(ok);
  wrap.appendChild(card);
  document.body.appendChild(wrap);
}

/* =================== КНОПКА И ЗАПУСК =================== */

export function initPhotoCapture({ onSuccess, onFail }){
  const addBtn = document.getElementById('add');
  if (!addBtn || !addBtn.parentElement) return;

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*'; // на телефоне откроется камера, на компе — файл
  input.style.display = 'none';

  const btn = document.createElement('button');
  btn.className = addBtn.className; // наследуем стиль кнопки «+» — CSS менять не нужно
  btn.textContent = '📷';
  btn.title = 'Распознать функцию с фото';
  btn.style.cursor = 'pointer';
  btn.onclick = () => input.click();

  addBtn.parentElement.insertBefore(input, addBtn);
  addBtn.parentElement.insertBefore(btn, addBtn);

  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = '⏳';
    try {
      const { expr } = await recognizePhoto(file);
      if (expr) onSuccess(expr);
      else (onFail || showPhotoToast)();
    } catch {
      (onFail || showPhotoToast)();
    }
    btn.disabled = false;
    btn.textContent = label;
  });
}