// graph.js — рендер стопки слайдов: функция / производная / экстремумы / асимптоты
// + зум колесом, пинч двумя пальцами, перетаскивание
// Масштаб по Y у каждого слайда СВОЙ и стабильный: зум двигает обе оси одинаково,
// поэтому при отдалении кривая уменьшается, а не растягивается на весь экран.
const N = 420;       // точек на кривую
const X0 = -8, X1 = 8; // стартовая видимая область по X
const ANIM_MS = 2200; // длительность анимации отрисовки — крутить здесь
const MIN_SPAN = 0.2, MAX_SPAN = 500; // пределы зума

const easeOutCubic = t => 1 - Math.pow(1 - t, 3);

const niceStep = raw => {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
};
const fmtTick = v => Math.abs(v) >= 1000 ? v.toExponential(0) : String(+v.toFixed(2));

export class GraphStack {
  constructor(canvas){
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.slides = [];
    this.index = -1;
    this.anim = null;
    // видимая область по X — общая для всех слайдов
    this.view = { x0: X0, x1: X1 };
    this.pointers = new Map();
    this.pinchDist = null;
    this._bind();
    this.resize();
    if (window.ResizeObserver){
  new ResizeObserver(() => this.resize()).observe(canvas.parentElement ?? canvas);
}

  }

  _bind(){
    window.addEventListener('resize', () => this.resize());

    // зум колесом — вокруг точки под курсором
    this.canvas.addEventListener('wheel', e => {
      e.preventDefault();
      this._zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1 / 1.15 : 1.15);
    }, { passive: false });

    this.canvas.addEventListener('pointerdown', e => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.canvas.setPointerCapture(e.pointerId);
      if (this.pointers.size === 2){
        const [a, b] = [...this.pointers.values()];
        this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      }
    });

    this.canvas.addEventListener('pointermove', e => {
      if (!this.pointers.has(e.pointerId)) return;
      const prev = this.pointers.get(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.pointers.size === 2){
        // пинч: зум вокруг середины между пальцами
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        if (this.pinchDist) this._zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, this.pinchDist / d);
        this.pinchDist = d;
        return;
      }

      // перетаскивание одним пальцем или мышью — сразу по обеим осям
      const s = this.slides[this.index];
      if (!s) return;
      const r = this.canvas.getBoundingClientRect();
      const v = this._getView(s);
      const dx = (e.clientX - prev.x) / r.width  * (this.view.x1 - this.view.x0);
      const dy = (e.clientY - prev.y) / r.height * (v.y1 - v.y0);
      this.view.x0 -= dx;
      this.view.x1 -= dx;
      v.y0 += dy;   // палец вниз — содержимое уезжает вниз (камера уходит вверх)
      v.y1 += dy;
      this.draw(); // статичный кадр, анимацию не трогаем
    });

    const drop = e => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = null;
    };
    this.canvas.addEventListener('pointerup', drop);
    this.canvas.addEventListener('pointercancel', drop);
  }

  _zoomAt(clientX, clientY, k){
    const s = this.slides[this.index];
    if (!s) return;
    const r = this.canvas.getBoundingClientRect();
    const mx = clientX - r.left;
    const my = clientY - r.top;
    const v = this._getView(s);

    const spanX = this.view.x1 - this.view.x0;
    const spanY = v.y1 - v.y0;
    // мировые координаты точки под курсором — вокруг неё зумим
    const xAt = this.view.x0 + (mx / r.width) * spanX;
    const yAt = v.y1 - (my / r.height) * spanY;

    let x0 = xAt - (xAt - this.view.x0) * k;
    let x1 = xAt + (this.view.x1 - xAt) * k;
    let y0 = yAt - (yAt - v.y0) * k;
    let y1 = yAt + (v.y1 - yAt) * k;

    // пределы зума: если по X вышли за границы — сжимаем ОБЕ оси одним коэффициентом
    let sx = x1 - x0, sy = y1 - y0;
    const corr = sx < MIN_SPAN ? MIN_SPAN / sx : sx > MAX_SPAN ? MAX_SPAN / sx : 1;
    if (corr !== 1){
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      sx *= corr; sy *= corr;
      x0 = cx - sx / 2; x1 = cx + sx / 2;
      y0 = cy - sy / 2; y1 = cy + sy / 2;
    }

    this.view = { x0, x1 };
    v.y0 = y0; v.y1 = y1;
    this.draw(); // статичный кадр
  }

  resize(){
  const c = this.canvas;
  let r = c.getBoundingClientRect();
  if (!r.width || !r.height){
    const p = c.parentElement;
    if (p) r = p.getBoundingClientRect();
  }
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(r.width), h = Math.round(r.height);
  if (w < 2 || h < 2) return;           // canvas ещё не в лэйауте — не рисуем мусор
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  this.w = w; this.h = h;
  this.draw();
}


  setSlides(slides){ this.slides = slides; }

  // Анимация проигрывается при КАЖДОМ показе слайда.
  // Пустой индекс (всё удалено) — обязательно чистим canvas, без кадра-призрака.
  setIndex(i){
    this.index = i;
    const s = this.slides[i];
    if (!s){ this.anim = null; this.draw(); return; }
    this.anim = { t0: performance.now(), dur: ANIM_MS };
    this.tick();
  }

  // Полная очистка стопки
  clear(){
    this.slides = [];
    this.index = -1;
    this.anim = null;
    this.draw();
  }

  tick(){
    if (!this.anim) return;
    const t = (performance.now() - this.anim.t0) / this.anim.dur;
    if (t >= 1){ this.anim = null; this.draw(); return; }
    this.draw(easeOutCubic(t));
    requestAnimationFrame(() => this.tick());
  }

  // Стартовая подгонка Y по видимой области — вызывается ОДИН раз на слайд.
  // Дальше этот диапазон живёт своей жизнью: его двигают только зум и перетаскивание.
  fitY(g, s = null){
    let lo = -8, hi = 8;
    const ys = [];
    if (g){
      for (let i = 0; i <= N; i++){
        const x = this.view.x0 + (this.view.x1 - this.view.x0) * i / N;
        let y; try { y = g(x); } catch { continue; }
        if (Number.isFinite(y) && Math.abs(y) < 1e4) ys.push(y);
      }
    }
    if (ys.length > 20){
      ys.sort((a, b) => a - b);
      lo = Math.min(ys[Math.floor(ys.length * 0.02)], -1);
      hi = Math.max(ys[Math.ceil(ys.length * 0.98)], 1);
    }
    // асимптоты сразу в кадре: расширяем под них стартовый диапазон
    if (s && s.type === 'asymptotes' && s.asym){
      const vals = [];
      if (s.asym.h !== null && Number.isFinite(s.asym.h)) vals.push(s.asym.h);
      if (s.asym.slant){
        vals.push(s.asym.slant.k * this.view.x0 + s.asym.slant.b,
                  s.asym.slant.k * this.view.x1 + s.asym.slant.b);
      }
      for (const v of vals){
        if (Number.isFinite(v) && Math.abs(v) < Math.abs(hi) * 3 + 100){
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
      }
    }
    const pad = (hi - lo) * 0.12;
    return { lo: lo - pad, hi: hi + pad };
  }

  // Диапазон Y слайда: лениво создаём при первом обращении и дальше держим стабильным
  _getView(s){
    if (!s._view){
      const main = s.type === 'derivative' ? s.df : s.f;
      const yr = this.fitY(main, s);
      s._view = { y0: yr.lo, y1: yr.hi };
    }
    return s._view;
  }

  X(x){ return (x - this.view.x0) / (this.view.x1 - this.view.x0) * this.w; }
  Y(y, v){ return this.h - (y - v.y0) / (v.y1 - v.y0) * this.h; }

  draw(progress = 1){
    const { ctx, w, h } = this;
    const s = this.slides[this.index];
    ctx.clearRect(0, 0, w, h);
    if (!s) return;

    const yr = this._getView(s);

    // Сетка по X — шаг под текущий зум
    const spanX = this.view.x1 - this.view.x0;
    const stepX = niceStep(spanX / 8);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    for (let gx = Math.ceil(this.view.x0 / stepX) * stepX; gx <= this.view.x1; gx += stepX){
      ctx.beginPath(); ctx.moveTo(this.X(gx), 0); ctx.lineTo(this.X(gx), h); ctx.stroke();
    }
    // Сетка по Y
    const stepY = niceStep((yr.y1 - yr.y0) / 8);
    for (let gy = Math.ceil(yr.y0 / stepY) * stepY; gy < yr.y1; gy += stepY){
      const yy = this.Y(gy, yr);
      ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(w, yy); ctx.stroke();
    }

    // Оси
    ctx.strokeStyle = 'rgba(223,230,240,0.35)';
    ctx.lineWidth = 1.2;
    const axY = yr.y0 < 0 && yr.y1 > 0 ? this.Y(0, yr) : null;
    const axX = this.view.x0 < 0 && this.view.x1 > 0 ? this.X(0) : null;
    if (axY !== null){
      ctx.beginPath(); ctx.moveTo(0, axY); ctx.lineTo(w, axY); ctx.stroke();
    }
    if (axX !== null){
      ctx.beginPath(); ctx.moveTo(axX, 0); ctx.lineTo(axX, h); ctx.stroke();
    }

    // Подписи делений — под текущий масштаб
    ctx.fillStyle = 'rgba(160,175,195,0.7)';
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const ly = axY !== null ? Math.min(h - 4, Math.max(12, axY + 14)) : h - 4;
    for (let gx = Math.ceil(this.view.x0 / stepX) * stepX; gx <= this.view.x1; gx += stepX){
      if (Math.abs(gx) < stepX * 1e-6) continue;
      ctx.fillText(fmtTick(gx), this.X(gx), ly);
    }
    ctx.textAlign = 'right';
    const lx = axX !== null ? Math.min(w - 4, Math.max(24, axX - 5)) : w - 4;
    for (let gy = Math.ceil(yr.y0 / stepY) * stepY; gy <= yr.y1; gy += stepY){
      if (Math.abs(gy) < stepY * 1e-6) continue;
      ctx.fillText(fmtTick(gy), lx, this.Y(gy, yr) + 4);
    }

    switch (s.type){
      case 'function':
        this.plotCurve(s.f, yr, s.color, progress);
        break;
      case 'derivative':
        this.plotCurve(s.df, yr, '#53d7e8', progress);
        break;
      case 'extrema':
        this.plotCurve(s.f, yr, s.color, progress);
        if (s.extrema) this.drawExtrema(yr, s.extrema, progress);
        break;
      case 'asymptotes':
        this.plotCurve(s.f, yr, s.color, progress);
        if (s.asym) this.drawAsymptotes(yr, s.asym, progress);
        break;
    }
  }

  plotCurve(g, yr, color, progress){
    const { ctx } = this;
    if (!g) return;
    const limit = Math.max(2, Math.floor(N * progress));
    ctx.save();
    ctx.lineWidth = 2.6;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.strokeStyle = color;
    let started = false, prevY = null;
    ctx.beginPath();
    for (let i = 0; i <= limit; i++){
      const x = this.view.x0 + (this.view.x1 - this.view.x0) * i / N;
      let y; try { y = g(x); } catch { started = false; continue; }
      if (!Number.isFinite(y) || Math.abs(y) > 1e6){ started = false; prevY = null; continue; }
      if (prevY !== null && Math.abs(y - prevY) > (yr.y1 - yr.y0) * 2) started = false;
      const px = this.X(x), py = this.Y(y, yr);
      if (!started){ ctx.moveTo(px, py); started = true; }
      else ctx.lineTo(px, py);
      prevY = y;
    }
    ctx.stroke();
    ctx.restore();
  }

  // Розовые точки экстремумов — проявляются в конце анимации
  drawExtrema(yr, extrema, progress){
    const alpha = Math.max(0, Math.min(1, (progress - 0.55) / 0.45));
    if (alpha <= 0 || !extrema.length) return;
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = '#e06ac8';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#e06ac8';
    for (const e of extrema){
      const px = this.X(e.x);
      if (px < -10 || px > this.w + 10) continue; // вне кадра не рисуем
      ctx.beginPath();
      ctx.arc(px, this.Y(e.y, yr), 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Пунктирные асимптоты — проявляются в конце анимации
  drawAsymptotes(yr, asym, progress){
    const alpha = Math.max(0, Math.min(1, (progress - 0.55) / 0.45));
    if (alpha <= 0) return;
    const { ctx, w, h } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.setLineDash([7, 7]);
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = 'rgba(224,106,200,.8)';
    for (const xv of (asym.v || [])){
      if (!Number.isFinite(xv)) continue;
      ctx.beginPath(); ctx.moveTo(this.X(xv), 0); ctx.lineTo(this.X(xv), h); ctx.stroke();
    }
    if (asym.h !== null && Number.isFinite(asym.h)){
      const y = this.Y(asym.h, yr);
      if (y >= -40 && y <= h + 40){
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    }
    if (asym.slant){
      const y1 = asym.slant.k * this.view.x0 + asym.slant.b;
      const y2 = asym.slant.k * this.view.x1 + asym.slant.b;
      const c1 = this.Y(y1, yr), c2 = this.Y(y2, yr);
      if (Number.isFinite(c1) && Number.isFinite(c2)){
        ctx.beginPath(); ctx.moveTo(this.X(this.view.x0), c1); ctx.lineTo(this.X(this.view.x1), c2); ctx.stroke();
      }
    }
    ctx.restore();
  }
}
