(() => {
  'use strict';

  // ---------- 定数・状態 ----------
  const STORE_KEY = 'calendar.events.v1';
  const SETTINGS_KEY = 'calendar.settings.v1';
  const COLORS = ['#2f6fe4', '#16a085', '#e67e22', '#d93a3a', '#8e44ad', '#c0398b', '#5d6d7e', '#b8860b'];
  const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  const REPEAT_LABEL = { none: '', daily: '毎日', weekly: '毎週', monthly: '毎月', yearly: '毎年' };
  const MAX_CHIPS = 3;
  const BATCH = 3; // 一度に足す月数

  let events = load(STORE_KEY, []);
  const settings = Object.assign({ weekStart: 0, showHolidays: true }, load(SETTINGS_KEY, {}));

  const $ = (s) => document.querySelector(s);
  const monthsEl = $('#months');
  let firstMonth, lastMonth; // {y, m}（m: 0-11）
  let editing = null;        // 編集中の予定（新規なら null）
  let editingDate = null;    // 「この日だけ削除」用の日付
  let openDay = null;        // 日の一覧で開いている日付

  function load(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
  }
  function saveEvents() { localStorage.setItem(STORE_KEY, JSON.stringify(events)); }
  function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }

  // ---------- 日付ヘルパー ----------
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const addMonth = ({ y, m }, n) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; };
  const monthId = ({ y, m }) => `m-${y}-${pad(m + 1)}`;
  const todayStr = () => ymd(new Date());
  function fmtDate(s, withWeek = true) {
    const d = parse(s);
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日` + (withWeek ? `（${WEEK[d.getDay()]}）` : '');
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------- 予定の展開 ----------
  // 予定 ev が日付 day（YYYY-MM-DD）にかかるか。かかるなら、その回の開始日を返す
  function occurrenceStart(ev, day) {
    const len = diffDays(ev.start, ev.end);
    for (let k = 0; k <= len; k++) {
      const s = addDays(day, -k);
      if (s < ev.start) break;
      if (ev.repeat !== 'none' && ev.until && s > ev.until) continue;
      if (ev.exdates && ev.exdates.includes(s)) continue;
      if (matchesRule(ev, s)) return s;
    }
    return null;
  }
  function matchesRule(ev, s) {
    if (s === ev.start) return true;
    const a = parse(ev.start), b = parse(s);
    switch (ev.repeat) {
      case 'daily': return true;
      case 'weekly': return a.getDay() === b.getDay();
      case 'monthly': return a.getDate() === b.getDate();
      case 'yearly': return a.getDate() === b.getDate() && a.getMonth() === b.getMonth();
      default: return false;
    }
  }
  function eventsOn(day) {
    const list = [];
    for (const ev of events) {
      if (ev.start > day) continue;
      if (ev.repeat === 'none' && ev.end < day) continue;
      const s = occurrenceStart(ev, day);
      if (s) list.push({ ev, occStart: s });
    }
    // 終日 → 複数日 → 時刻順
    list.sort((x, y) => {
      const ax = x.ev.allDay ? 0 : 1, ay = y.ev.allDay ? 0 : 1;
      if (ax !== ay) return ax - ay;
      return (x.ev.startTime || '').localeCompare(y.ev.startTime || '') || x.ev.title.localeCompare(y.ev.title, 'ja');
    });
    return list;
  }
  function timeLabel(ev, day, occStart) {
    if (ev.allDay) return '終日';
    const len = diffDays(ev.start, ev.end);
    const occEnd = addDays(occStart, len);
    if (len === 0) return `${ev.startTime || ''}${ev.endTime ? '–' + ev.endTime : ''}`;
    if (day === occStart) return `${ev.startTime}〜`;
    if (day === occEnd) return `〜${ev.endTime}`;
    return '終日';
  }

  // ---------- 描画 ----------
  function renderWeekHead() {
    const wh = $('#weekhead');
    wh.innerHTML = '';
    for (let i = 0; i < 7; i++) {
      const w = (i + settings.weekStart) % 7;
      const div = document.createElement('div');
      div.textContent = WEEK[w];
      if (w === 0) div.className = 'sun';
      if (w === 6) div.className = 'sat';
      wh.appendChild(div);
    }
  }

  function buildMonth(ym) {
    const sec = document.createElement('section');
    sec.className = 'month';
    sec.id = monthId(ym);
    sec.dataset.y = ym.y; sec.dataset.m = ym.m;
    fillMonth(sec);
    return sec;
  }

  function fillMonth(sec) {
    const y = +sec.dataset.y, m = +sec.dataset.m;
    const today = todayStr();
    const first = new Date(y, m, 1);
    const days = new Date(y, m + 1, 0).getDate();
    const lead = (first.getDay() - settings.weekStart + 7) % 7;

    let html = `<h2>${m + 1}月 <span class="y">${y}年</span></h2><div class="grid">`;
    for (let i = 0; i < lead; i++) html += '<div class="day blank"></div>';
    for (let d = 1; d <= days; d++) {
      const key = `${y}-${pad(m + 1)}-${pad(d)}`;
      const w = new Date(y, m, d).getDay();
      const hol = settings.showHolidays ? JPHolidays.get(key) : null;
      const cls = ['day'];
      if (w === 0) cls.push('sun');
      if (w === 6) cls.push('sat');
      if (hol) cls.push('holiday');
      if (key === today) cls.push('today');
      else if (key < today) cls.push('past');

      const list = eventsOn(key);
      let chips = '';
      list.slice(0, MAX_CHIPS).forEach(({ ev, occStart }) => {
        const multi = ev.start !== ev.end;
        const timed = !ev.allDay && !multi;
        chips += `<button class="chip${timed ? ' timed' : ''}" style="background:${ev.color};--c:${ev.color}" data-ev="${ev.id}" data-day="${key}" title="${esc(ev.title)}">`
          + (timed && ev.startTime ? `<span class="t">${ev.startTime}</span>` : '')
          + `${esc(ev.title)}</button>`;
      });
      if (list.length > MAX_CHIPS) chips += `<span class="more">他 ${list.length - MAX_CHIPS} 件</span>`;

      html += `<div class="${cls.join(' ')}" data-date="${key}" role="button" tabindex="0" aria-label="${fmtDate(key)}${hol ? ' ' + hol : ''} 予定${list.length}件">`
        + `<div class="top"><span class="num">${d}</span>${hol ? `<span class="hname">${hol}</span>` : ''}</div>${chips}</div>`;
    }
    const trail = (7 - ((lead + days) % 7)) % 7;
    for (let i = 0; i < trail; i++) html += '<div class="day blank"></div>';
    html += '</div>';
    sec.innerHTML = html;
  }

  function appendMonths(n) {
    for (let i = 0; i < n; i++) {
      lastMonth = addMonth(lastMonth, 1);
      monthsEl.appendChild(buildMonth(lastMonth));
    }
  }
  function prependMonths(n) {
    const before = document.documentElement.scrollHeight;
    const frag = document.createDocumentFragment();
    const list = [];
    for (let i = 0; i < n; i++) { firstMonth = addMonth(firstMonth, -1); list.unshift(buildMonth(firstMonth)); }
    list.forEach((s) => frag.appendChild(s));
    monthsEl.prepend(frag);
    window.scrollBy(0, document.documentElement.scrollHeight - before); // 見ている位置を保つ
  }

  // 指定の月を中心に描き直してそこへスクロール
  function resetAround(ym, smooth = false) {
    monthsEl.innerHTML = '';
    firstMonth = addMonth(ym, -2);
    lastMonth = addMonth(firstMonth, -1);
    appendMonths(2 + 1 + 4);
    scrollToMonth(ym, smooth);
  }
  function scrollToMonth(ym, smooth = true) {
    let sec = document.getElementById(monthId(ym));
    if (!sec) { resetAround(ym); return; }
    const offset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h'))
      + parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--week-h'));
    const top = sec.getBoundingClientRect().top + window.scrollY - offset - 4;
    // 遠い月へはすぐ移動。スムーズに動いている間は月を足さない（足すと行き先がずれるため）
    if (Math.abs(top - window.scrollY) > window.innerHeight * 3) smooth = false;
    cancelAnimationFrame(jumpRaf);
    clearTimeout(jumpTimer);
    if (!smooth || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      jumping = false;
      window.scrollTo(0, top);
      return;
    }
    // 自前のアニメーション（ブラウザのスムーズスクロールは連続で呼ぶと止まることがあるため）
    jumping = true;
    const from = window.scrollY, dist = top - from, t0 = performance.now(), dur = 380;
    const done = () => { cancelAnimationFrame(jumpRaf); clearTimeout(jumpTimer); window.scrollTo(0, top); jumping = false; updateLabel(); fillEdges(); };
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      window.scrollTo(0, from + dist * (1 - Math.pow(1 - p, 3)));
      if (p < 1) jumpRaf = requestAnimationFrame(step); else done();
    };
    jumpRaf = requestAnimationFrame(step);
    jumpTimer = setTimeout(done, dur + 300); // タブが裏にあって描画が止まっても必ず着く
  }
  let jumping = false, jumpTimer, jumpRaf;
  function fillEdges() {
    if (jumping) return;
    const doc = document.documentElement;
    if (doc.scrollHeight - (window.scrollY + window.innerHeight) < 1200) appendMonths(BATCH);
    if (window.scrollY < 600) prependMonths(BATCH);
  }
  function rerenderAll() {
    // 現在見ている月を基準に、高さが変わっても位置がずれないようにする
    const cur = currentMonthSection();
    const before = cur ? cur.getBoundingClientRect().top : 0;
    monthsEl.querySelectorAll('.month').forEach(fillMonth);
    if (cur) window.scrollBy(0, cur.getBoundingClientRect().top - before);
    updateLabel();
  }

  function currentMonthSection() {
    const line = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) + 60;
    for (const sec of monthsEl.children) {
      if (sec.getBoundingClientRect().bottom > line) return sec;
    }
    return null;
  }
  function currentMonth() {
    const sec = currentMonthSection();
    return sec ? { y: +sec.dataset.y, m: +sec.dataset.m } : null;
  }
  function updateLabel() {
    const ym = currentMonth();
    if (!ym) return;
    $('#current-label').textContent = `${ym.y}年${ym.m + 1}月`;
    $('#jump-month').value = `${ym.y}-${pad(ym.m + 1)}`;
  }

  // 上下の端に近づいたら月を足す（無限スクロール）
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting || jumping) continue;
      if (e.target.id === 'sentinel-bottom') appendMonths(BATCH);
      else if (e.target.id === 'sentinel-top') prependMonths(BATCH);
    }
  }, { rootMargin: '800px 0px' });

  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      updateLabel();
      fillEdges(); // 端まで来ていたら（オブザーバーが反応しないとき用）追加
    });
  }, { passive: true });

  // ---------- 日の一覧 ----------
  const dayDialog = $('#day-dialog');
  function openDayDialog(day) {
    openDay = day;
    $('#day-title').textContent = fmtDate(day);
    $('#day-holiday').textContent = (settings.showHolidays && JPHolidays.get(day)) || '';
    const ul = $('#day-list');
    const list = eventsOn(day);
    ul.innerHTML = list.length ? '' : '<li class="empty">予定はありません</li>';
    for (const { ev, occStart } of list) {
      const li = document.createElement('li');
      li.innerHTML = `<button style="--c:${ev.color}" data-ev="${ev.id}" data-day="${day}">`
        + `<span class="when">${esc(timeLabel(ev, day, occStart))}</span>`
        + `<span><span class="ttl">${esc(ev.title)}</span>`
        + (ev.start !== ev.end ? ` <span class="rep">${fmtDate(occStart, false)}〜${fmtDate(addDays(occStart, diffDays(ev.start, ev.end)), false)}</span>` : '')
        + (ev.repeat !== 'none' ? ` <span class="rep">↻ ${REPEAT_LABEL[ev.repeat]}</span>` : '')
        + (ev.memo ? `<div class="memo">${esc(ev.memo)}</div>` : '')
        + `</span></button>`;
      ul.appendChild(li);
    }
    if (!dayDialog.open) dayDialog.showModal();
  }
  $('#day-add').addEventListener('click', () => { dayDialog.close(); openEventDialog(null, openDay); });
  $('#day-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ev]');
    if (!b) return;
    dayDialog.close();
    openEventDialog(events.find((x) => x.id === b.dataset.ev), b.dataset.day);
  });

  // ---------- 予定の編集 ----------
  const evDialog = $('#event-dialog');
  const form = $('#event-form');
  const colorsEl = $('#colors');
  colorsEl.innerHTML = COLORS.map((c, i) =>
    `<label title="色${i + 1}"><input type="radio" name="color" value="${c}"><span style="background:${c}"></span></label>`).join('');

  function syncFormState() {
    const allDay = form.allDay.checked;
    form.startTime.disabled = form.endTime.disabled = allDay;
    form.querySelectorAll('.field.time').forEach((f) => (f.style.visibility = allDay ? 'hidden' : 'visible'));
    $('#until-field').style.visibility = form.repeat.value === 'none' ? 'hidden' : 'visible';
  }
  form.allDay.addEventListener('change', syncFormState);
  form.repeat.addEventListener('change', syncFormState);
  // 開始日を動かしたら終了日も同じだけずらす
  let prevStart = '';
  form.start.addEventListener('focus', () => (prevStart = form.start.value));
  form.start.addEventListener('change', () => {
    if (prevStart && form.end.value) {
      const len = diffDays(prevStart, form.end.value);
      form.end.value = addDays(form.start.value, Math.max(0, len));
    } else if (!form.end.value || form.end.value < form.start.value) form.end.value = form.start.value;
    prevStart = form.start.value;
  });
  form.startTime.addEventListener('change', () => {
    if (!form.startTime.value) return;
    if (!form.endTime.value || (form.start.value === form.end.value && form.endTime.value <= form.startTime.value)) {
      const [h, mi] = form.startTime.value.split(':').map(Number);
      form.endTime.value = `${pad(Math.min(23, h + 1))}:${pad(h + 1 > 23 ? 59 : mi)}`;
    }
  });

  function openEventDialog(ev, day) {
    editing = ev || null;
    editingDate = day || null;
    $('#form-error').textContent = '';
    $('#event-dialog-title').textContent = ev ? '予定を編集' : '新しい予定';
    $('#del-group').style.display = ev ? '' : 'none';
    $('#btn-delete-one').style.display = ev && ev.repeat !== 'none' ? '' : 'none';
    const d = day || todayStr();
    if (ev) {
      form.title.value = ev.title;
      form.allDay.checked = ev.allDay;
      // 繰り返しの予定はクリックした回の日付ではなく、元の予定の日付を編集する
      form.start.value = ev.start; form.end.value = ev.end;
      form.startTime.value = ev.startTime || ''; form.endTime.value = ev.endTime || '';
      form.repeat.value = ev.repeat; form.until.value = ev.until || '';
      form.memo.value = ev.memo || '';
      (form.querySelector(`input[name=color][value="${ev.color}"]`) || form.color[0]).checked = true;
    } else {
      form.reset();
      form.start.value = form.end.value = d;
      const now = new Date();
      const h = Math.min(22, now.getHours() + 1);
      form.startTime.value = `${pad(h)}:00`; form.endTime.value = `${pad(h + 1)}:00`;
      form.repeat.value = 'none';
      form.color[0].checked = true;
    }
    syncFormState();
    evDialog.showModal();
    form.title.focus();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const f = form;
    const title = f.title.value.trim();
    const err = (msg) => { $('#form-error').textContent = msg; };
    if (!title) return err('タイトルを入力してください');
    if (!f.start.value || !f.end.value) return err('日付を入力してください');
    if (f.end.value < f.start.value) return err('終了日は開始日より後にしてください');
    const allDay = f.allDay.checked;
    if (!allDay) {
      if (!f.startTime.value) return err('開始時刻を入力するか「終日」にしてください');
      if (f.start.value === f.end.value && f.endTime.value && f.endTime.value < f.startTime.value)
        return err('終了時刻は開始時刻より後にしてください');
    }
    if (f.repeat.value !== 'none' && f.until.value && f.until.value < f.start.value)
      return err('繰り返しの終了日は開始日より後にしてください');

    const data = {
      title,
      allDay,
      start: f.start.value,
      end: f.end.value,
      startTime: allDay ? '' : f.startTime.value,
      endTime: allDay ? '' : (f.endTime.value || f.startTime.value),
      repeat: f.repeat.value,
      until: f.repeat.value === 'none' ? '' : f.until.value,
      color: (f.querySelector('input[name=color]:checked') || {}).value || COLORS[0],
      memo: f.memo.value.trim(),
    };
    if (editing) {
      Object.assign(editing, data);
      toast('予定を更新しました');
    } else {
      events.push(Object.assign({ id: uid(), exdates: [] }, data));
      toast('予定を追加しました');
    }
    saveEvents();
    evDialog.close();
    rerenderAll();
  });

  $('#btn-delete').addEventListener('click', () => {
    if (!editing) return;
    const msg = editing.repeat !== 'none'
      ? `「${editing.title}」の繰り返しをすべて削除しますか？`
      : `「${editing.title}」を削除しますか？`;
    if (!confirm(msg)) return;
    const removed = editing;
    events = events.filter((x) => x !== removed);
    saveEvents(); evDialog.close(); rerenderAll();
    toast('予定を削除しました', () => { events.push(removed); saveEvents(); rerenderAll(); });
  });
  $('#btn-delete-one').addEventListener('click', () => {
    if (!editing || !editingDate) return;
    const occ = occurrenceStart(editing, editingDate);
    if (!occ) return;
    const ev = editing;
    ev.exdates = ev.exdates || [];
    ev.exdates.push(occ);
    saveEvents(); evDialog.close(); rerenderAll();
    toast(`${fmtDate(occ, false)} の回を削除しました`, () => {
      ev.exdates = ev.exdates.filter((x) => x !== occ); saveEvents(); rerenderAll();
    });
  });

  // ---------- 閉じる・トースト ----------
  document.querySelectorAll('[data-close]').forEach((b) =>
    b.addEventListener('click', () => b.closest('dialog').close()));
  document.querySelectorAll('dialog').forEach((d) =>
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); })); // 背景クリックで閉じる

  let toastTimer;
  function toast(msg, undo) {
    const t = $('#toast');
    t.innerHTML = esc(msg) + (undo ? ' <button class="ghost" style="color:inherit;text-decoration:underline">元に戻す</button>' : '');
    t.hidden = false;
    if (undo) t.querySelector('button').onclick = () => { undo(); t.hidden = true; };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 5000);
  }

  // ---------- カレンダー上のクリック ----------
  monthsEl.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (chip) { openEventDialog(events.find((x) => x.id === chip.dataset.ev), chip.dataset.day); return; }
    const day = e.target.closest('.day[data-date]');
    if (day) openDayDialog(day.dataset.date);
  });
  monthsEl.addEventListener('dblclick', (e) => {
    const day = e.target.closest('.day[data-date]');
    if (day && !e.target.closest('.chip')) { dayDialog.close(); openEventDialog(null, day.dataset.date); }
  });
  monthsEl.addEventListener('keydown', (e) => {
    const day = e.target.closest('.day[data-date]');
    if (day && (e.key === 'Enter' || e.key === ' ') && e.target === day) { e.preventDefault(); openDayDialog(day.dataset.date); }
  });

  // ---------- ヘッダー ----------
  const goToday = () => {
    const d = new Date();
    scrollToMonth({ y: d.getFullYear(), m: d.getMonth() });
    // 今日のマスを一瞬強調
    setTimeout(() => {
      const cell = document.querySelector(`.day[data-date="${todayStr()}"]`);
      if (cell) cell.animate([{ boxShadow: 'inset 0 0 0 3px var(--accent)' }, { boxShadow: 'inset 0 0 0 0 transparent' }], { duration: 1200 });
    }, 400);
  };
  $('#btn-today').addEventListener('click', goToday);
  $('#btn-prev').addEventListener('click', () => scrollToMonth(addMonth(currentMonth(), -1)));
  $('#btn-next').addEventListener('click', () => scrollToMonth(addMonth(currentMonth(), 1)));
  $('#btn-new').addEventListener('click', () => openEventDialog(null, todayStr()));
  $('#jump-month').addEventListener('change', (e) => {
    if (!e.target.value) return;
    const [y, m] = e.target.value.split('-').map(Number);
    scrollToMonth({ y, m: m - 1 });
  });

  // メニュー
  const menu = $('#menu');
  $('#btn-menu').addEventListener('click', (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true;
    if (!e.target.closest('.search')) $('#search-results').hidden = true;
  });
  $('#week-start').value = String(settings.weekStart);
  $('#week-start').addEventListener('change', (e) => {
    settings.weekStart = +e.target.value; saveSettings(); renderWeekHead(); rerenderAll();
  });
  $('#show-holidays').checked = settings.showHolidays;
  $('#show-holidays').addEventListener('change', (e) => {
    settings.showHolidays = e.target.checked; saveSettings(); rerenderAll();
  });
  $('#btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'calendar', version: 1, events }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `calendar-${todayStr()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    menu.hidden = true;
  });
  $('#btn-import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const list = Array.isArray(data) ? data : data.events;
      if (!Array.isArray(list)) throw new Error();
      const valid = list.filter((x) => x && typeof x.title === 'string' && /^\d{4}-\d\d-\d\d$/.test(x.start || ''))
        .map((x) => ({
          id: x.id || uid(), title: x.title, allDay: !!x.allDay, start: x.start, end: x.end && x.end >= x.start ? x.end : x.start,
          startTime: x.startTime || '', endTime: x.endTime || '', repeat: REPEAT_LABEL[x.repeat] !== undefined ? x.repeat : 'none',
          until: x.until || '', color: x.color || COLORS[0], memo: x.memo || '', exdates: Array.isArray(x.exdates) ? x.exdates : [],
        }));
      const ids = new Set(events.map((x) => x.id));
      const added = valid.filter((x) => !ids.has(x.id));
      events.push(...added);
      saveEvents(); rerenderAll();
      toast(`${added.length} 件の予定を読み込みました`);
    } catch {
      toast('読み込めませんでした（形式が違います）');
    }
    menu.hidden = true;
  });

  // 検索
  const search = $('#search'), results = $('#search-results');
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    if (!q) { results.hidden = true; return; }
    const hits = events
      .filter((ev) => ev.title.toLowerCase().includes(q) || (ev.memo || '').toLowerCase().includes(q))
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 50);
    results.innerHTML = hits.length
      ? hits.map((ev) => `<button data-ev="${ev.id}"><span style="color:${ev.color}">●</span> ${esc(ev.title)}`
        + `<div class="sr-date">${fmtDate(ev.start)}${ev.repeat !== 'none' ? ' ↻ ' + REPEAT_LABEL[ev.repeat] : ''}</div></button>`).join('')
      : '<p class="empty">見つかりませんでした</p>';
    results.hidden = false;
  });
  search.addEventListener('focus', () => { if (search.value.trim()) search.dispatchEvent(new Event('input')); });
  results.addEventListener('click', (e) => {
    const b = e.target.closest('[data-ev]');
    if (!b) return;
    const ev = events.find((x) => x.id === b.dataset.ev);
    results.hidden = true;
    const d = parse(ev.start);
    scrollToMonth({ y: d.getFullYear(), m: d.getMonth() });
    setTimeout(() => openDayDialog(ev.start), 350);
  });

  // キーボード
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select') || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 't' || e.key === 'T') goToday();
    else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openEventDialog(null, todayStr()); }
    else if (e.key === 'ArrowLeft') scrollToMonth(addMonth(currentMonth(), -1));
    else if (e.key === 'ArrowRight') scrollToMonth(addMonth(currentMonth(), 1));
    else if (e.key === 'Escape') { menu.hidden = true; results.hidden = true; }
  });

  // 日付が変わったら「今日」の表示を更新
  let lastToday = todayStr();
  setInterval(() => { if (todayStr() !== lastToday) { lastToday = todayStr(); rerenderAll(); } }, 60000);

  // ---------- 開始 ----------
  renderWeekHead();
  const now = new Date();
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  resetAround({ y: now.getFullYear(), m: now.getMonth() });
  updateLabel();
  // フォントなどの読み込みで高さが変わるので、読み込み完了後にもう一度今月へ合わせる
  window.addEventListener('load', () => { scrollToMonth({ y: now.getFullYear(), m: now.getMonth() }, false); updateLabel(); });
  io.observe($('#sentinel-top'));
  io.observe($('#sentinel-bottom'));
})();
