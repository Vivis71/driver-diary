(function () {
'use strict';
/* ===== Облачная база (Supabase) =====
   Сюда вставляется ТОЛЬКО publishable key (sb_publishable_…). Секретные ключи и service_role сюда не писать. */
var SB_URL = 'https://bwgjadqhoesthaonqeys.supabase.co';
var SB_KEY = 'sb_publishable_dw11ve6xIcdWNhOof4IU3w_cxAyLrov';
var FIELDS = ['id', 'name', 'street', 'zip', 'city', 'country', 'gate', 'ramp', 'notes', 'l', 'u'];
var $ = function (id) { return document.getElementById(id); };
var pts = [], stops = [], kind = 'all', ready = false;

async function sb(method, path, body, prefer) {
  var h = { apikey: SB_KEY };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (prefer) h.Prefer = prefer;
  var r;
  try { r = await fetch(SB_URL + '/rest/v1/' + path, { method: method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch (e) { throw new Error('Нет связи с облачной базой. Проверь интернет.'); }
  var txt = await r.text(), data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (!r.ok) {
    var m = data && (data.message || data.hint || data.error_description) || '';
    throw new Error((r.status === 401 || r.status === 403 ? 'Нет прав на это действие в облачной базе' : 'Облачная база вернула ошибку ' + r.status) + (m ? ' (' + m + ')' : '') + '.');
  }
  return data;
}
function fromRow(r) {
  var o = {}; FIELDS.forEach(function (k) { o[k] = (k === 'l' || k === 'u') ? !!r[k] : (r[k] == null ? '' : String(r[k])); });
  return o;
}
function toRow(p) {
  var o = {}; FIELDS.forEach(function (k) { o[k] = (k === 'l' || k === 'u') ? !!p[k] : String(p[k] == null ? '' : p[k]); });
  return o;
}
function putLocal(rec) { var ix = pts.findIndex(function (x) { return x.id === rec.id; }); if (ix >= 0) pts[ix] = rec; else pts.push(rec); }
async function cloudLoad() {
  var all = [], off = 0, step = 1000, rows;
  do {
    rows = await sb('GET', 'points?select=*&order=name.asc&limit=' + step + '&offset=' + off);
    if (!Array.isArray(rows)) throw new Error('Облачная база вернула неожиданный ответ.');
    all = all.concat(rows.map(fromRow)); off += step;
  } while (rows.length === step);
  return all;
}
async function cloudInsert(list) {
  var out = [];
  for (var i = 0; i < list.length; i += 100) {
    var rows = await sb('POST', 'points', list.slice(i, i + 100).map(toRow), 'return=representation');
    if (!Array.isArray(rows) || rows.length !== list.slice(i, i + 100).length) throw new Error('Сервер подтвердил не все записи.');
    out = out.concat(rows.map(fromRow));
  }
  return out;
}
async function cloudUpdate(rec) {
  var body = toRow(rec); delete body.id; body.updated_at = new Date().toISOString();
  var rows = await sb('PATCH', 'points?id=eq.' + encodeURIComponent(rec.id), body, 'return=representation');
  if (!Array.isArray(rows) || !rows.length) throw new Error('Запись не изменена: её нет в базе или нет прав на изменение.');
  return fromRow(rows[0]);
}
async function cloudDelete(id) {
  var rows = await sb('DELETE', 'points?id=eq.' + encodeURIComponent(id), undefined, 'return=representation');
  if (!Array.isArray(rows) || !rows.length) throw new Error('Не удалено: сервер не разрешает удаление (или записи уже нет).');
}
async function cloudUpsert(list) {
  var out = [];
  for (var i = 0; i < list.length; i += 100) {
    var part = list.slice(i, i + 100);
    var rows = await sb('POST', 'points?on_conflict=id', part.map(toRow), 'resolution=merge-duplicates,return=representation');
    if (!Array.isArray(rows) || rows.length !== part.length) throw new Error('Сервер подтвердил не все записи.');
    out = out.concat(rows.map(fromRow));
  }
  return out;
}
function setReady(on) {
  ready = on;
  ['shot', 'build', 'addOne', 'imp', 'q'].forEach(function (id) { if ($(id)) $(id).disabled = !on; });
  var lab = document.querySelector('label[for="shot"]'); if (lab) { lab.style.opacity = on ? '' : '.45'; lab.style.pointerEvents = on ? '' : 'none'; }
}
var retryBtn = null;
async function init() {
  setReady(false);
  if (retryBtn) { retryBtn.remove(); retryBtn = null; }
  say('Загружаю базу из облака…');
  try {
    pts = await cloudLoad();
    setReady(true); say('База загружена: ' + pts.length + ' точек. Выбери скриншоты рейсового плана.'); draw(); qUpd();
  } catch (e) {
    say(e.message + ' Пока база не загрузилась, распознавание и поиск недоступны.');
    retryBtn = el('button', { class: 'pbtn sm', text: 'Повторить', style: 'margin-top:8px', onclick: init });
    $('msg').after(retryBtn);
  }
}
function say(t) { $('msg').textContent = t; }
function esc(s) { return String(s == null ? '' : s); }
function el(t, a, kids) {
  var e = document.createElement(t); a = a || {};
  Object.keys(a).forEach(function (k) {
    if (k === 'text') e.textContent = a[k]; else if (k.slice(0, 2) === 'on') e[k] = a[k]; else e.setAttribute(k, a[k]);
  });
  (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
  return e;
}
function newId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

/* ---------- сверка ---------- */
function norm(s) { return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[éèêë]/g, 'e'); }
function flat(s) { return norm(s).replace(/[^a-z0-9]/g, ''); }
function streetKey(s) { return flat(String(s || '').replace(/\d.*$/, '')).replace(/strasse|straat|str$/g, ''); }
function houseNo(s) { var m = String(s || '').match(/\d+/); return m ? m[0] : ''; }
function firm(s) { var w = norm(s).split(/[^a-z0-9]+/).filter(function (x) { return x.length > 2 && ['gmbh', 'los', 'lad', 'the', 'und', 'carry', 'cash'].indexOf(x) < 0; }); return w[0] || ''; }
function lev(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  var p = [], i, j; for (j = 0; j <= b.length; j++) p[j] = j;
  for (i = 1; i <= a.length; i++) { var c = [i]; for (j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return p[b.length];
}
function sim(a, b) { if (!a || !b) return 0; return 1 - lev(a, b) / Math.max(a.length, b.length); }
function findPoint(s) {
  if (s.forceNew) return null;
  var best = null, bs = 0;
  pts.forEach(function (p) {
    var z = flat(p.zip) && flat(p.zip) === flat(s.zip);
    var zOk = z || (flat(p.zip) && flat(s.zip) && lev(flat(p.zip), flat(s.zip)) <= 1);
    var ss = sim(streetKey(p.street), streetKey(s.street)), ns = sim(firm(p.name), firm(s.name));
    var h1 = houseNo(p.street), h2 = houseNo(s.street);
    var ok = zOk && ss >= .8 && ns >= .8 && (!h1 || !h2 || h1 === h2);
    if (ok) {
      var sc = ss + ns + (z ? 1 : 0);
      if (sc > bs) {
        bs = sc; best = { p: p, sure: z && ss >= .9 && ns >= .85 && (!h1 || !h2 || h1 === h2) };
      }
    }
  });
  return best;
}

/* ---------- распознавание ---------- */
function clean(l) { return l.replace(/[|_~«»“”"]+/g, ' ').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim(); }
function parse(text) {
  var L = text.split('\n').map(clean).filter(Boolean), out = [], prev = -1;
  var reDE = /^(\d{5})\s+(\p{L}[\p{L}\s.\-\/()]{1,})$/u, reNL = /^(\d{4}\s?[A-Z]{2})\s+(\p{L}[\p{L}\s.\-]{1,})$/u, reBE = /^(\d{4})\s+(\p{L}[\p{L}\s.\-]{1,})$/u;
  for (var i = 1; i < L.length; i++) {
    var m = L[i].match(reDE) || L[i].match(reNL) || L[i].match(reBE);
    if (!m) continue;
    var street = L[i - 1], name = i >= 2 ? L[i - 2] : '';
    if (/^(tel|trip|venster|fax)/i.test(street) || !/\p{L}/u.test(street)) continue;
    if (/^(trip|tel|venster)/i.test(name) || reDE.test(name)) name = '';
    var cc = (L[i + 1] || '').match(/^([A-Z]{2})$/);
    var blk = L.slice(prev + 1, i).join(' ');
    var act = /roz\S?adun/i.test(blk) || /(^|\s)los\b/i.test(blk) ? 'u' : (/za\S?adun/i.test(blk) || /(^|\s)lad\b/i.test(blk) ? 'l' : '');
    prev = i;
    out.push({ name: name, street: street, zip: m[1], city: m[2].trim(), country: cc ? cc[1] : (m[1].length === 5 ? 'DE' : ''), act: act });
  }
  return out;
}
async function prep(file) {
  var b = await createImageBitmap(file), k = b.width < 1400 ? 1400 / b.width : (b.width > 2200 ? 2200 / b.width : 1);
  var c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  var x = c.getContext('2d'); x.drawImage(b, 0, 0, c.width, c.height);
  var d = x.getImageData(0, 0, c.width, c.height), p = d.data, n = p.length / 4, sum = 0, i;
  for (i = 0; i < p.length; i += 4) { var g = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11); p[i] = p[i + 1] = p[i + 2] = g; sum += g; }
  var inv = sum / n < 128;
  for (i = 0; i < p.length; i += 4) { var v = inv ? 255 - p[i] : p[i]; v = v < 90 ? 0 : v > 170 ? 255 : (v - 90) * 255 / 80; p[i] = p[i + 1] = p[i + 2] = v; }
  x.putImageData(d, 0, 0);
  return c;
}
var queue = [];
function qUpd() {
  var n = queue.length;
  $('build').style.display = n ? 'flex' : 'none';
  $('clear').style.display = (n || stops.length) ? 'flex' : 'none';
  if (n) say('Скриншотов: ' + n + '. Добавь ещё или нажми «Построить план».');
}
$('shot').onchange = function (e) {
  [].slice.call(e.target.files).forEach(function (f) { queue.push(f); });
  e.target.value = ''; qUpd();
};
$('clear').onclick = function () { queue = []; stops = []; say('Выбери один или несколько скриншотов рейсового плана.'); qUpd(); draw(); };
$('build').onclick = async function () {
  var files = queue.slice();
  if (!files.length || !ready) return;
  if (!window.Tesseract) { say('Распознавание не загрузилось. Нужен интернет при первом запуске.'); return; }
  var bar = $('bar'), bi = $('barI'); bar.style.display = 'block'; bi.style.width = '0';
  var found = [], worker = null;
  try {
    say('Готовлю распознавание…');
    var cur = 0;
    worker = await Tesseract.createWorker('eng+deu', 1, { logger: function (m) {
      if (m.status === 'recognizing text') { bi.style.width = Math.round(((cur + m.progress) / files.length) * 100) + '%'; }
    } });
    for (var i = 0; i < files.length; i++) {
      cur = i; say('Читаю скриншот ' + (i + 1) + ' из ' + files.length + '…');
      var r = await worker.recognize(await prep(files[i]));
      parse(r.data.text).forEach(function (s) {
        var key = flat(s.zip + s.street);
        if (!found.some(function (f) { return flat(f.zip + f.street) === key || (f.zip === s.zip && sim(streetKey(f.street), streetKey(s.street)) > .85 && houseNo(f.street) === houseNo(s.street)); })) found.push(s);
      });
    }
    stops = found;
    var chg = [];
    found.forEach(function (s) { var m = findPoint(s); if (m && m.sure && s.act && !m.p[s.act] && chg.indexOf(m.p) < 0) chg.push(m.p); });
    var failed = '';
    for (var ci = 0; ci < chg.length; ci++) {
      var cp = chg[ci], upd = Object.assign({}, cp);
      found.forEach(function (s) { var m = findPoint(s); if (m && m.p === cp && m.sure && s.act) upd[s.act] = true; });
      try { putLocal(await cloudUpdate(upd)); } catch (e) { failed = e.message; }
    }
    say((found.length ? 'Найдено остановок: ' + found.length + '. Сверь с экраном.' : 'Адресов не нашёл. Попробуй скриншот почётче.') + (failed ? ' Значки загрузки/выгрузки в облако не записались: ' + failed : ''));
  } catch (x) { say('Не получилось прочитать. Проверь интернет (первый запуск) и попробуй ещё раз.'); }
  try { if (worker) await worker.terminate(); } catch (x) {}
  bar.style.display = 'none';
  qUpd();
  draw();
};

/* ---------- показ ---------- */
function copy(text, btn) {
  var done = function () { btn.textContent = '✓'; setTimeout(function () { btn.textContent = 'Копия'; }, 1200); };
  try { navigator.clipboard.writeText(text).then(done, function () { fb(); }); } catch (e) { fb(); }
  function fb() { var t = el('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); done(); } catch (e) {} t.remove(); }
}
function coRow(label, c) {
  if (!c) return null;
  return el('div', { class: 'co' }, [el('span', { class: 'l', text: label }), el('b', { text: c }),
    copyBtn(null, c, 'Копировать координаты')]);
}
var ICO_L = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#4ade80" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="M6 11l6-6l6 6"/></svg>';
var ICO_U = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f5a524" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M6 13l6 6l6-6"/></svg>';
function flagsEl(q) {
  var l = q.l || q.act === 'l', u = q.u || q.act === 'u';
  if (!l && !u) return null;
  var w = el('span', { style: 'display:inline-flex;gap:3px;align-items:center', title: (l ? 'загрузка ' : '') + (u ? 'выгрузка' : '') });
  w.innerHTML = (l ? ICO_L : '') + (u ? ICO_U : '');
  return w;
}
function addr(p) { return [p.street, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', '); }
var ICO_COPY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
var ICO_OK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4ade80" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function copyBtn(q, raw, label) {
  var b = el('button', { class: 'pbtn sm', 'aria-label': label || 'Копировать название и адрес', title: label || 'Копировать название и адрес', style: 'padding:4px 9px;flex-shrink:0' });
  b.innerHTML = ICO_COPY;
  b.onclick = function () {
    var t = raw || [q.name, q.street, [q.zip, q.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    var done = function () { b.innerHTML = ICO_OK; setTimeout(function () { b.innerHTML = ICO_COPY; }, 1200); };
    var fb = function () { var a = el('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (e) {} a.remove(); };
    try { navigator.clipboard.writeText(t).then(done, fb); } catch (e) { fb(); }
  };
  return b;
}
function card(i, s, p, sure) {
  var isNew = !p, q = p || s, fuzzy = !!p && sure === false;
  var kids = [
    el('div', { class: 'h' }, [flagsEl(q), el('span', { class: 'n', text: (i != null ? (i + 1) + '. ' : '') + (q.name || '(без названия)') }), el('span', { class: 'tag ' + (isNew || fuzzy ? 'new' : 'ok'), text: isNew ? 'новая' : fuzzy ? 'похоже, проверь' : 'есть в базе' })]),
    el('div', { style: 'display:flex;gap:8px;align-items:center' }, [el('div', { class: 'a', style: 'flex:1;min-width:0', text: addr(q) }), copyBtn(q)])
  ];
  if (fuzzy) {
    kids.push(el('div', { class: 'a', style: 'color:#f5a524', text: 'На скриншоте: ' + [s.name, addr(s)].filter(Boolean).join(', ') }),
      el('div', { style: 'display:flex;justify-content:flex-end' }, [el('button', { class: 'pbtn sm', text: 'Это другая точка', onclick: function () { s.forceNew = true; draw(); } })]));
  }
  if (p) {
    kids.push(coRow('Заезд', p.gate), coRow('Рампа', p.ramp));
    if (p.notes) kids.push(el('div', { class: 'nt', text: p.notes }));
  }
  kids.push(el('div', { style: 'display:flex;justify-content:flex-end' }, [el('button', { class: 'pbtn sm', text: 'Править', onclick: function () { edit(p || { name: s.name, street: s.street, zip: s.zip, city: s.city, country: s.country, l: s.act === 'l', u: s.act === 'u' }, !p); } })]));
  return el('div', { class: 'pt' }, kids);
}
function draw() {
  $('cnt').textContent = 'в базе: ' + pts.length;
  var res = $('res'); res.replaceChildren();
  var nNew = 0;
  stops.forEach(function (s, i) { var m = findPoint(s); if (!m) nNew++; res.appendChild(card(i, s, m && m.p, m && m.sure)); });
  var b = $('addNew');
  if (nNew) { b.style.display = 'flex'; b.textContent = 'Добавить новые в базу (' + nNew + ')'; } else b.style.display = 'none';
  var qv = flat($('q').value), box = $('base'); box.replaceChildren();
  var list = pts.filter(function (p) { return flat(p.name + p.city + p.zip + p.street).indexOf(qv) >= 0 && (kind === 'all' || p[kind]); }).sort(function (a, b) { return String(a.name).localeCompare(b.name); });
  list.forEach(function (p) { box.appendChild(card(null, p, p)); });
  if (!list.length) box.appendChild(el('div', { class: 'msg', text: pts.length ? 'Ничего не найдено.' : 'База пуста. Загрузи скриншот или добавь точку.' }));
}
$('addNew').onclick = async function () {
  var list = [];
  stops.forEach(function (s) { if (!findPoint(s)) list.push({ id: newId(), name: s.name, street: s.street, zip: s.zip, city: s.city, country: s.country, gate: '', ramp: '', notes: '', l: s.act === 'l', u: s.act === 'u' }); });
  if (!list.length) return;
  var b = $('addNew'); b.disabled = true; say('Сохраняю в облако…');
  try {
    (await cloudInsert(list)).forEach(putLocal);
    say('Добавлено точек: ' + list.length + '. Координаты и заметки впиши через «Править».');
  } catch (e) { say('Не сохранилось: ' + e.message + ' Новые точки в базу не добавлены.'); }
  b.disabled = false; draw();
};
$('q').oninput = draw;
[].forEach.call(document.querySelectorAll('[data-k]'), function (b) {
  b.onclick = function () {
    kind = b.getAttribute('data-k');
    [].forEach.call(document.querySelectorAll('[data-k]'), function (x) { x.classList.toggle('acc', x === b); });
    draw();
  };
});
$('addOne').onclick = function () { edit({ country: 'DE' }, true); };

/* ---------- правка ---------- */
function coord(s) { var m = String(s || '').match(/(-?\d{1,2}\.\d{3,})[^\d-]+(-?\d{1,3}\.\d{3,})/); return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? m[1] + ', ' + m[2] : ''; }
function closeSheet() { $('ov').style.display = 'none'; document.body.style.overflow = ''; $('sheet').replaceChildren(); }
function edit(p, isNew) {
  if (!ready) { say('Подожди, база ещё не загрузилась.'); return; }
  var f = {};
  function inp(k, label, ph) { var i = el('input', { placeholder: ph || '', autocomplete: 'off' }); i.value = p[k] || ''; f[k] = i; return el('label', {}, [document.createTextNode(label), i]); }
  var notes = el('textarea', { rows: '4', placeholder: 'Нажми микрофон на клавиатуре и наговори' }); notes.value = p.notes || '';
  var err = el('div', { class: 'err', role: 'alert' }), armed = false;
  var fl = { l: !!p.l, u: !!p.u };
  function tg(k, ico, text) {
    var b = el('button', { class: 'pbtn sm', style: 'width:100%' });
    var paint = function () { b.innerHTML = ico + '<span>' + text + '</span>'; b.classList.toggle('acc', fl[k]); };
    b.onclick = function () { fl[k] = !fl[k]; paint(); }; paint(); return b;
  }
  var kinds = el('div', { class: 'g3' }, [tg('l', ICO_L, 'Загрузка'), tg('u', ICO_U, 'Выгрузка')]);
  var sh = $('sheet'); sh.replaceChildren(
    el('b', { text: p.id ? 'Правка точки' : 'Новая точка' }),
    inp('name', 'Фирма'), inp('street', 'Улица и дом'),
    el('div', { class: 'g2' }, [inp('zip', 'Индекс'), inp('city', 'Город')]),
    inp('gate', 'Координаты заезда', '49.90796, 8.49559'), inp('ramp', 'Координаты рампы', 'если отличается'),
    kinds, el('label', {}, [document.createTextNode('Заметка'), notes]), err,
    el('div', { class: 'g3' }, [
      el('button', { class: 'pbtn acc', text: 'Сохранить', onclick: async function (e) {
        var btn = e.currentTarget, v = function (k) { return f[k].value.trim(); };
        for (var k of ['gate', 'ramp']) if (v(k) && !coord(v(k))) { err.textContent = 'Не понял координаты. Нужно так: 49.90796, 8.49559'; return; }
        if (!v('name') && !v('street')) { err.textContent = 'Впиши название или адрес.'; return; }
        var rec = { id: p.id || newId(), name: v('name'), street: v('street'), zip: v('zip'), city: v('city'), country: p.country || '', gate: coord(v('gate')), ramp: coord(v('ramp')), notes: notes.value.trim(), l: fl.l, u: fl.u };
        err.textContent = ''; btn.disabled = true; btn.textContent = 'Сохраняю…';
        try {
          var saved = p.id ? await cloudUpdate(rec) : (await cloudInsert([rec]))[0];
          putLocal(saved); closeSheet(); say('Сохранено в облаке ✓'); draw();
        } catch (x) { err.textContent = 'Не сохранилось: ' + x.message; btn.disabled = false; btn.textContent = 'Сохранить'; }
      } }),
      el('button', { class: 'pbtn', text: 'Отмена', onclick: closeSheet })]),
    p.id ? el('button', { class: 'pbtn red', text: 'Удалить точку', onclick: async function (e) {
      var btn = e.currentTarget;
      if (!armed) { armed = true; btn.textContent = 'Нажми ещё раз, чтобы удалить'; return; }
      btn.disabled = true; err.textContent = '';
      try { await cloudDelete(p.id); pts = pts.filter(function (x) { return x.id !== p.id; }); closeSheet(); say('Точка удалена.'); draw(); }
      catch (x) { err.textContent = 'Не удалилось: ' + x.message; btn.disabled = false; armed = false; btn.textContent = 'Удалить точку'; }
    } }) : null);
  $('ov').style.display = 'flex'; document.body.style.overflow = 'hidden';
}
$('ov').onclick = function (e) { if (e.target === $('ov')) closeSheet(); };

/* ---------- копия ---------- */
$('exp').onclick = function () {
  var a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(pts, null, 1)], { type: 'application/json' })), download: 'moi-tochki.json' });
  document.body.appendChild(a); a.click(); a.remove(); say('Файл скачан.');
};
$('imp').onchange = async function (e) {
  var fl = e.target.files[0]; e.target.value = ''; if (!fl || !ready) return;
  try {
    var a = JSON.parse(await fl.text()), list = [], seen = {};
    if (!Array.isArray(a)) throw new Error('bad');
    a.forEach(function (p) {
      if (!p || !(p.name || p.street)) return;
      var id = /^[\w-]+$/.test(p.id || '') ? p.id : newId();
      if (seen[id]) return; seen[id] = 1;
      list.push({ id: id, name: esc(p.name), street: esc(p.street), zip: esc(p.zip), city: esc(p.city), country: esc(p.country), gate: coord(p.gate), ramp: coord(p.ramp), notes: esc(p.notes), l: !!p.l, u: !!p.u });
    });
    if (!list.length) { say('В файле нет точек.'); return; }
    say('Загружаю в облако: ' + list.length + '…');
    (await cloudUpsert(list)).forEach(putLocal);
    say('Загружено в облако точек: ' + list.length); draw();
  } catch (x) { say(x && x.message && x.message !== 'bad' ? 'Не сохранилось: ' + x.message : 'Этот файл не подошёл.'); }
};

draw(); qUpd(); init();
})();
