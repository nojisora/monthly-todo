'use strict';
(() => {
  const STORE_KEY = 'monthly-todo/v1';
  const DATA_VERSION = 2; // 2: 「来年も」を既定でオンにした版
  const UI_KEY = 'monthly-todo/ui';
  const FY_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]; // 年度は4月始まり
  const PRI = {
    1: { label: '高', cls: 'p-high' },
    2: { label: '中', cls: 'p-mid' },
    3: { label: '低', cls: 'p-low' },
  };

  const $ = (s) => document.querySelector(s);
  const el = {
    fyText: $('#fy-text'), fyRange: $('#fy-range'), fyPrev: $('#fy-prev'), fyNext: $('#fy-next'),
    btnToday: $('#btn-today'), btnMenu: $('#btn-menu'), menu: $('#menu'),
    tabs: $('#tabs'), main: $('#main'),
    monthTitle: $('#month-title'), progressText: $('#progress-text'), barFill: $('#bar-fill'),
    listTodo: $('#list-todo'), listDone: $('#list-done'), empty: $('#empty'), allDone: $('#all-done'),
    doneSection: $('#done-section'), todoCount: $('#todo-count'), doneToggle: $('#done-toggle'), doneCount: $('#done-count'),
    fab: $('#fab'), scrim: $('#scrim'), sheet: $('#sheet'), sheetTitle: $('#sheet-title'),
    fTitle: $('#f-title'), fMemo: $('#f-memo'), fMonth: $('#f-month'),
    fCarry: $('#f-carry'), fAll: $('#f-all'), rowAll: $('#row-all'), carryHint: $('#carry-hint'),
    btnDelete: $('#btn-delete'), btnCancel: $('#btn-cancel'),
    toast: $('#toast'), importFile: $('#import-file'),
  };

  // ---------- 日付ユーティリティ ----------
  const fiscalYearOf = (d) => (d.getMonth() + 1 >= 4 ? d.getFullYear() : d.getFullYear() - 1);
  const calYear = (fy, month) => (month >= 4 ? fy : fy + 1);
  const md = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

  let TODAY = todayInfo();
  function todayInfo() { const n = new Date(); return { fy: fiscalYearOf(n), month: n.getMonth() + 1 }; }

  // ---------- データ ----------
  let state = load();
  const uiPref = loadUiPref();
  const ui = { fy: TODAY.fy, month: TODAY.month, editingId: null };

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (d && Array.isArray(d.tasks)) return { version: Number(d.version) || 1, tasks: d.tasks.map(normalize).filter(Boolean) };
      }
    } catch (e) { /* 壊れたデータは無視 */ }
    return { version: DATA_VERSION, tasks: [] };
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { alert('保存できませんでした。端末の空き容量を確認してください。'); }
  }
  function loadUiPref() {
    try { return Object.assign({ doneOpen: true }, JSON.parse(localStorage.getItem(UI_KEY) || '{}')); }
    catch (e) { return { doneOpen: true }; }
  }
  function saveUiPref() { localStorage.setItem(UI_KEY, JSON.stringify(uiPref)); }

  function normalize(t) {
    if (!t || typeof t.title !== 'string' || !t.title.trim()) return null;
    const month = Number(t.month), fy = Number(t.fy);
    if (!(month >= 1 && month <= 12) || !Number.isInteger(fy)) return null;
    return {
      id: String(t.id || uid()),
      fy, month,
      title: t.title.trim().slice(0, 100),
      memo: typeof t.memo === 'string' ? t.memo : '',
      priority: [1, 2, 3].includes(Number(t.priority)) ? Number(t.priority) : 2,
      done: !!t.done,
      doneAt: t.done && t.doneAt ? String(t.doneAt) : null,
      carry: !!t.carry,
      carryId: t.carryId ? String(t.carryId) : null,
      sourceId: t.sourceId ? String(t.sourceId) : null,
      fromPrev: !!t.fromPrev,
      postponedFrom: t.postponedFrom && Number(t.postponedFrom.month) >= 1 && Number(t.postponedFrom.month) <= 12
        ? { fy: Number(t.postponedFrom.fy), month: Number(t.postponedFrom.month) } : null,
      createdAt: Number(t.createdAt) || Date.now(),
    };
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function newTask(p) {
    return normalize(Object.assign({ id: uid(), createdAt: Date.now() }, p));
  }
  const byId = (id) => (id ? state.tasks.find((t) => t.id === id) : undefined);
  const tasksOf = (fy, m) => state.tasks.filter((t) => t.fy === fy && t.month === m);
  const snapshot = () => JSON.stringify(state);

  // 来年度の同じ月にある、同じ内容でまだどこともつながっていない項目
  const findNextMatch = (t) => state.tasks.find((x) => x !== t && !x.sourceId
    && x.fy === t.fy + 1 && x.month === t.month && x.title === t.title);

  // 「来年も」: オンで来年度の同じ月に項目を入れ、オフで外す。
  // 来年度に入れた項目も「来年も」オンのまま作り、毎年くり返す。
  function setCarry(t, on) {
    if (on) {
      t.carry = true;
      if (!byId(t.carryId)) {
        const match = findNextMatch(t);
        if (match) { // すでに同じ項目があれば新しく作らずにつなげる
          match.sourceId = t.id; match.fromPrev = true; t.carryId = match.id;
        } else {
          const c = newTask({
            fy: t.fy + 1, month: t.month, title: t.title, memo: t.memo,
            priority: t.priority, sourceId: t.id, fromPrev: true, carry: true,
          });
          state.tasks.push(c);
          t.carryId = c.id;
        }
      }
      return 'added';
    }
    t.carry = false;
    const c = byId(t.carryId);
    t.carryId = null;
    return removeChain(c);
  }
  // 来年度以降に入れた未実施の項目をたどって取り除く。実施済みの項目は残す
  function removeChain(c) {
    while (c) {
      if (c.done) { c.sourceId = null; return 'kept'; }
      const next = byId(c.carryId);
      state.tasks = state.tasks.filter((x) => x.id !== c.id);
      c = next;
    }
    return 'removed';
  }
  // 「来年も」オンなのに来年度の項目がまだないものを補う。
  // 先の年度まで一度に作りすぎないよう、今年度までの項目だけを対象にする。
  function ensureCopies() {
    let changed = false;
    for (let guard = 0; guard < 20; guard++) {
      const missing = state.tasks.filter((t) => t.carry && t.fy <= TODAY.fy && !byId(t.carryId));
      if (!missing.length) break;
      missing.forEach((t) => { t.carryId = null; setCarry(t, true); });
      changed = true;
    }
    return changed;
  }
  // 来年度に同じ項目がすでにあるものを「来年も」でつなげる
  function linkMatches() {
    for (const t of state.tasks) {
      if (t.carry || byId(t.carryId)) continue;
      const match = findNextMatch(t);
      if (match) { t.carry = true; t.carryId = match.id; match.sourceId = t.id; match.fromPrev = true; }
    }
  }
  // 古い版のデータを新しい版に合わせる（1回だけ）
  function migrate() {
    if (state.version >= DATA_VERSION) return false;
    linkMatches();
    // 前年度から引き継いだ項目は毎年くり返すものなので「来年も」をオンにする
    for (const t of state.tasks) if (t.fromPrev && !t.carry) t.carry = true;
    state.version = DATA_VERSION;
    return true;
  }
  // 編集内容を来年度のコピーにも反映（コピーが未実施の場合のみ）
  function syncCopy(t) {
    const c = byId(t.carryId);
    if (c && !c.done) Object.assign(c, { title: t.title, memo: t.memo, priority: t.priority, month: t.month });
  }
  // 翌月（3月の次は翌年度の4月）
  function nextMonthOf(fy, m) {
    if (m === 3) return { fy: fy + 1, month: 4 };
    return { fy, month: m === 12 ? 1 : m + 1 };
  }
  // 来月に延期。元の月を記録しておく（来年度分のコピーは元の月のまま）
  function postpone(t) {
    if (!t.postponedFrom) t.postponedFrom = { fy: t.fy, month: t.month };
    const n = nextMonthOf(t.fy, t.month);
    t.fy = n.fy;
    t.month = n.month;
    return n;
  }
  const monthLabel = (n, baseFy) => (n.fy !== baseFy ? `${n.fy}年度の${n.month}月` : `${n.month}月`);

  function removeTask(t) {
    const c = byId(t.carryId);
    if (c) c.sourceId = null; // 来年度分は残す
    const src = byId(t.sourceId);
    if (src) { src.carry = false; src.carryId = null; }
    state.tasks = state.tasks.filter((x) => x.id !== t.id);
  }

  // ---------- 描画 ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function render(scrollTab) {
    el.fyText.textContent = `${ui.fy}年度`;
    el.fyRange.textContent = `${ui.fy}/4 〜 ${ui.fy + 1}/3`;
    el.btnToday.hidden = ui.fy === TODAY.fy && ui.month === TODAY.month;

    el.tabs.innerHTML = FY_MONTHS.map((m) => {
      const ts = tasksOf(ui.fy, m);
      const left = ts.filter((t) => !t.done).length;
      const sel = m === ui.month;
      const cur = ui.fy === TODAY.fy && m === TODAY.month;
      const badge = !ts.length ? '' : left === 0
        ? '<span class="badge ok" aria-label="すべて実施済み">✓</span>'
        : `<span class="badge" aria-label="残り${left}件">${left}</span>`;
      const bar = ts.length ? `<span class="tab-bar"><i style="width:${((ts.length - left) / ts.length) * 100}%"></i></span>` : '';
      return `<button type="button" class="tab${sel ? ' sel' : ''}${cur ? ' cur' : ''}" role="tab" aria-selected="${sel}" data-month="${m}"><span class="tab-m">${m}月</span>${badge}${bar}</button>`;
    }).join('');
    if (scrollTab) {
      const s = el.tabs.querySelector('.sel');
      // 画面の高さが足りず月一覧がスクロールする場合も、選んだ月が見えるようにする
      if (s) s.scrollIntoView({ block: 'nearest', behavior: scrollTab === 'smooth' ? 'smooth' : 'auto' });
    }

    const ts = tasksOf(ui.fy, ui.month);
    const todo = ts.filter((t) => !t.done).sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt);
    const done = ts.filter((t) => t.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || ''));

    el.monthTitle.textContent = `${calYear(ui.fy, ui.month)}年${ui.month}月`;
    el.progressText.textContent = ts.length ? `${done.length} / ${ts.length} 完了` : '';
    el.barFill.style.width = ts.length ? `${(done.length / ts.length) * 100}%` : '0%';

    el.listTodo.innerHTML = todo.map(itemHtml).join('');
    el.empty.hidden = ts.length > 0;
    el.allDone.hidden = !(ts.length > 0 && todo.length === 0);

    el.todoCount.textContent = `(${todo.length})`;
    el.doneSection.classList.toggle('is-empty', done.length === 0);
    el.doneCount.textContent = `(${done.length})`;
    el.listDone.innerHTML = done.map(itemHtml).join('');
    el.listDone.hidden = !uiPref.doneOpen;
    el.doneToggle.setAttribute('aria-expanded', String(uiPref.doneOpen));
  }

  function itemHtml(t) {
    const p = PRI[t.priority] || PRI[2];
    const tags = [`<span class="pri">優先度 ${p.label}</span>`];
    const next = `${t.fy + 1}年度`;
    const carryBtn = `<button type="button" class="carry-chip${t.carry ? ' on' : ''}" data-act="carry" aria-pressed="${t.carry}"
        aria-label="${t.carry ? `来年も実施する（タップで${next}から外す）` : `来年は実施しない（タップで${next}に入れる）`}">↻ 来年も実施</button>`;
    if (t.fromPrev) tags.push('<span class="tag">前年度から</span>');
    if (t.postponedFrom) tags.push(`<span class="tag defer-tag">${t.postponedFrom.month}月から延期</span>`);
    if (t.done && t.doneAt) tags.push(`<span class="tag">${md(t.doneAt)} 実施</span>`);
    const deferBtn = t.done ? '' : `<button type="button" class="defer" data-act="defer" aria-label="来月に延期">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path class="stroke" d="M5 12h13M13 6l6 6-6 6"/></svg><span>来月へ</span>
      </button>`;
    return `<li class="task ${p.cls}${t.done ? ' is-done' : ''}" data-id="${esc(t.id)}">
      <button type="button" class="check" data-act="toggle" aria-pressed="${t.done}" aria-label="${t.done ? '未実施に戻す' : '実施済みにする'}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4 4L18.5 7.5"/></svg>
      </button>
      <div class="body" data-act="edit" role="button" tabindex="0">
        <span class="title-row"><span class="title">${esc(t.title)}</span>${carryBtn}</span>
        ${t.memo ? `<span class="memo">${esc(t.memo)}</span>` : ''}
        <span class="meta">${tags.join('')}</span>
      </div>
      ${deferBtn}
    </li>`;
  }

  // ---------- トースト ----------
  let toastTimer;
  function toast(msg, undoSnap) {
    el.toast.innerHTML = `<span>${esc(msg)}</span>${undoSnap ? '<button type="button">元に戻す</button>' : ''}`;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove('show'), 4500);
    if (undoSnap) {
      el.toast.querySelector('button').addEventListener('click', () => {
        state = JSON.parse(undoSnap);
        save(); render();
        el.toast.classList.remove('show');
      });
    }
  }

  // ---------- 一覧の操作 ----------
  function onListClick(e) {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const li = btn.closest('.task');
    const t = byId(li && li.dataset.id);
    if (!t) return;
    if (btn.dataset.act === 'carry') {
      const snap = snapshot();
      const on = !t.carry;
      const res = setCarry(t, on);
      save(); render();
      const next = `${t.fy + 1}年度の${t.month}月`;
      toast(on ? `${next}にも入れました`
        : res === 'kept' ? `来年も実施をオフにしました（${next}分は実施済みのため残しています）`
          : `${next}から外しました`, snap);
      return;
    }
    if (btn.dataset.act === 'toggle') {
      const snap = snapshot();
      li.classList.toggle('checking', !t.done);
      if (t.done) li.classList.remove('is-done');
      setTimeout(() => {
        t.done = !t.done;
        t.doneAt = t.done ? new Date().toISOString() : null;
        save(); render();
        toast(t.done ? '実施済みにしました' : '未実施に戻しました', snap);
      }, 220);
    } else if (btn.dataset.act === 'defer') {
      const snap = snapshot();
      const baseFy = t.fy;
      li.classList.add('deferring');
      setTimeout(() => {
        const n = postpone(t);
        save(); render();
        toast(`${monthLabel(n, baseFy)}に延期しました`, snap);
      }, 220);
    } else {
      openSheet(t);
    }
  }
  el.listTodo.addEventListener('click', onListClick);
  el.listDone.addEventListener('click', onListClick);

  el.doneToggle.addEventListener('click', () => {
    uiPref.doneOpen = !uiPref.doneOpen;
    saveUiPref(); render();
  });

  // ---------- 年度・月の切り替え ----------
  el.tabs.addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (!b) return;
    ui.month = Number(b.dataset.month);
    render('smooth');
  });
  el.fyPrev.addEventListener('click', () => { ui.fy--; render(true); });
  el.fyNext.addEventListener('click', () => { ui.fy++; render(true); });
  el.btnToday.addEventListener('click', () => { ui.fy = TODAY.fy; ui.month = TODAY.month; render('smooth'); });

  function stepMonth(d) {
    let i = FY_MONTHS.indexOf(ui.month) + d;
    if (i >= 12) { ui.fy++; i = 0; } else if (i < 0) { ui.fy--; i = 11; }
    ui.month = FY_MONTHS[i];
    render('smooth');
  }
  // 左右スワイプで前月・翌月へ
  let sx = 0, sy = 0, st = 0;
  el.main.addEventListener('touchstart', (e) => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; st = Date.now(); }, { passive: true });
  el.main.addEventListener('touchend', (e) => {
    const p = e.changedTouches[0];
    const dx = p.clientX - sx, dy = p.clientY - sy;
    if (Date.now() - st < 600 && Math.abs(dx) > 70 && Math.abs(dy) < Math.abs(dx) * 0.5) stepMonth(dx < 0 ? 1 : -1);
  }, { passive: true });

  // キーボード（タブレット用）: ← → で月を移動、N で追加
  document.addEventListener('keydown', (e) => {
    if (sheetOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (e.key === 'ArrowRight') { stepMonth(1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { stepMonth(-1); e.preventDefault(); }
    else if (e.key === 'n' || e.key === 'N') { openSheet(null); e.preventDefault(); }
  });

  // ---------- 入力シート ----------
  const sheetOpen = () => el.sheet.classList.contains('open');

  function openSheet(task) {
    closeMenu();
    ui.editingId = task ? task.id : null;
    const fy = task ? task.fy : ui.fy;
    el.sheetTitle.textContent = task ? 'やることを編集' : 'やることを追加';
    el.fTitle.value = task ? task.title : '';
    el.fTitle.classList.remove('invalid');
    el.fMemo.value = task ? task.memo : '';
    const pri = String(task ? task.priority : 2);
    el.sheet.querySelectorAll('input[name="priority"]').forEach((r) => { r.checked = r.value === pri; });
    el.fMonth.innerHTML = FY_MONTHS.map((m) => `<option value="${m}">${calYear(fy, m)}年${m}月</option>`).join('');
    el.fMonth.value = String(task ? task.month : ui.month);
    el.fMonth.disabled = false;
    el.fCarry.checked = task ? task.carry : true; // 新しい項目は「来年も実施」オンが既定
    el.carryHint.textContent = `${fy + 1}年度の同じ月にも追加します`;
    el.fAll.checked = false;
    el.rowAll.hidden = !!task;
    el.btnDelete.hidden = !task;

    el.sheet.classList.add('open');
    el.sheet.setAttribute('aria-hidden', 'false');
    el.scrim.classList.add('show');
    history.pushState({ sheet: true }, '');
    if (!task) setTimeout(() => el.fTitle.focus(), 260);
  }
  function closeSheet(viaPop) {
    if (!sheetOpen()) return;
    el.sheet.classList.remove('open');
    el.sheet.setAttribute('aria-hidden', 'true');
    el.scrim.classList.remove('show');
    if (document.activeElement) document.activeElement.blur();
    ui.editingId = null;
    if (!viaPop && history.state && history.state.sheet) history.back();
  }

  el.fab.addEventListener('click', () => openSheet(null));
  el.btnCancel.addEventListener('click', () => closeSheet());
  el.scrim.addEventListener('click', () => closeSheet());
  el.fAll.addEventListener('change', () => { el.fMonth.disabled = el.fAll.checked; });
  el.fTitle.addEventListener('input', () => el.fTitle.classList.remove('invalid'));
  window.addEventListener('popstate', () => { closeSheet(true); closeMenu(); }); // Androidの戻るボタンで閉じる

  el.sheet.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = el.fTitle.value.trim();
    if (!title) { el.fTitle.classList.add('invalid'); el.fTitle.focus(); return; }
    const priority = Number(el.sheet.querySelector('input[name="priority"]:checked').value);
    const memo = el.fMemo.value.trim();
    const month = Number(el.fMonth.value);
    const carry = el.fCarry.checked;
    const snap = snapshot();
    let msg;

    const t = byId(ui.editingId);
    if (t) {
      const moved = t.month !== month;
      Object.assign(t, { title, memo, priority, month });
      syncCopy(t);
      if (carry !== t.carry) setCarry(t, carry);
      msg = moved ? `${month}月へ移動しました` : '保存しました';
    } else {
      const months = el.fAll.checked ? FY_MONTHS : [month];
      for (const m of months) {
        const n = newTask({ fy: ui.fy, month: m, title, memo, priority });
        state.tasks.push(n);
        if (carry) setCarry(n, true);
      }
      msg = (months.length > 1 ? '12か月分を追加しました' : '追加しました') + (carry ? '（来年度にも追加）' : '');
      if (months.length === 1) ui.month = month;
    }
    save();
    closeSheet();
    render(true);
    toast(msg, snap);
  });

  el.btnDelete.addEventListener('click', () => {
    const t = byId(ui.editingId);
    if (!t) return;
    const snap = snapshot();
    removeTask(t);
    save();
    closeSheet();
    render();
    toast('削除しました', snap);
  });

  // ---------- 表（CSV）の書き出し ----------
  function csvCell(v) {
    let s = v == null ? '' : String(v);
    if (/^[=+@]/.test(s)) s = `'${s}`; // 表計算ソフトで数式として扱われないように
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function buildCsv() {
    const ymdSlash = (iso) => { const d = new Date(iso); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
    const rows = [['年度', '年月', '内容', '優先度', '状態', '実施日', '来年度も実施', '延期元', 'メモ']];
    const sorted = state.tasks.slice().sort((a, b) =>
      a.fy - b.fy || FY_MONTHS.indexOf(a.month) - FY_MONTHS.indexOf(b.month)
      || Number(a.done) - Number(b.done) || a.priority - b.priority || a.createdAt - b.createdAt);
    for (const t of sorted) {
      rows.push([
        `${t.fy}年度`,
        `${calYear(t.fy, t.month)}年${t.month}月`,
        t.title,
        (PRI[t.priority] || PRI[2]).label,
        t.done ? '実施済み' : '未実施',
        t.done && t.doneAt ? ymdSlash(t.doneAt) : '',
        t.carry ? '○' : '',
        t.postponedFrom ? `${calYear(t.postponedFrom.fy, t.postponedFrom.month)}年${t.postponedFrom.month}月` : '',
        t.memo,
      ]);
    }
    // 先頭にBOMを付けて Excel でも文字化けしないようにする
    return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
  function downloadBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function exportCsv() {
    if (!state.tasks.length) { toast('書き出す項目がありません'); return; }
    const name = `yarukoto-${ymd(new Date())}.csv`;
    const blob = new Blob([buildCsv()], { type: 'text/csv' });
    const file = new File([blob], name, { type: 'text/csv' });
    // スマホ・タブレットでは共有画面を開き、Googleドライブやメールに直接送れるようにする
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: '毎月のやることリスト' });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return; // 共有をキャンセルした
      }
    }
    downloadBlob(blob, name);
    toast(`${name} を保存しました`);
  }

  // ---------- メニュー ----------
  function closeMenu() { el.menu.hidden = true; }
  el.btnMenu.addEventListener('click', (e) => { e.stopPropagation(); el.menu.hidden = !el.menu.hidden; });
  document.addEventListener('click', (e) => { if (!el.menu.hidden && !el.menu.contains(e.target)) closeMenu(); });

  el.menu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cmd]');
    if (!b) return;
    closeMenu();
    const cmd = b.dataset.cmd;
    if (cmd === 'carry-all') {
      const targets = tasksOf(ui.fy, ui.month).filter((t) => !t.carry);
      if (!targets.length) { toast('この月の項目はすべて来年度にも追加済みです'); return; }
      const snap = snapshot();
      targets.forEach((t) => setCarry(t, true));
      save(); render();
      toast(`${targets.length}件を${ui.fy + 1}年度にも追加しました`, snap);
    } else if (cmd === 'defer-all') {
      const targets = tasksOf(ui.fy, ui.month).filter((t) => !t.done);
      if (!targets.length) { toast('延期する未実施の項目はありません'); return; }
      const snap = snapshot();
      const baseFy = ui.fy;
      let n;
      targets.forEach((t) => { n = postpone(t); });
      save(); render();
      toast(`${targets.length}件を${monthLabel(n, baseFy)}に延期しました`, snap);
    } else if (cmd === 'csv') {
      exportCsv();
    } else if (cmd === 'export') {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      downloadBlob(blob, `yarukoto-backup-${ymd(new Date())}.json`);
      toast('バックアップを保存しました');
    } else if (cmd === 'import' || cmd === 'merge') {
      importMode = cmd;
      el.importFile.click();
    }
  });

  // 今のデータを残したまま、ファイルの項目を追加する。
  // 同じ年度・同じ月・同じ内容の項目はすでにあるものとして追加しない。
  function mergeTasks(incoming) {
    const key = (t) => `${t.fy}-${t.month}-${t.title}`;
    const exists = new Set(state.tasks.map(key));
    let added = 0, skipped = 0;
    for (const raw of incoming) {
      const t = normalize(Object.assign({}, raw, { id: uid(), carryId: null, sourceId: null }));
      if (!t) continue;
      if (exists.has(key(t))) { skipped++; continue; }
      const wantCarry = t.carry;
      t.carry = false;
      state.tasks.push(t);
      exists.add(key(t));
      added++;
      if (wantCarry) {
        setCarry(t, true); // 来年度に同じ項目があればつなげ、なければ作る
        exists.add(`${t.fy + 1}-${t.month}-${t.title}`);
      }
    }
    linkMatches();
    ensureCopies();
    return { added, skipped };
  }

  let importMode = 'import';
  el.importFile.addEventListener('change', async () => {
    const f = el.importFile.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d || !Array.isArray(d.tasks)) throw new Error('format');
      const tasks = d.tasks.map(normalize).filter(Boolean);
      const snap = snapshot();
      if (importMode === 'merge') {
        if (!confirm(`${tasks.length}件の項目を今のデータに追加します。\n（同じ月に同じ内容がすでにある項目は追加しません）\nよろしいですか？`)) return;
        const { added, skipped } = mergeTasks(d.tasks);
        save(); render(true);
        toast(`${added}件を追加しました${skipped ? `（${skipped}件は登録済み）` : ''}`, snap);
      } else {
        if (!confirm(`バックアップ（${tasks.length}件）で現在のデータを置き換えます。よろしいですか？`)) return;
        state = { version: Number(d.version) || 1, tasks };
        migrate();
        ensureCopies();
        save(); render(true);
        toast('バックアップから復元しました', snap);
      }
    } catch (err) {
      alert('ファイルを読み込めませんでした。');
    } finally {
      el.importFile.value = '';
    }
  });

  // ---------- 起動 ----------
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const t = todayInfo();
    if (t.fy !== TODAY.fy || t.month !== TODAY.month) {
      TODAY = t;
      if (ensureCopies()) save(); // 年度が変わったら、新しい年度の項目の「来年」分を用意する
      render();
    }
  });

  const migrated = migrate();
  const filled = ensureCopies();
  if (migrated || filled) save();
  render(true);

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
