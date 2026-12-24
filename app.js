(function () {
  'use strict';

  /* ------------------------------- 常量 ------------------------------- */
  const STORE_KEY = 'kinder.leave.pwa.v1';
  const DISMISS_KEY = 'kinder.leave.install.dismissed';
  const VERSION = '1.0.0';
  const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  /* ------------------------------ 日期工具 ----------------------------- */
  const pad2 = n => String(n).padStart(2, '0');
  const keyOf = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  function parseKey(k) {
    const [y, m, d] = k.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }
  const startOfMonth = d => new Date(d.getFullYear(), d.getMonth(), 1);
  const fmtCN = d => `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  const fmtMD = d => `${d.getMonth() + 1}月${d.getDate()}日`;
  const monthLabel = d => `${d.getFullYear()}年${d.getMonth() + 1}月`;
  const monthTag = d => `${d.getFullYear()}${pad2(d.getMonth() + 1)}`;
  const todayKey = () => keyOf(new Date());
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const $ = sel => document.querySelector(sel);

  /* ------------------------------- 状态 -------------------------------- */
  const state = {
    profile: { childName: '', className: '', phone: '', signature: '' },
    days: {},
    month: startOfMonth(new Date()),
    view: 'home',
    editingKeys: null,
    sheet: { startKey: todayKey(), days: 1 },
    signTarget: null,
    pendingSignature: null,
    sigImg: null,
    sigImgSrc: '',
    deferredPrompt: null,
    previewCanvases: [],
    lightboxUrl: null,
  };

  /* ------------------------------ 本地存储 ----------------------------- */
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        if (data.profile) {
          state.profile = {
            childName: String(data.profile.childName || ''),
            className: String(data.profile.className || ''),
            phone: String(data.profile.phone || ''),
            signature: String(data.profile.signature || ''),
          };
        }
        if (data.days && typeof data.days === 'object') {
          state.days = {};
          Object.keys(data.days).forEach(k => {
            if (/^\d{4}-\d{2}-\d{2}$/.test(k)) state.days[k] = String(data.days[k] || '');
          });
        }
      }
    } catch (e) {
      console.warn('读取数据失败', e);
    }
  }
  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ profile: state.profile, days: state.days }));
      return true;
    } catch (e) {
      toast('本机存储空间不足，当前修改可能未保存');
      return false;
    }
  }
  const profileComplete = p =>
    !!p && p.childName.trim() && p.className.trim() && p.phone.trim() && !!p.signature;

  /* -------------------------------- toast ------------------------------- */
  let toastTimer = null;
  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg;
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('show'));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { el.hidden = true; }, 220);
    }, ms || 2200);
  }

  /* ------------------------------- 视图切换 ----------------------------- */
  const VIEWS = ['onboarding', 'home', 'preview', 'settings'];
  function renderView(name, push) {
    if (VIEWS.indexOf(name) < 0) name = 'home';
    if (push === undefined) push = true;
    VIEWS.forEach(v => {
      document.getElementById('view-' + v).hidden = v !== name;
    });
    state.view = name;
    if (name === 'home') {
      renderHome();
      $('#install-tip').hidden = $('#install-tip').dataset.enabled !== '1' ||
        localStorage.getItem(DISMISS_KEY) === '1';
    } else if (name === 'preview') {
      renderPreview();
    } else if (name === 'settings') {
      fillSettings();
    } else if (name === 'onboarding') {
      fillOnboarding();
    }
    if (push) pushHistory({ view: name });
    window.scrollTo(0, 0);
  }

  const overlayOpen = () => ['leave-backdrop', 'action-backdrop', 'sign-overlay', 'lightbox']
    .some(id => !document.getElementById(id).hidden);

  function pushHistory(obj) {
    try { history.pushState(obj, ''); } catch (e) { /* file:// 等场景忽略 */ }
  }

  function openOverlay(id) {
    const el = document.getElementById(id);
    el.hidden = false;
    document.body.style.overflow = 'hidden';
    pushHistory({ view: state.view, overlay: id });
  }
  function closeOverlay(id, fromPop) {
    const el = document.getElementById(id);
    if (el.hidden) return;
    el.hidden = true;
    if (!overlayOpen()) document.body.style.overflow = '';
    if (!fromPop) {
      const st = history.state;
      if (st && st.overlay) {
        try { history.back(); } catch (e) { /* ignore */ }
      }
    }
  }

  window.addEventListener('popstate', e => {
    if (overlayOpen()) {
      if (!$('#leave-backdrop').hidden) closeOverlay('leave-backdrop', true);
      if (!$('#action-backdrop').hidden) closeOverlay('action-backdrop', true);
      if (!$('#sign-overlay').hidden) closeOverlay('sign-overlay', true);
      if (!$('#lightbox').hidden) closeOverlay('lightbox', true);
      document.body.style.overflow = '';
      return;
    }
    const v = (e.state && e.state.view) || 'home';
    const target = (v === 'onboarding' && profileComplete(state.profile)) ? 'home' : v;
    if (target === state.view) return;
    renderView(target, false);
  });

  /* ------------------------------- 首页渲染 ----------------------------- */
  function renderHome() {
    const p = state.profile;
    $('#home-sub').textContent = `${p.childName} · ${p.className}`.trim();
    $('#cal-month').textContent = monthLabel(state.month);
    renderCalendar();
    renderSummary();

    const segs = segmentsOfMonth(state.month);
    const total = segs.reduce((a, s) => a + s.days, 0);
    $('#bar-month').textContent = monthLabel(state.month);
    $('#bar-stat').textContent = segs.length ? `${total} 天 · ${segs.length} 段` : '暂无记录';
    $('#cal-meta').textContent = segs.length ? `请假 ${total} 天 · ${segs.length} 段` : '无请假';
    $('#btn-preview').disabled = segs.length === 0;
  }

  function renderCalendar() {
    const y = state.month.getFullYear();
    const m = state.month.getMonth();
    const firstWeekday = (new Date(y, m, 1).getDay() + 6) % 7; // 周一为 0
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const tKey = todayKey();
    const box = $('#cal-days');
    let html = '';
    for (let i = 0; i < firstWeekday; i++) html += '<span class="day blank"></span>';
    for (let d = 1; d <= daysInMonth; d++) {
      const key = keyOf(new Date(y, m, d));
      const cls = ['day'];
      if (Object.prototype.hasOwnProperty.call(state.days, key)) cls.push('leave');
      if (key === tKey) cls.push('today');
      html += `<button type="button" class="${cls.join(' ')}" data-date="${key}">${d}</button>`;
    }
    box.innerHTML = html;
    box.querySelectorAll('button.day').forEach(btn => {
      btn.addEventListener('click', () => openLeaveSheet({ dateKey: btn.dataset.date }));
    });
  }

  function segmentsOfMonth(monthDate) {
    const y = monthDate.getFullYear();
    const m = monthDate.getMonth();
    const last = new Date(y, m + 1, 0).getDate();
    const segs = [];
    let prevTime = 0;
    for (let i = 1; i <= last; i++) {
      const d = new Date(y, m, i);
      const k = keyOf(d);
      if (!Object.prototype.hasOwnProperty.call(state.days, k)) continue;
      const t = d.getTime();
      if (segs.length && t - prevTime === 86400000) {
        const seg = segs[segs.length - 1];
        seg.endKey = k;
        seg.keys.push(k);
      } else {
        segs.push({ startKey: k, endKey: k, keys: [k] });
      }
      prevTime = t;
    }
    segs.forEach(seg => {
      seg.days = seg.keys.length;
      const reasons = [];
      seg.keys.forEach(k => {
        const r = String(state.days[k] || '').trim();
        if (r && reasons.indexOf(r) < 0) reasons.push(r);
      });
      seg.reason = reasons.join('、');
    });
    return segs;
  }

  function renderSummary() {
    const segs = segmentsOfMonth(state.month);
    const list = $('#sum-list');
    const empty = $('#sum-empty');
    list.innerHTML = '';
    if (!segs.length) {
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    segs.forEach(seg => {
      const start = parseKey(seg.startKey);
      const end = parseKey(seg.endKey);
      const title = seg.days === 1
        ? `${fmtMD(start)} · 1 天`
        : `${fmtMD(start)} - ${fmtMD(end)} · ${seg.days} 天`;
      const li = document.createElement('li');
      li.className = 'seg';
      li.innerHTML = `
        <button class="seg-main" type="button">
          <div class="seg-title">${title}</div>
          <div class="seg-sub">${seg.reason ? escapeHtml(seg.reason) : '未填写事由'}</div>
        </button>
        <button class="seg-del" type="button" aria-label="删除">
          <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6.5 7l.9 12.2A1 1 0 0 0 8.4 20h7.2a1 1 0 0 0 1-.8L17.5 7"/></svg>
        </button>`;
      li.querySelector('.seg-main').addEventListener('click', () => openLeaveSheet({ segment: seg }));
      li.querySelector('.seg-del').addEventListener('click', () => askDelete(seg));
      list.appendChild(li);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function askDelete(seg) {
    const start = parseKey(seg.startKey);
    const end = parseKey(seg.endKey);
    const title = seg.days === 1 ? fmtMD(start) : `${fmtMD(start)} - ${fmtMD(end)}`;
    openActionSheet('删除请假记录？', [{
      label: `删除 ${title}（${seg.days} 天）`,
      sub: '只删除这一条，其他记录不受影响',
      icon: 'trash',
      run: () => {
        seg.keys.forEach(k => { delete state.days[k]; });
        saveStore();
        renderHome();
        toast('已删除');
      },
    }]);
  }

  /* ------------------------------ 添加请假 ------------------------------ */
  function openLeaveSheet(opts) {
    opts = opts || {};
    const today = new Date();
    if (opts.segment) {
      const seg = opts.segment;
      state.editingKeys = seg.keys.slice();
      state.sheet.startKey = seg.startKey;
      state.sheet.days = seg.days;
      $('#sheet-title').textContent = '修改请假';
      $('#reason').value = seg.reason || '';
    } else {
      state.editingKeys = null;
      let startKey = opts.dateKey;
      if (!startKey) {
        const sameMonth = state.month.getFullYear() === today.getFullYear() &&
          state.month.getMonth() === today.getMonth();
        startKey = sameMonth ? keyOf(today) : keyOf(state.month);
      }
      state.sheet.startKey = startKey;
      state.sheet.days = 1;
      $('#sheet-title').textContent = '添加请假';
      $('#reason').value = '';
    }
    syncSheetUI();
    openOverlay('leave-backdrop');
  }

  function syncSheetUI() {
    const start = parseKey(state.sheet.startKey);
    const days = state.sheet.days;
    const end = addDays(start, days - 1);
    $('#start-input').value = state.sheet.startKey;
    $('#start-text').textContent = fmtCN(start);
    $('#start-week').textContent = WEEK_CN[start.getDay()];
    $('#end-text').textContent = fmtCN(end);
    $('#end-week').textContent = WEEK_CN[end.getDay()];
    $('#days-value').textContent = days + ' 天';
    $('#days-minus').disabled = days <= 1;
    $('#days-plus').disabled = days >= 99;
    const reason = $('#reason').value.trim();
    document.querySelectorAll('#day-chips button').forEach(b => {
      b.classList.toggle('on', Number(b.dataset.days) === days);
    });
    document.querySelectorAll('#reason-chips button').forEach(b => {
      b.classList.toggle('on', b.dataset.reason === reason);
    });
  }

  function saveLeave() {
    if (!state.sheet.startKey) return;
    const start = parseKey(state.sheet.startKey);
    const days = Math.min(99, Math.max(1, state.sheet.days));
    const reason = $('#reason').value.trim();
    if (state.editingKeys) state.editingKeys.forEach(k => { delete state.days[k]; });
    for (let i = 0; i < days; i++) state.days[keyOf(addDays(start, i))] = reason;
    state.month = startOfMonth(start);
    saveStore();
    closeOverlay('leave-backdrop');
    renderHome();
    toast(state.editingKeys ? '已修改' : `已记录 ${days} 天`);
    state.editingKeys = null;
  }

  /* -------------------------------- 设置 ------------------------------- */
  function fillSettings() {
    state.pendingSignature = null;
    $('#set-name').value = state.profile.childName;
    $('#set-class').value = state.profile.className;
    $('#set-phone').value = state.profile.phone;
    setSignPreview('#set-sign-img', '#set-sign-hint', state.profile.signature);
    $('#app-version').textContent = VERSION;
  }

  function saveSettings() {
    const name = $('#set-name').value.trim();
    const klass = $('#set-class').value.trim();
    const phone = $('#set-phone').value.trim();
    if (!name) { toast('请填写幼儿姓名'); $('#set-name').focus(); return; }
    if (!klass) { toast('请填写所在班级'); $('#set-class').focus(); return; }
    if (!phone) { toast('请填写家长联系电话'); $('#set-phone').focus(); return; }
    const signature = state.pendingSignature || state.profile.signature;
    if (!signature) { toast('请先手写家长签名'); return; }
    state.profile = { childName: name, className: klass, phone, signature };
    state.pendingSignature = null;
    state.sigImg = null;
    saveStore();
    toast('已保存');
    history.back();
  }

  function setSignPreview(imgSel, hintSel, dataUrl) {
    const img = $(imgSel);
    const hint = $(hintSel);
    if (dataUrl) {
      img.src = dataUrl;
      img.hidden = false;
      hint.hidden = true;
    } else {
      img.removeAttribute('src');
      img.hidden = true;
      hint.hidden = false;
    }
  }

  /* -------------------------------- 引导 ------------------------------- */
  function fillOnboarding() {
    state.pendingSignature = null;
    $('#ob-name').value = state.profile.childName;
    $('#ob-class').value = state.profile.className;
    $('#ob-phone').value = state.profile.phone;
    setSignPreview('#ob-sign-img', '#ob-sign-hint', '');
    refreshOnboarding();
  }

  function refreshOnboarding() {
    const ok = $('#ob-name').value.trim() && $('#ob-class').value.trim() &&
      $('#ob-phone').value.trim() && !!state.pendingSignature;
    $('#ob-submit').disabled = !ok;
  }

  function submitOnboarding() {
    const name = $('#ob-name').value.trim();
    const klass = $('#ob-class').value.trim();
    const phone = $('#ob-phone').value.trim();
    if (!name || !klass || !phone) { toast('请把信息填写完整'); return; }
    if (!state.pendingSignature) { toast('请先手写家长签名'); return; }
    state.profile = { childName: name, className: klass, phone, signature: state.pendingSignature };
    state.pendingSignature = null;
    state.sigImg = null;
    saveStore();
    try { history.replaceState({ view: 'home' }, ''); } catch (e) { /* ignore */ }
    renderView('home', false);
    toast('可以开始记录了');
  }

  /* ------------------------------- 手写签名 ----------------------------- */
  const pad = { canvas: null, ctx: null, dpr: 1, drawing: false, ink: false, last: null };

  function openSignature(target) {
    state.signTarget = target;
    state.pendingSignature = null;
    openOverlay('sign-overlay');
    // 直接按当前布局初始化：不依赖 rAF（页面不可见时 rAF 可能不触发，签名板会失效）
    initSignPad();
  }

  function initSignPad() {
    const canvas = $('#sign-canvas');
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#17293D';
    pad.canvas = canvas;
    pad.ctx = ctx;
    pad.dpr = dpr;
    pad.ink = false;
    pad.drawing = false;
    $('#sign-ph').hidden = false;
    bindPadEvents();
  }

  let padBound = false;
  function bindPadEvents() {
    if (padBound) return;
    padBound = true;
    const canvas = $('#sign-canvas');

    const point = e => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    canvas.addEventListener('pointerdown', e => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      pad.drawing = true;
      pad.ink = true;
      pad.last = point(e);
      $('#sign-ph').hidden = true;
      const ctx = pad.ctx;
      ctx.beginPath();
      ctx.arc(pad.last.x, pad.last.y, 1.4, 0, Math.PI * 2);
      ctx.fillStyle = '#17293D';
      ctx.fill();
    });

    canvas.addEventListener('pointermove', e => {
      if (!pad.drawing || !pad.last) return;
      e.preventDefault();
      const p = point(e);
      const ctx = pad.ctx;
      ctx.beginPath();
      ctx.moveTo(pad.last.x, pad.last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      pad.last = p;
    });

    const stop = e => {
      if (!pad.drawing) return;
      pad.drawing = false;
      pad.last = null;
      try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    };
    canvas.addEventListener('pointerup', stop);
    canvas.addEventListener('pointercancel', stop);
    canvas.addEventListener('pointerleave', e => { if (!pad.drawing) return; });
  }

  function clearPad() {
    if (!pad.ctx) return;
    pad.ctx.clearRect(0, 0, pad.canvas.width, pad.canvas.height);
    pad.ink = false;
    $('#sign-ph').hidden = false;
  }

  function finishSignature() {
    const data = exportSignature();
    if (!data) { toast('还没有签名'); return; }
    state.pendingSignature = data;
    if (state.signTarget === 'onboarding') {
      setSignPreview('#ob-sign-img', '#ob-sign-hint', data);
      refreshOnboarding();
    } else if (state.signTarget === 'settings') {
      setSignPreview('#set-sign-img', '#set-sign-hint', data);
    }
    closeOverlay('sign-overlay');
  }

  function exportSignature() {
    if (!pad.ink) return null;
    const canvas = pad.canvas;
    const ctx = pad.ctx;
    const w = canvas.width;
    const h = canvas.height;
    const data = ctx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    const padPx = Math.round(12 * pad.dpr);
    const sx = Math.max(0, minX - padPx);
    const sy = Math.max(0, minY - padPx);
    const sw = Math.min(w - sx, maxX - minX + 1 + padPx * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + padPx * 2);

    const out = document.createElement('canvas');
    const scale = Math.min(1, 900 / sw);
    out.width = Math.max(1, Math.round(sw * scale));
    out.height = Math.max(1, Math.round(sh * scale));
    const octx = out.getContext('2d');
    octx.drawImage(canvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
    let url = out.toDataURL('image/png');
    // 兜底：超过 1.5MB 的签名压到 600px 宽
    if (url.length > 1500000) {
      const out2 = document.createElement('canvas');
      const s2 = Math.min(1, 600 / out.width);
      out2.width = Math.round(out.width * s2);
      out2.height = Math.round(out.height * s2);
      out2.getContext('2d').drawImage(out, 0, 0, out2.width, out2.height);
      url = out2.toDataURL('image/png');
    }
    return url;
  }

  /* ------------------------------ A4 请假单绘制 --------------------------- */
  const PAGE = {
    W: 595, H: 842,
    LEFT: 45, RIGHT: 550, CONTENT: 505,
    BLOCK_TOP: 46, TITLE_H: 24,
    ROW_NAME: 38, ROW_TIME: 35, ROW_REASON: 58, ROW_SIGN: 84,
    GAP: 18,
    C2: 72, C3: 150, C4: 218, C5: 278, C6: 382,
    S1: 72, S2: 182, S3: 254, S4: 343.5, S5: 415.5,
  };
  const BLOCK_H = PAGE.TITLE_H + PAGE.ROW_NAME + PAGE.ROW_TIME + PAGE.ROW_REASON + PAGE.ROW_SIGN;
  const SERIF = '"Songti SC","STSong","SimSun","Noto Serif CJK SC","Noto Serif SC",serif';
  const INK = '#1B1B1B';
  const LABEL_SIZE = 13.5;
  const VALUE_SIZE = 13.5;
  const DATE_SIZE = 12.5;
  const TITLE_SIZE = 19;
  const BLANK_DATE_TEXT = '自      年    月    日 至      年    月    日共      天';

  function setFont(ctx, size) {
    ctx.font = `${size}px ${SERIF}`;
    ctx.textBaseline = 'alphabetic';
  }

  function textMetrics(ctx, text) {
    const m = ctx.measureText(text || '国');
    const asc = m.actualBoundingBoxAscent || 0;
    const desc = m.actualBoundingBoxDescent || 0;
    return { asc, desc };
  }

  function vBaseline(ctx, text, top, bottom) {
    const { asc, desc } = textMetrics(ctx, text);
    return top + (bottom - top) / 2 + (asc - desc) / 2;
  }

  function fitSize(ctx, text, maxWidth, start, min) {
    let size = start;
    setFont(ctx, size);
    while (size > min && ctx.measureText(text).width > maxWidth) {
      size -= 0.2;
      setFont(ctx, size);
    }
    return size;
  }

  function drawCellLines(ctx, l, t, r, b, lines) {
    ctx.strokeRect(l, t, r - l, b - t);
    const lineHeight = LABEL_SIZE + 2.5;
    const total = lineHeight * lines.length;
    const blockTop = t + (b - t) / 2 - total / 2;
    setFont(ctx, LABEL_SIZE);
    ctx.textAlign = 'center';
    lines.forEach((line, i) => {
      const m = ctx.measureText(line);
      const asc = m.actualBoundingBoxAscent || 10;
      const desc = m.actualBoundingBoxDescent || 3;
      const bandTop = blockTop + i * lineHeight;
      ctx.fillText(line, (l + r) / 2, bandTop + lineHeight / 2 + (asc - desc) / 2);
    });
    ctx.textAlign = 'left';
  }

  function drawValue(ctx, text, l, t, r, b) {
    if (!text) return;
    const maxW = r - l - 6;
    const size = fitSize(ctx, text, maxW, VALUE_SIZE, 7);
    setFont(ctx, size);
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.fillText(text, l + 3, vBaseline(ctx, text, t, b));
    setFont(ctx, VALUE_SIZE);
  }
  function wrapText(ctx, text, maxWidth) {
    const out = [];
    String(text).split('\n').forEach(para => {
      if (!para) { out.push(''); return; }
      let line = '';
      for (const ch of para) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line) {
          out.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      if (line) out.push(line);
    });
    return out;
  }

  function drawReason(ctx, text, left, right, top, height) {
    setFont(ctx, VALUE_SIZE);
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    const maxWidth = (right - left) - 16;
    const lines = wrapText(ctx, text, maxWidth);
    const lineHeight = 14.5;
    const maxLines = Math.max(1, Math.floor((height - 8) / lineHeight));
    const visible = Math.min(lines.length, maxLines);
    const blockTop = top + (height - visible * lineHeight) / 2;
    for (let i = 0; i < visible; i++) {
      let line = lines[i];
      if (i === maxLines - 1 && lines.length > maxLines) line += '…';
      const m = ctx.measureText(line);
      const asc = m.actualBoundingBoxAscent || 10;
      const desc = m.actualBoundingBoxDescent || 3;
      const bandTop = blockTop + i * lineHeight;
      ctx.fillText(line, (left + right) / 2, bandTop + lineHeight / 2 + (asc - desc) / 2);
    }
    ctx.textAlign = 'left';
  }

  function drawSignature(ctx, img, l, t, r, b) {
    if (!img || !img.width || !img.height) return;
    const boxW = r - l;
    const boxH = b - t;
    const scale = Math.min(boxW / img.width, boxH / img.height) * 0.66;
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, (l + r) / 2 - w / 2, (t + b) / 2 - h / 2, w, h);
  }

  function drawBlock(ctx, top, form, profile, sigImg) {
    ctx.textAlign = 'center';
    setFont(ctx, TITLE_SIZE);
    ctx.fillStyle = INK;
    ctx.fillText('幼 儿 请 假 单', PAGE.W / 2, top + 17);

    const r1 = top + PAGE.TITLE_H;
    const r2 = r1 + PAGE.ROW_NAME;
    const r3 = r2 + PAGE.ROW_TIME;
    const r4 = r3 + PAGE.ROW_REASON;
    const bottom = r4 + PAGE.ROW_SIGN;

    const c1 = PAGE.LEFT;
    const c2 = PAGE.LEFT + PAGE.C2;
    const c3 = PAGE.LEFT + PAGE.C3;
    const c4 = PAGE.LEFT + PAGE.C4;
    const c5 = PAGE.LEFT + PAGE.C5;
    const c6 = PAGE.LEFT + PAGE.C6;
    const c7 = PAGE.LEFT + PAGE.CONTENT;

    // 第一行
    drawCellLines(ctx, c1, r1, c2, r2, ['幼儿姓名']);
    drawCellLines(ctx, c3, r1, c4, r2, ['所在班级']);
    drawCellLines(ctx, c5, r1, c6, r2, ['家长联系电话']);

    if (form) {
      drawValue(ctx, profile.childName, c2, r1, c4 - 4, r2);
      drawValue(ctx, profile.className, c4, r1, c6 - 4, r2);
      drawValue(ctx, profile.phone, c6, r1, c7 - 4, r2);
    }

    // 第二行：请假时间
    drawCellLines(ctx, c1, r2, c2, r3, ['请假时间']);
    ctx.strokeRect(c2, r2, c7 - c2, r3 - r2);
    const rangeText = form ? form.rangeText : BLANK_DATE_TEXT;
    const dateSize = fitSize(ctx, rangeText, c7 - c2 - 12, DATE_SIZE, 7);
    setFont(ctx, dateSize);
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    ctx.fillText(rangeText, c2 + 6, vBaseline(ctx, rangeText, r2, r3));

    // 第三行：事由
    drawCellLines(ctx, c1, r3, c2, r4, ['事由']);
    ctx.strokeRect(c2, r3, c7 - c2, r4 - r3);
    if (form && form.reason) {
      drawReason(ctx, form.reason, c2, c7, r3, PAGE.ROW_REASON);
    }

    // 第四行：签字
    const s1 = PAGE.LEFT + PAGE.S1;
    const s2 = PAGE.LEFT + PAGE.S2;
    const s3 = PAGE.LEFT + PAGE.S3;
    const s4 = PAGE.LEFT + PAGE.S4;
    const s5 = PAGE.LEFT + PAGE.S5;
    drawCellLines(ctx, c1, r4, s1, bottom, ['家长签字']);
    ctx.strokeRect(s1, r4, s2 - s1, bottom - r4);
    drawCellLines(ctx, s2, r4, s3, bottom, ['班主任', '确认签字']);
    ctx.strokeRect(s3, r4, s4 - s3, bottom - r4);
    drawCellLines(ctx, s4, r4, s5, bottom, ['财务审核', '签字']);
    ctx.strokeRect(s5, r4, c7 - s5, bottom - r4);

    if (form && sigImg) {
      drawSignature(ctx, sigImg, s1 + 8, r4 + 8, s2 - 8, bottom - 8);
    }

    // 外框重描，避免接缝
    ctx.strokeRect(PAGE.LEFT, r1, PAGE.CONTENT, bottom - r1);
  }

  function renderPageCanvas(forms, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(PAGE.W * scale);
    canvas.height = Math.round(PAGE.H * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE.W, PAGE.H);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.fillStyle = INK;

    for (let slot = 0; slot < 3; slot++) {
      drawBlock(ctx, PAGE.BLOCK_TOP + slot * (BLOCK_H + PAGE.GAP),
        forms[slot] || null, state.profile, state.sigImg);
    }
    return canvas;
  }

  function pageForms() {
    const segs = segmentsOfMonth(state.month);
    const pages = [];
    for (let i = 0; i < segs.length; i += 3) {
      pages.push(segs.slice(i, i + 3).map(seg => {
        const start = parseKey(seg.startKey);
        const end = parseKey(seg.endKey);
        return {
          startDate: start,
          days: seg.days,
          reason: seg.reason,
          rangeText: `自 ${start.getFullYear()} 年 ${start.getMonth() + 1} 月 ${start.getDate()} 日` +
            `至 ${end.getFullYear()} 年 ${end.getMonth() + 1} 月 ${end.getDate()} 日共 ${seg.days} 天`,
        };
      }));
    }
    if (!pages.length) pages.push([]);
    return pages;
  }

  function loadSignatureImage() {
    return new Promise(resolve => {
      const src = state.profile.signature;
      if (!src) return resolve(null);
      if (state.sigImg && state.sigImgSrc === src && state.sigImg.complete) return resolve(state.sigImg);
      const img = new Image();
      img.onload = () => {
        state.sigImg = img;
        state.sigImgSrc = src;
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  /* -------------------------------- 预览 ------------------------------- */
  async function renderPreview() {
    const segs = segmentsOfMonth(state.month);
    const total = segs.reduce((a, s) => a + s.days, 0);
    $('#pre-sub').textContent = `${state.profile.childName} · ${monthLabel(state.month)} · ${segs.length} 条 / ${total} 天`;

    const container = $('#pre-pages');
    container.innerHTML = '';
    await loadSignatureImage();

    const scale = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
    const pages = pageForms();
    state.previewCanvases = [];

    if (!segs.length) {
      container.innerHTML = '<p class="empty" style="text-align:center;padding:48px 0">本月还没有请假记录</p>';
      $('#page-info').textContent = '';
      return;
    }

    pages.forEach(forms => {
      const canvas = renderPageCanvas(forms, scale);
      canvas.className = 'page-canvas';
      container.appendChild(canvas);
    });
    $('#page-info').textContent = `共 ${pages.length} 页 · 点击可放大`;
  }

  async function exportCanvases(scale) {
    await loadSignatureImage();
    return pageForms().map(forms => renderPageCanvas(forms, scale));
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('导出失败')), type, quality);
    });
  }

  function fileName(suffix) {
    const name = (state.profile.childName || '幼儿').replace(/[\\/:*?"<>|\s]/g, '');
    return `幼儿请假单-${name}-${monthTag(state.month)}${suffix}`;
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 20000);
  }

  async function shareFiles(files, title) {
    if (navigator.canShare && navigator.canShare({ files })) {
      try {
        await navigator.share({ files, title });
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') return true;
      }
    }
    return false;
  }

  async function shareImages() {
    try {
      toast('正在生成图片…', 4000);
      const canvases = await exportCanvases(3);
      const files = [];
      for (let i = 0; i < canvases.length; i++) {
        const blob = await canvasToBlob(canvases[i], 'image/png');
        files.push(new File([blob], fileName(`-第${i + 1}页.png`), { type: 'image/png' }));
      }
      const ok = await shareFiles(files, '幼儿请假单');
      if (!ok) {
        for (let i = 0; i < files.length; i++) {
          download(files[i], files[i].name);
          await sleep(500);
        }
        toast('已开始下载');
      }
    } catch (e) {
      console.error(e);
      toast('生成图片失败，请重试');
    }
  }

  async function saveImages() {
    try {
      toast('正在生成图片…', 4000);
      const canvases = await exportCanvases(3);
      const files = [];
      for (let i = 0; i < canvases.length; i++) {
        const blob = await canvasToBlob(canvases[i], 'image/png');
        files.push(new File([blob], fileName(`-第${i + 1}页.png`), { type: 'image/png' }));
      }
      if (IS_IOS && navigator.canShare && navigator.canShare({ files })) {
        toast('在弹出面板选「存储图像」即可存到相册', 4000);
        const ok = await shareFiles(files, '幼儿请假单');
        if (!ok) files.forEach((f, i) => setTimeout(() => download(f, f.name), i * 600));
        return;
      }
      for (let i = 0; i < files.length; i++) {
        download(files[i], files[i].name);
        await sleep(500);
      }
      toast(canvases.length > 1 ? `已下载 ${canvases.length} 张图片` : '已保存图片');
    } catch (e) {
      console.error(e);
      toast('保存图片失败，请重试');
    }
  }

  /* ------------------------------- PDF 生成 ----------------------------- */
  function concatBytes(list) {
    let total = 0;
    list.forEach(b => { total += b.length; });
    const out = new Uint8Array(total);
    let offset = 0;
    list.forEach(b => { out.set(b, offset); offset += b.length; });
    return out;
  }

  function asciiBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }

  async function buildPdfBlob(canvases) {
    const pageW = 595.28;
    const pageH = 841.89;
    const images = [];
    for (const canvas of canvases) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
      images.push({
        bytes: new Uint8Array(await blob.arrayBuffer()),
        w: canvas.width,
        h: canvas.height,
      });
    }

    const objects = [];
    let nextId = 3;
    const pages = images.map(img => {
      const pageId = nextId++;
      const contentId = nextId++;
      const imgId = nextId++;
      return Object.assign({ pageId, contentId, imgId }, img);
    });
    const kids = pages.map(p => `${p.pageId} 0 R`).join(' ');
    objects[1] = asciiBytes('<< /Type /Catalog /Pages 2 0 R >>');
    objects[2] = asciiBytes(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);

    pages.forEach(p => {
      const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`;
      objects[p.contentId] = asciiBytes(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      objects[p.pageId] = asciiBytes(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /XObject << /Im0 ${p.imgId} 0 R >> >> /Contents ${p.contentId} 0 R >>`);
      objects[p.imgId] = concatBytes([
        asciiBytes(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} ` +
          `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`),
        p.bytes,
        asciiBytes('\nendstream'),
      ]);
    });

    const chunks = [asciiBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    let length = chunks[0].length;
    const offsets = [];
    for (let id = 1; id < objects.length; id++) {
      offsets[id] = length;
      const part = concatBytes([asciiBytes(`${id} 0 obj\n`), objects[id], asciiBytes('\nendobj\n')]);
      chunks.push(part);
      length += part.length;
    }

    const xrefOffset = length;
    let xref = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objects.length; id++) {
      xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    chunks.push(asciiBytes(xref + trailer));

    return new Blob(chunks, { type: 'application/pdf' });
  }

  async function exportPdf() {
    try {
      toast('正在生成 PDF…', 6000);
      const canvases = await exportCanvases(3);
      const blob = await buildPdfBlob(canvases);
      return { blob, name: fileName('.pdf') };
    } catch (e) {
      console.error(e);
      toast('生成 PDF 失败，请重试');
      return null;
    }
  }

  async function sharePdf() {
    const out = await exportPdf();
    if (!out) return;
    const ok = await shareFiles([new File([out.blob], out.name, { type: 'application/pdf' })], '幼儿请假单');
    if (!ok) {
      download(out.blob, out.name);
      toast('已下载 PDF');
    }
  }

  async function savePdf() {
    const out = await exportPdf();
    if (!out) return;
    if (IS_IOS) {
      const ok = await shareFiles([new File([out.blob], out.name, { type: 'application/pdf' })], '幼儿请假单');
      if (ok) return;
    }
    download(out.blob, out.name);
    toast('已保存 PDF');
  }

  /* ------------------------------- 动作面板 ----------------------------- */
  const ICONS = {
    image: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-5 4 4 3-3 4 4"/></svg>',
    pdf: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
    trash: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6.5 7l.9 12.2A1 1 0 0 0 8.4 20h7.2a1 1 0 0 0 1-.8L17.5 7"/></svg>',
  };

  function openActionSheet(title, items) {
    $('#action-title').textContent = title;
    const list = $('#action-list');
    list.innerHTML = '';
    items.forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `${ICONS[item.icon] || ''}<span>${escapeHtml(item.label)}${item.sub ? `<span class="sub">${escapeHtml(item.sub)}</span>` : ''}</span>`;
      btn.addEventListener('click', () => {
        closeOverlay('action-backdrop');
        setTimeout(() => { item.run(); }, 60);
      });
      list.appendChild(btn);
    });
    openOverlay('action-backdrop');
  }

  /* ------------------------------- 放大查看 ----------------------------- */
  function openLightbox(canvas) {
    canvas.toBlob(blob => {
      if (!blob) { toast('图片生成失败'); return; }
      if (state.lightboxUrl) URL.revokeObjectURL(state.lightboxUrl);
      state.lightboxUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.src = state.lightboxUrl;
      const box = $('#lightbox-scroll');
      box.innerHTML = '';
      box.appendChild(img);
      openOverlay('lightbox');
      box.scrollTop = 0;
    }, 'image/png');
  }

  /* ------------------------------ PWA 安装 ----------------------------- */
  function setupInstall() {
    const tip = $('#install-tip');
    const text = $('#install-text');
    const btn = $('#install-btn');
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;
    if (standalone) return;

    const ua = navigator.userAgent;
    const isWeChat = /MicroMessenger/i.test(ua);
    const isIOSThird = IS_IOS && /CriOS|FxiOS|EdgiOS|OPiOS|MQQBrowser|UCBrowser|Quark|baiduboxapp/i.test(ua);
    const dismissed = localStorage.getItem(DISMISS_KEY) === '1';

    if (dismissed) return;
    tip.dataset.enabled = '1';

    if (isWeChat) {
      text.textContent = '点右上角「···」选择「在浏览器打开」，再添加到主屏幕';
    } else if (isIOSThird) {
      text.textContent = 'iPhone 需用 Safari 打开本页，再点「分享」→「添加到主屏幕」';
    } else if (IS_IOS) {
      text.textContent = '点底部「分享」→「添加到主屏幕」，以后像 App 一样打开';
    } else {
      text.textContent = '可安装到桌面，离线也能用';
      btn.hidden = false;
      btn.textContent = '安装';
      window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        state.deferredPrompt = e;
        btn.hidden = false;
        if (state.view === 'home' && localStorage.getItem(DISMISS_KEY) !== '1') tip.hidden = false;
      });
      btn.addEventListener('click', async () => {
        if (!state.deferredPrompt) {
          text.textContent = '在浏览器菜单里选「安装应用 / 添加到主屏幕」';
          return;
        }
        state.deferredPrompt.prompt();
        try {
          const choice = await state.deferredPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') tip.hidden = true;
        } catch (e) { /* ignore */ }
        state.deferredPrompt = null;
      });
    }

    $('#install-close').addEventListener('click', () => {
      localStorage.setItem(DISMISS_KEY, '1');
      tip.hidden = true;
    });

    try {
      window.matchMedia('(display-mode: standalone)').addEventListener('change', e => {
        if (e.matches) tip.hidden = true;
      });
    } catch (e) { /* 旧浏览器忽略 */ }
  }

  /* -------------------------------- 事件 ------------------------------- */
  function bindEvents() {
    // 首页
    $('#cal-prev').addEventListener('click', () => {
      state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1);
      renderHome();
    });
    $('#cal-next').addEventListener('click', () => {
      state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1);
      renderHome();
    });
    $('#btn-add').addEventListener('click', () => openLeaveSheet({}));
    $('#btn-preview').addEventListener('click', () => renderView('preview'));
    $('#btn-settings').addEventListener('click', () => renderView('settings'));

    // 预览
    $('#btn-back-preview').addEventListener('click', () => history.back());
    $('#btn-share').addEventListener('click', () => {
      openActionSheet('分享请假单', [
        { label: '分享图片', sub: 'PNG 格式，可发微信直接预览', icon: 'image', run: shareImages },
        { label: '分享 PDF', sub: 'A4 多页，适合打印或发老师', icon: 'pdf', run: sharePdf },
      ]);
    });
    $('#btn-save').addEventListener('click', () => {
      openActionSheet('保存请假单', [
        { label: '保存图片', sub: IS_IOS ? '在分享面板选「存储图像」存到相册' : 'PNG 图片，存到下载目录', icon: 'image', run: saveImages },
        { label: '保存 PDF', sub: 'A4 多页，适合打印', icon: 'pdf', run: savePdf },
      ]);
    });
    $('#pre-pages').addEventListener('click', e => {
      const canvas = e.target.closest('canvas.page-canvas');
      if (canvas) openLightbox(canvas);
    });
    $('#lightbox-close').addEventListener('click', () => closeOverlay('lightbox'));

    // 设置
    $('#btn-back-settings').addEventListener('click', () => history.back());
    $('#set-save').addEventListener('click', saveSettings);
    $('#set-sign').addEventListener('click', () => openSignature('settings'));

    // 引导
    ['#ob-name', '#ob-class', '#ob-phone'].forEach(sel => {
      $(sel).addEventListener('input', refreshOnboarding);
    });
    $('#ob-sign').addEventListener('click', () => openSignature('onboarding'));
    $('#ob-submit').addEventListener('click', submitOnboarding);

    // 签名
    $('#sign-cancel').addEventListener('click', () => closeOverlay('sign-overlay'));
    $('#sign-clear').addEventListener('click', clearPad);
    $('#sign-done').addEventListener('click', finishSignature);

    // 请假弹层
    $('#start-input').addEventListener('change', e => {
      if (e.target.value) {
        state.sheet.startKey = e.target.value;
        syncSheetUI();
      }
    });
    $('#days-minus').addEventListener('click', () => {
      state.sheet.days = Math.max(1, state.sheet.days - 1);
      syncSheetUI();
    });
    $('#days-plus').addEventListener('click', () => {
      state.sheet.days = Math.min(99, state.sheet.days + 1);
      syncSheetUI();
    });
    $('#day-chips').addEventListener('click', e => {
      const btn = e.target.closest('button[data-days]');
      if (!btn) return;
      state.sheet.days = Number(btn.dataset.days);
      syncSheetUI();
    });
    $('#reason').addEventListener('input', syncSheetUI);
    $('#reason-chips').addEventListener('click', e => {
      const btn = e.target.closest('button[data-reason]');
      if (!btn) return;
      $('#reason').value = btn.dataset.reason;
      syncSheetUI();
    });
    $('#sheet-cancel').addEventListener('click', () => closeOverlay('leave-backdrop'));
    $('#sheet-save').addEventListener('click', saveLeave);
    $('#action-cancel').addEventListener('click', () => closeOverlay('action-backdrop'));

    // 点击遮罩关闭
    $('#leave-backdrop').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeOverlay('leave-backdrop');
    });
    $('#action-backdrop').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeOverlay('action-backdrop');
    });

    // 视口变化：签名画布保持
    window.addEventListener('resize', () => {
      if (!$('#sign-overlay').hidden && !pad.ink) initSignPad();
    });
  }

  /* ------------------------------ iOS 键盘 ----------------------------- */
  function setupViewport() {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const update = () => {
      const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      // 键盘收起时留一点误差容限，避免底部弹层莫名上抬
      root.style.setProperty('--kb', (kb > 60 ? kb : 0) + 'px');
      if (kb > 60 && document.activeElement && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
        const el = document.activeElement;
        setTimeout(() => {
          try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { /* ignore */ }
        }, 60);
      }
    };
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    update();
  }

  /* -------------------------------- 启动 ------------------------------- */
  async function init() {
    load();
    bindEvents();
    setupInstall();
    setupViewport();
    // 横竖屏切换时，空白签名板重新按新尺寸初始化（已落笔则不打断）
    window.addEventListener('resize', () => {
      if ($('#sign-overlay').hidden) return;
      if (pad.ink || pad.drawing) return;
      initSignPad();
    });

    if (!profileComplete(state.profile)) {
      try { history.replaceState({ view: 'onboarding' }, ''); } catch (e) { /* ignore */ }
      renderView('onboarding', false);
    } else {
      try { history.replaceState({ view: 'home' }, ''); } catch (e) { /* ignore */ }
      renderView('home', false);
    }

    if ('serviceWorker' in navigator && !/[?&]nosw=1/.test(location.search)) {
      try {
        await navigator.serviceWorker.register('sw.js', { scope: './' });
      } catch (e) {
        // 本地 http 或隐私模式下注册失败，不影响使用
      }
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
