(function () {
'use strict';
/* ===== Облачная база (Supabase). Здесь только publishable key. Секретные ключи сюда не писать. ===== */
var SB_URL = 'https://bwgjadqhoesthaonqeys.supabase.co';
var SB_KEY = 'sb_publishable_dw11ve6xIcdWNhOof4IU3w_cxAyLrov';
var FIELDS = ['id', 'name', 'street', 'zip', 'city', 'country', 'gate', 'ramp', 'notes', 'l', 'u'];
var K_CACHE = 'points_cache_v2', K_OPS = 'points_queue_v1', K_PLAN = 'points_plan_v1';
var $ = function (id) { return document.getElementById(id); };
function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }

var cache = { at: '', rows: [] }, ops = [], pts = [], pending = {}, plan = [], ready = false, syncing = false, lastErr = '', lastNote = '';
var sel = -1, openMap = {}, openBase = {}, baseOpen = false, baseLim = 60, shots = [];

/* ===== Вход (Supabase Auth, ссылка на почту) и права =====
   В коде НЕТ списка админов. Права (владелец / редактор, можно ли удалять) хранятся в таблице points_roles
   в Supabase и проверяются сервером (RLS). Здесь они только читаются, чтобы показывать нужные кнопки. */
var K_AUTH = 'points_auth_v1', K_ME = 'points_me_v1', K_MAIL = 'points_mail_v1', K_WAIT = 'points_wait_v1';
function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
var session = lsGet(K_AUTH, null);
var me = lsGet(K_ME, { role: '', edit: false, del: false });
function b64j(t) { try { t = t.replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(t)))); } catch (e) { return null; } }
function sessUser() { var p = session && session.access && b64j(session.access.split('.')[1] || ''); return p && p.sub ? { id: p.sub, email: p.email || '' } : null; }
function canEdit() { return !!(session && me.edit); }
function canDel() { return !!(session && me.del); }
function dropSession() { session = null; lsDel(K_AUTH); me = { role: '', edit: false, del: false }; lsDel(K_ME); }
function nowS() { return Math.floor(Date.now() / 1000); }
var refreshing = null;
function refreshSession() {
  if (!session || !session.refresh) return Promise.resolve(false);
  if (refreshing) return refreshing;
  refreshing = (async function () {
    try {
      var r = await fetch(SB_URL + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: session.refresh }) });
      var d = await r.json().catch(function () { return {}; });
      if (r.ok && d.access_token) { session = { access: d.access_token, refresh: d.refresh_token || session.refresh, exp: nowS() + (d.expires_in || 3600) }; lsSet(K_AUTH, session); return true; }
      if (r.status >= 400 && r.status < 500) dropSession();
      return false;
    } catch (e) { return false; }
  })().then(function (v) { refreshing = null; return v; });
  return refreshing;
}
/* вход по ссылке из письма: токены приходят в адресе после # */
var authNote = '';
function takeHash() {
  var h = location.hash || '';
  if (h.indexOf('access_token=') < 0 && h.indexOf('error') < 0) return;
  var q = new URLSearchParams(h.replace(/^#/, ''));
  if (q.get('access_token')) {
    session = { access: q.get('access_token'), refresh: q.get('refresh_token') || '', exp: nowS() + (+q.get('expires_in') || 3600) };
    lsSet(K_AUTH, session); authNote = 'Вход выполнен.';
  } else if (q.get('error_description') || q.get('error')) authNote = 'Ссылка не сработала: ' + (q.get('error_description') || q.get('error')).replace(/\+/g, ' ') + ' Запроси новую.';
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
}
takeHash();
async function loadMe() {
  var u = sessUser();
  if (!u) { me = { role: '', edit: false, del: false }; lsSet(K_ME, me); authUi(); return; }
  try {
    var rows = await sb('GET', 'points_roles?select=role,can_edit,can_delete&user_id=eq.' + encodeURIComponent(u.id));
    var r = Array.isArray(rows) && rows[0];
    me = r ? { role: r.role, edit: r.role === 'owner' || !!r.can_edit, del: r.role === 'owner' || !!r.can_delete } : { role: '', edit: false, del: false };
    lsSet(K_ME, me);
  } catch (e) { if (e.status) { me = { role: '', edit: false, del: false }; lsSet(K_ME, me); } }
  authUi();
}
function authUi() {
  var st = $('authSt'), b = $('authBtn'); if (!st || !b) return;
  var u = sessUser();
  if (!u) { st.textContent = 'Вход не выполнен. Править и удалять могут только редакторы.'; b.textContent = 'Войти'; return; }
  st.textContent = (u.email || 'Вход выполнен') + ' · ' + (me.role === 'owner' ? 'владелец' : me.role === 'editor' ? ('редактор' + (me.del ? ', может удалять' : '')) : 'нет прав на правку');
  b.textContent = 'Выйти';
}
function requireEdit(fn) {
  if (!sessUser()) { loginSheet(); return; }
  if (!canEdit()) { say('Нет прав на правку. Права выдаёт владелец.'); return; }
  fn();
}
function loginSheet() {
  var inp = el('input', { type: 'email', placeholder: 'Почта', autocomplete: 'email', inputmode: 'email' }); inp.value = lsGet(K_MAIL, '') || '';
  var wait = lsGet(K_WAIT, null), resume = !!(wait && wait.mail && Date.now() - wait.at < 3600000);
  if (resume) inp.value = wait.mail;
  var link = el('input', { type: 'text', placeholder: 'Вставь сюда ссылку из письма', autocomplete: 'off' });
  var pasteBtn = el('button', { class: 'pbtn sm', text: 'Вставить из буфера', onclick: async function () {
    try { var t = await navigator.clipboard.readText(); if (t) { link.value = t.trim(); err.textContent = ''; } else err.textContent = 'Буфер пустой.'; }
    catch (e) { err.textContent = 'Не удалось вставить сама. Нажми в поле и держи, выбери «Вставить».'; }
  } });
  var linkLbl = el('label', { style: resume ? '' : 'display:none' }, [document.createTextNode('Ссылка из письма'), link, pasteBtn]);
  var err = el('div', { class: 'err', role: 'alert' }), info = el('div', { class: 'msg' });
  function setSession(d) {
    session = { access: d.access_token, refresh: d.refresh_token || '', exp: nowS() + (+d.expires_in || 3600) };
    lsSet(K_AUTH, session);
  }
  var ok = el('button', { class: 'pbtn acc', text: 'Войти', style: resume ? '' : 'display:none', onclick: async function () {
    var txt = link.value.trim(), mail = inp.value.trim().toLowerCase();
    if (!txt) { err.textContent = 'Вставь ссылку из письма.'; return; }
    err.textContent = ''; ok.disabled = true; ok.textContent = 'Проверяю…';
    try {
      var d = null;
      var at = txt.match(/access_token=([^&\s]+)/);
      var tk = txt.match(/[?&](?:token_hash|token)=([^&\s#]+)/);
      var ty = txt.match(/[?&]type=([a-z_]+)/);
      if (at) {
        var rt = txt.match(/refresh_token=([^&\s]+)/), ex = txt.match(/expires_in=(\d+)/);
        d = { access_token: decodeURIComponent(at[1]), refresh_token: rt ? decodeURIComponent(rt[1]) : '', expires_in: ex ? +ex[1] : 3600 };
      } else {
        var body;
        if (tk) body = { type: ty ? ty[1] : 'magiclink', token_hash: decodeURIComponent(tk[1]) };
        else if (/^\d{6,10}$/.test(txt.replace(/\s/g, ''))) body = { type: 'email', email: mail, token: txt.replace(/\s/g, '') };
        else throw new Error('Это не похоже на ссылку из письма. Скопируй ссылку целиком.');
        var r = await fetch(SB_URL + '/auth/v1/verify', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        d = await r.json().catch(function () { return {}; });
        if (!r.ok || !d.access_token) throw new Error(r.status === 429 ? 'Слишком часто. Подожди минуту.' : 'Ссылка не подошла: она устарела или уже использована. Запроси новое письмо и не открывай ссылку, а только копируй.');
      }
      setSession(d);
      lsSet(K_WAIT, null); closeSheet(); await loadMe(); draw(); say('Вход выполнен.'); sync();
    } catch (e) { err.textContent = e.message === 'Failed to fetch' ? 'Нет связи.' : e.message; ok.textContent = 'Войти'; }
    ok.disabled = false;
  } });
  var send = el('button', { class: 'pbtn acc', text: 'Отправить письмо', onclick: async function () {
    var mail = inp.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) { err.textContent = 'Впиши почту целиком.'; return; }
    err.textContent = ''; send.disabled = true; send.textContent = 'Отправляю…'; lsSet(K_MAIL, mail);
    try {
      var r = await fetch(SB_URL + '/auth/v1/otp', { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: mail, create_user: false }) });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(r.status === 429 ? 'Слишком часто. Подожди минуту и попробуй снова.' : (d.msg || d.message || d.error_description || 'Ошибка ' + r.status) + (r.status === 422 || r.status === 400 ? ' (возможно, эта почта не приглашена)' : ''));
      info.textContent = 'Письмо отправлено на ' + mail + '. Ссылку НЕ открывай: нажми на неё и держи, выбери «Копировать адрес ссылки» и вставь ниже.';
      lsSet(K_WAIT, { mail: mail, at: Date.now() });
      linkLbl.style.display = ''; ok.style.display = ''; send.textContent = 'Отправить письмо ещё раз'; link.focus();
    } catch (e) { err.textContent = e.message === 'Failed to fetch' ? 'Нет связи.' : e.message; send.textContent = 'Отправить письмо'; }
    send.disabled = false;
  } });
  $('sheet').replaceChildren(el('b', { text: 'Вход для редакторов' }), el('div', { class: 'mut', style: 'font-size:12px', text: 'Пришлём письмо со ссылкой. Править точки могут только те, кому владелец выдал права.' }),
    el('label', {}, [document.createTextNode('Почта'), inp]), linkLbl, err, info, el('div', { class: 'g3' }, [send, ok, el('button', { class: 'pbtn', text: 'Отмена', onclick: closeSheet })]));
  if (resume) { info.textContent = 'Письмо уже отправлено на ' + wait.mail + '. Вставь ссылку из него. Если письма нет, отправь ещё раз.'; send.textContent = 'Отправить письмо ещё раз'; }
  $('ov').style.alignItems = 'flex-start'; $('ov').style.display = 'flex'; document.body.style.overflow = 'hidden';
}
async function logout() {
  try { if (session) await fetch(SB_URL + '/auth/v1/logout', { method: 'POST', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + session.access } }); } catch (e) {}
  dropSession(); authUi(); draw(); say('Вы вышли.');
}

async function sb(method, path, body, prefer, retried) {
  var h = { apikey: SB_KEY };
  if (session && session.exp - nowS() < 60) await refreshSession();
  if (session) h.Authorization = 'Bearer ' + session.access;
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (prefer) h.Prefer = prefer;
  var r;
  try { r = await fetch(SB_URL + '/rest/v1/' + path, { method: method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }); }
  catch (e) { throw new Error('Нет связи с облачной базой.'); }
  var txt = await r.text(), data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (r.status === 401 && session && !retried && await refreshSession()) return sb(method, path, body, prefer, true);
  if (!r.ok) {
    var m = data && (data.message || data.hint || data.error_description) || '';
    var er = new Error((r.status === 401 || r.status === 403 ? 'Нет прав на это действие в облачной базе' : 'Облачная база вернула ошибку ' + r.status) + (m ? ' (' + m + ')' : '') + '.');
    er.status = r.status; er.code = data && data.code; throw er;
  }
  return data;
}
function fromRow(r) { var o = {}; FIELDS.forEach(function (k) { o[k] = (k === 'l' || k === 'u') ? !!r[k] : (r[k] == null ? '' : String(r[k])); }); o.ca = r.created_at || ''; o.ua = r.updated_at || ''; return o; }
function toRow(p) { var o = {}; FIELDS.forEach(function (k) { o[k] = (k === 'l' || k === 'u') ? !!p[k] : String(p[k] == null ? '' : p[k]); }); return o; }
async function cloudLoad() {
  var all = [], off = 0, step = 1000, rows;
  do {
    rows = await sb('GET', 'points?select=*&order=name.asc&limit=' + step + '&offset=' + off);
    if (!Array.isArray(rows)) throw new Error('Облачная база вернула неожиданный ответ.');
    all = all.concat(rows.map(fromRow)); off += step;
  } while (rows.length === step);
  return all;
}
async function cloudDelete(id) {
  var rows = await sb('DELETE', 'points?id=eq.' + encodeURIComponent(id), undefined, 'return=representation');
  if (!Array.isArray(rows) || !rows.length) throw new Error('Не удалено: сервер не разрешает удаление (или записи уже нет).');
}

/* ----- вид базы = копия из облака + то, что ещё не отправлено ----- */
function rebuild() {
  var m = {}; pending = {};
  cache.rows.forEach(function (r) { m[r.id] = r; });
  ops.forEach(function (o) {
    pending[o.id] = 1;
    if (o.type === 'ins') { var old = m[o.id]; m[o.id] = Object.assign({}, old || {}, o.rec, { ca: old ? old.ca : o.at, ua: old ? o.at : o.at }); }
    else if (m[o.id]) m[o.id] = Object.assign({}, m[o.id], o.patch, o.quiet ? {} : { ua: o.at });
  });
  pts = Object.keys(m).map(function (k) { return m[k]; });
}
function enqueue(op) {
  op.at = new Date().toISOString();
  var ex = ops.find(function (o) { return o.id === op.id; });
  if (ex) {
    if (!op.quiet) ex.at = op.at;
    ex.quiet = !!(ex.quiet && op.quiet);
    if (op.type === 'ins') { ex.type = 'ins'; ex.rec = op.rec; delete ex.patch; }
    else if (ex.type === 'ins') ex.rec = Object.assign({}, ex.rec, op.patch);
    else ex.patch = Object.assign({}, ex.patch, op.patch);
  } else ops.push(op);
  lsSet(K_OPS, ops); rebuild();
}
function fmtAt(iso) {
  if (!iso) return 'ещё не загружалась';
  var d = new Date(iso), p = function (n) { return (n < 10 ? '0' : '') + n; };
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function syncUi() {
  var st = $('syncSt'), pe = $('pend'), b = $('sync');
  if (st) st.textContent = 'База обновлена: ' + fmtAt(cache.at) + (ops.length ? ' · ждёт отправки: ' + ops.length : '') + (lastErr ? ' · ' + lastErr : '') + (lastNote ? ' · ' + lastNote : '');
  if (pe) { pe.style.display = ops.length ? 'inline-flex' : 'none'; pe.textContent = 'ждёт отправки: ' + ops.length; }
  if (b) b.classList.toggle('spin', syncing);
}
/* сначала отправляем накопленное, потом скачиваем свежую базу */
async function sync() {
  if (syncing) return false;
  syncing = true; lastErr = ''; lastNote = ''; syncUi();
  var notes = [];
  function denied(e) { return e && (e.status === 401 || e.status === 403 || /row-level security|permission denied/i.test(e.message || '')); }
  try {
    if (session) await loadMe();
    var ed = canEdit();
    /* 1. новые точки: могут все. Редактор может и дописывать существующие, остальные только новые */
    var ins = ops.filter(function (o) { return o.type === 'ins'; });
    for (var i = 0; i < ins.length; i += 100) {
      var batch = ins.slice(i, i + 100);
      var rows = await sb('POST', 'points?on_conflict=id', batch.map(function (b) { return toRow(b.rec); }), (ed ? 'resolution=merge-duplicates' : 'resolution=ignore-duplicates') + ',return=representation');
      if (!Array.isArray(rows)) throw new Error('Сервер подтвердил не все записи.');
      if (ed && rows.length !== batch.length) throw new Error('Сервер подтвердил не все записи.');
      if (rows.length < batch.length) notes.push('часть точек уже есть в базе и не изменена: менять существующие могут только редакторы');
      ops = ops.filter(function (o) { return batch.indexOf(o) < 0; }); lsSet(K_OPS, ops);
    }
    /* 2. изменения существующих точек */
    var upds = ops.filter(function (o) { return o.type === 'upd'; }), waiting = 0;
    for (var k = 0; k < upds.length; k++) {
      var o = upds[k], done = false;
      if (o.quiet) {                       /* автозначки загрузки/выгрузки: для всех через функцию, дата не меняется */
        try { await sb('POST', 'rpc/mark_point_kind', { p_id: o.id, p_l: !!o.patch.l, p_u: !!o.patch.u }); done = true; }
        catch (e) {
          if (e.status && e.status !== 404 && !denied(e)) throw e;
          if (!e.status) throw e;
          if (!ed) done = true;            /* функции нет, прав нет: значок просто не ставим */
        }
      }
      if (!done) {
        if (!ed) { waiting++; continue; }  /* правка ждёт входа редактора */
        var patch = Object.assign({}, o.patch, o.quiet ? {} : { updated_at: new Date().toISOString() });
        var rr = await sb('PATCH', 'points?id=eq.' + encodeURIComponent(o.id), patch, 'return=representation');
        if (!Array.isArray(rr) || !rr.length) {
          var full = pts.find(function (p) { return p.id === o.id; });
          if (full) {
            try { rr = await sb('POST', 'points?on_conflict=id', [toRow(full)], 'resolution=merge-duplicates,return=representation'); }
            catch (e2) { if (denied(e2)) { notes.push('правка отклонена сервером: нет прав'); rr = [{}]; } else throw e2; }
            if (!Array.isArray(rr) || !rr.length) throw new Error('Сервер не подтвердил запись.');
          }
        }
      }
      ops = ops.filter(function (x) { return x !== o; }); lsSet(K_OPS, ops);
    }
    if (waiting) notes.push('правки ждут входа редактора: ' + waiting);
    cache = { at: new Date().toISOString(), rows: await cloudLoad() };
    lsSet(K_CACHE, cache);
  } catch (e) { lastErr = e.message; }
  lastNote = notes.filter(function (v, i, a) { return a.indexOf(v) === i; }).join('; ');
  syncing = false; rebuild(); syncUi(); draw();
  return !lastErr;
}
/* запись: сразу в телефон (очередь), потом пробуем отправить */
async function saveRec(rec, orig) {
  if (!orig) enqueue({ type: 'ins', id: rec.id, rec: rec });
  else {
    var patch = {};
    FIELDS.forEach(function (k) { if (k !== 'id' && rec[k] !== orig[k]) patch[k] = rec[k]; });
    if (!Object.keys(patch).length) return 'same';
    enqueue({ type: 'upd', id: rec.id, patch: patch });
  }
  draw(); syncUi();
  await sync();
  return ops.some(function (o) { return o.id === rec.id; }) ? 'queued' : 'cloud';
}
function savedMsg(r) {
  if (r === 'cloud') say('Сохранено в облаке ✓');
  else if (r === 'queued') say('Сохранено в телефоне, ещё не в облаке' + (lastErr ? ' (' + lastErr + ')' : '') + '. Отправится само, когда появится связь.');
}
function setReady(on) {
  ready = on;
  ['gal', 'cam', 'build', 'addOne', 'impBtn', 'q'].forEach(function (id) { if ($(id)) $(id).disabled = !on; });
  [].forEach.call(document.querySelectorAll('label.pbtn[data-need]'), function (l) { l.style.opacity = on ? '' : '.45'; l.style.pointerEvents = on ? '' : 'none'; });
}
function say(t) { $('msg').textContent = (authNote ? authNote + ' ' : '') + t; authNote = ''; }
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
var reDT = /(\d{1,2})\s*[\/|\\]\s*(\d{1,2})\s+(\d{1,2})\s*[:.]\s*(\d{2})(?!\d)/;
var reD = /(?:^|[^\d])(\d{1,2})\s*[\/|\\]\s*(\d{1,2})(?![\d:.\/])/;
function fixZip(l) {
  var m = l.match(/^([0-9OoIlS]{5})(\s+\p{L}.*)$/u);
  if (!m || (m[1].match(/\d/g) || []).length < 3) return l;
  return m[1].replace(/[Oo]/g, '0').replace(/[Il]/g, '1').replace(/S/g, '5') + m[2];
}
function parse(text) {
  var L = text.split('\n').map(clean).filter(Boolean), out = [], prev = -1;
  var reDE = /^(\d{5})\s+(\p{L}[\p{L}\s.\-\/()]{1,})$/u, reNL = /^(\d{4}\s?[A-Z]{2})\s+(\p{L}[\p{L}\s.\-]{1,})$/u, reBE = /^(\d{4})\s+(\p{L}[\p{L}\s.\-]{1,})$/u;
  for (var i = 1; i < L.length; i++) {
    var zl = L[i].match(reDE) || L[i].match(reNL) || L[i].match(reBE) ? L[i] : fixZip(L[i]);
    var m = zl.match(reDE) || zl.match(reNL) || zl.match(reBE);
    if (!m) continue;
    var street = L[i - 1], name = i >= 2 ? L[i - 2] : '';
    if (/^(tel|trip|venster|fax)/i.test(street) || !/\p{L}/u.test(street)) continue;
    if (/^(trip|tel|venster)/i.test(name) || reDE.test(name)) name = '';
    var city = m[2].trim(), cc = (L[i + 1] || '').match(/^(?:\S{1,2}\s+)?([A-Z]{2})$/), ccode = cc ? cc[1] : '';
    var cm = city.match(/^(.*\S)\s+(DE|NL|BE|LU|AT|PL|FR|IT|DK|CH|CZ)$/);
    if (cm) { city = cm[1]; ccode = cm[2]; }
    var BL = L.slice(prev + 1, i), k = -1, j;
    for (j = 0; j < BL.length; j++) if (/roz\S?adun|za\S?adun/i.test(BL[j])) k = j;
    var act = '';
    if (k >= 0) act = /roz\S?adun/i.test(BL[k]) ? 'u' : 'l';
    else for (j = 0; j < BL.length; j++) { if (/(^|\s)los\b/i.test(BL[j])) act = 'u'; else if (/(^|\s)lad\b/i.test(BL[j])) act = 'l'; }
    var dt = '', d;
    for (j = Math.max(k, 0); j < BL.length && !dt; j++) {
      if (j > Math.max(k, 0) && /^trip/i.test(BL[j])) break;
      d = BL[j].match(reDT);
      if (d) dt = dd2(d[1]) + '.' + dd2(d[2]) + ' ' + dd2(d[3]) + ':' + d[4];
      else if ((d = BL[j].match(reD)) && +d[1] >= 1 && +d[1] <= 31 && +d[2] >= 1 && +d[2] <= 12) dt = dd2(d[1]) + '.' + dd2(d[2]);
    }
    prev = i;
    out.push({ name: name, street: street, zip: m[1], city: city, country: ccode || (m[1].length === 5 ? 'DE' : ''), act: act, dt: dt });
  }
  return out;
}
function dd2(n) { return (+n < 10 ? '0' : '') + (+n); }
async function prep(file, soft) {
  var b = await createImageBitmap(file), k = soft ? 2000 / b.width : (b.width < 1400 ? 1400 / b.width : (b.width > 2200 ? 2200 / b.width : 1));
  var c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  var x = c.getContext('2d'); x.drawImage(b, 0, 0, c.width, c.height);
  var d = x.getImageData(0, 0, c.width, c.height), p = d.data, n = p.length / 4, sum = 0, i;
  for (i = 0; i < p.length; i += 4) { var g = (p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11); p[i] = p[i + 1] = p[i + 2] = g; sum += g; }
  var inv = sum / n < 128;
  for (i = 0; i < p.length; i += 4) { var v = inv ? 255 - p[i] : p[i]; v = soft ? Math.max(0, Math.min(255, (v - 40) * 255 / 170)) : (v < 90 ? 0 : v > 170 ? 255 : (v - 90) * 255 / 80); p[i] = p[i + 1] = p[i + 2] = v; }
  x.putImageData(d, 0, 0);
  return c;
}

/* ---------- значки ---------- */
function svg(inner, w, st, extra) { return '<svg width="' + (w || 18) + '" height="' + (w || 18) + '" viewBox="0 0 24 24" fill="none" stroke="' + (st || 'currentColor') + '" stroke-width="' + (extra || 1.8) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + inner + '</svg>'; }
var ICO_COPY = svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>');
var ICO_OK = svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 18, '#4ade80', 2.2);
var ICO_DOT = '<span class="dot"></span>';
var ICO_CHK = svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3l5-6"/>', 22, '#4ade80', 2);
var ICO_Q = '<span class="bq">?</span>';
var ICO_LIKE = '<span class="bq">!</span>';
var ICO_DOWN = svg('<path d="M6 9l6 6l6-6"/>', 18, '#a3acc2');
var ICO_UP = svg('<path d="M6 15l6-6l6 6"/>', 18, '#a3acc2');
var ICO_REF = svg('<path d="M20 11a8 8 0 0 0-14.5-3.5L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.5 3.5L20 15"/><path d="M20 20v-5h-5"/>', 20);
/* коробка: загрузка = стрелка в коробку, выгрузка = стрелка из коробки, обе = две стрелки */
function boxIco(l, u, w) {
  if (!l && !u) return '';
  var g = '#4ade80', o = '#f5a524', box = '<path d="M4 13h16v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" stroke="#a3acc2"/><path d="M4 13l2-3h3M20 13l-2-3h-3" stroke="#a3acc2"/>', a = '';
  if (l && u) a = '<path d="M8.5 3v7M6 7.5l2.5 2.5L11 7.5" stroke="' + g + '"/><path d="M15.5 10V3M13 5.5L15.5 3L18 5.5" stroke="' + o + '"/>';
  else if (l) a = '<path d="M12 3v7M9 7.5l3 3l3-3" stroke="' + g + '"/>';
  else a = '<path d="M12 10V3M9 5.5l3-3l3 3" stroke="' + o + '"/>';
  return svg(box + a, w || 20, 'currentColor', 1.9);
}
function boxEl(q) {
  var l = q.l || q.act === 'l', u = q.u || q.act === 'u';
  if (!l && !u) return null;
  var s = el('span', { class: 'bx', title: (l ? 'загрузка ' : '') + (u ? 'выгрузка' : '') }); s.innerHTML = boxIco(l, u, 22); return s;
}
/* флаги стран */
var FLG = {
  DE: ['h', '#000', '#dd0000', '#ffce00'], NL: ['h', '#ae1c28', '#ffffff', '#21468b'], LU: ['h', '#ed2939', '#ffffff', '#00a2e1'],
  AT: ['h', '#ed2939', '#ffffff', '#ed2939'], PL: ['h', '#ffffff', '#dc143c'], BE: ['v', '#000', '#fdda24', '#ef3340'],
  FR: ['v', '#0055a4', '#ffffff', '#ef4135'], IT: ['v', '#009246', '#ffffff', '#ce2b37']
};
function flagEl(cc) {
  cc = String(cc || '').toUpperCase();
  var s = el('span', { class: 'fl', title: cc }), f = FLG[cc], h = '';
  if (f) {
    var n = f.length - 1, i;
    for (i = 1; i <= n; i++) h += f[0] === 'h' ? '<rect x="0" y="' + (14 * (i - 1) / n) + '" width="20" height="' + (14 / n + .2) + '" fill="' + f[i] + '"/>' : '<rect x="' + (20 * (i - 1) / n) + '" y="0" width="' + (20 / n + .2) + '" height="14" fill="' + f[i] + '"/>';
  } else if (cc === 'DK') h = '<rect width="20" height="14" fill="#c8102e"/><rect x="6" width="2.6" height="14" fill="#fff"/><rect y="5.7" width="20" height="2.6" fill="#fff"/>';
  else if (cc === 'CH') h = '<rect width="20" height="14" fill="#d52b1e"/><rect x="8.6" y="3" width="2.8" height="8" fill="#fff"/><rect x="6" y="5.6" width="8" height="2.8" fill="#fff"/>';
  else if (cc === 'CZ') h = '<rect width="20" height="7" fill="#fff"/><rect y="7" width="20" height="7" fill="#d7141a"/><path d="M0 0L10 7L0 14z" fill="#11457e"/>';
  else { s.className = 'fl cc'; s.textContent = cc || '?'; return s; }
  s.innerHTML = '<svg width="20" height="14" viewBox="0 0 20 14" aria-hidden="true">' + h + '</svg>';
  return s;
}

/* ---------- копирование ---------- */
function addr(p) { return [p.street, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', '); }
function copyBtn(text, label) {
  var b = el('button', { class: 'pbtn sm cp', 'aria-label': label, title: label });
  b.innerHTML = ICO_COPY;
  b.onclick = function (e) {
    e.stopPropagation();
    var done = function () { b.innerHTML = ICO_OK; setTimeout(function () { b.innerHTML = ICO_COPY; }, 1200); };
    var fb = function () { var a = el('textarea'); a.value = text; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (x) {} a.remove(); };
    try { navigator.clipboard.writeText(text).then(done, fb); } catch (x) { fb(); }
  };
  return b;
}
function coRow(label, c) {
  if (!c) return null;
  return el('div', { class: 'co' }, [el('span', { class: 'l', text: label }), el('b', { text: c }), copyBtn(c, 'Копировать координаты')]);
}
function nameAddr(q) { return [q.name, q.street, [q.zip, q.city].filter(Boolean).join(' ')].filter(Boolean).join(', '); }
function dateLine(q) {
  if (!q.ca) return null;
  var c = Date.parse(q.ca), u = Date.parse(q.ua || q.ca), ch = u - c > 60000, d = new Date(ch ? u : c), p = function (n) { return (n < 10 ? '0' : '') + n; };
  return el('div', { class: 'dt', text: (ch ? 'Изменена ' : 'Добавлена ') + p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() });
}
function detail(q, noAddr) {
  var k = [
    noAddr ? null : el('div', { class: 'ad' }, [el('span', { class: 'a', text: addr(q) }), copyBtn(nameAddr(q), 'Копировать название и адрес')]),
    coRow('Заезд', q.gate), coRow('Рампа / офис', q.ramp)
  ];
  if (q.notes) k.push(el('div', { class: 'nt', text: q.notes }));
  k.push(dateLine(q));
  return k;
}

/* ---------- план ---------- */
function savePlan() { lsSet(K_PLAN, plan); }
function curIdx() { for (var i = 0; i < plan.length; i++) if (!plan[i].done) return i; return -1; }
function matchOf(s) { return findPoint(s); }
function planRow(i, s, cur) {
  var m = matchOf(s), p = m && m.p, sure = m && m.sure, q = p || s;
  var isOpen = openMap[i] !== undefined ? openMap[i] : (i === cur);
  var w = el('div', { class: 'pl' + (s.done ? ' done' : '') + (i === cur ? ' cur' : '') + (i === sel ? ' sel' : '') });
  var num = el('span', { class: 'n' }); if (s.done) num.innerHTML = ICO_OK; else num.textContent = String(i + 1);
  var st = el('span', { class: 'stt' }); st.innerHTML = !p ? ICO_Q : (sure ? ICO_DOT : ICO_LIKE);
  st.title = !p ? 'нет в базе' : (sure ? 'есть в базе' : 'похоже, проверь');
  var ch = el('button', { class: 'chvb', title: isOpen ? 'Свернуть' : 'Раскрыть', 'aria-label': isOpen ? 'Свернуть' : 'Раскрыть', onclick: function (e) { e.stopPropagation(); openMap[i] = !isOpen; draw(); } }); ch.innerHTML = isOpen ? ICO_UP : ICO_DOWN;
  function mv(d) {
    var j = i + d; if (j < 0 || j >= plan.length) return;
    var c0 = curIdx(), eff = plan.map(function (x, k) { return openMap[k] !== undefined ? openMap[k] : (k === c0); });
    var t = plan[i]; plan[i] = plan[j]; plan[j] = t; savePlan();
    var e = eff[i]; eff[i] = eff[j]; eff[j] = e;
    openMap = {}; eff.forEach(function (v, k) { openMap[k] = v; });
    sel = j; draw();
    var rows = $('res').children; if (rows[j] && rows[j].scrollIntoView) rows[j].scrollIntoView({ block: 'nearest' });
  }
  var mvs = [];
  if (i === sel) {
    var up = el('button', { class: 'mvb', title: 'Поднять выше', 'aria-label': 'Поднять выше', onclick: function (e) { e.stopPropagation(); mv(-1); } }), dn = el('button', { class: 'mvb', title: 'Опустить ниже', 'aria-label': 'Опустить ниже', onclick: function (e) { e.stopPropagation(); mv(1); } });
    up.innerHTML = ICO_UP; dn.innerHTML = ICO_DOWN; up.disabled = i === 0; dn.disabled = i === plan.length - 1;
    mvs = [up, dn];
  }
  var head = el('div', { class: 'ph', role: 'button', tabindex: '0', onclick: function () { sel = (sel === i ? -1 : i); draw(); } }, [
    el('div', { class: 'ph1' }, [num, s.dt ? el('span', { class: 'pdt', text: s.dt }) : null, boxEl(Object.assign({}, p || {}, { act: s.act })), flagEl(q.country || s.country), el('span', { class: 'sp' })].concat(mvs, [st, ch])),
    el('div', { class: 'nm', text: q.name || '(без названия)' }),
    addr(q) ? el('div', { class: 'sbw' }, [el('div', { class: 'sb', text: addr(q) }), copyBtn(nameAddr(q), 'Копировать название и адрес')]) : null]);
  w.appendChild(head);
  if (isOpen) {
    var body = el('div', { class: 'pb' }, detail(q, true));
    var left = [];
    if (p && !sure) {
      body.appendChild(el('div', { class: 'warn', text: 'На скриншоте: ' + [s.name, addr(s)].filter(Boolean).join(', ') }));
      left.push(el('button', { class: 'pbtn sm', text: 'Это другая точка', onclick: function () { s.forceNew = true; savePlan(); draw(); } }));
    }
    if (p && canEdit()) left.push(el('button', { class: 'pbtn sm', text: 'Править', onclick: function () { edit(p); } }));
    if (!p) left.push(el('button', { class: 'pbtn sm acc', text: 'Добавить в базу', onclick: function () {
      edit({ name: s.name || '', street: s.street || '', zip: s.zip || '', city: s.city || '', country: s.country || '', gate: '', ramp: '', notes: '', l: s.act === 'l', u: s.act === 'u' }); } }));
    left.forEach(function (b) { b.classList.add('xs'); });
    body.appendChild(el('div', { class: 'pact' }, left.concat([el('span', { class: 'sp' }), el('button', { class: 'pbtn sm ' + (s.done ? '' : 'done-btn'), text: s.done ? 'Вернуть в план' : 'Выполнено', onclick: function () { s.done = !s.done; savePlan(); openMap = {}; sel = -1; draw(); } })])));
    w.appendChild(body);
  }
  return w;
}
var clrArmed = false;
function drawPlan() {
  var card = $('planCard'); card.style.display = plan.length ? '' : 'none';
  if (!plan.length) return;
  var cur = curIdx(), done = plan.filter(function (s) { return s.done; }).length;
  $('planHd').textContent = cur < 0 ? 'План рейса · всё выполнено' : 'План рейса · выполнено ' + done + ' из ' + plan.length;
  var res = $('res'); res.replaceChildren();
  plan.forEach(function (s, i) { res.appendChild(planRow(i, s, cur)); });
  $('clrPlan').textContent = clrArmed ? 'Нажми ещё раз, чтобы очистить' : 'Очистить план';
}
$('clrPlan').onclick = function () {
  if (!clrArmed) { clrArmed = true; drawPlan(); setTimeout(function () { clrArmed = false; drawPlan(); }, 4000); return; }
  clrArmed = false; plan = []; openMap = {}; sel = -1; savePlan(); say('План очищен.'); draw();
};

/* ---------- создание плана из снимков ---------- */
function shotsUpd() {
  var n = shots.length;
  $('shotN').textContent = n ? 'Выбрано снимков: ' + n : '';
  $('build').style.display = n ? 'flex' : 'none';
  $('reset').style.display = n ? 'flex' : 'none';
  $('build').textContent = plan.length ? 'Добавить в план' : 'Создать план';
  if (n) say('Добавь ещё снимки или нажми «' + (plan.length ? 'Добавить в план' : 'Создать план') + '».');
}
function addShots(e) { [].slice.call(e.target.files).forEach(function (f) { shots.push(f); }); e.target.value = ''; shotsUpd(); }
$('gal').onchange = addShots; $('cam').onchange = addShots;
$('reset').onclick = function () { shots = []; say('Выбор сброшен.'); shotsUpd(); };
$('build').onclick = async function () {
  var files = shots.slice();
  if (!files.length || !ready) return;
  if (!window.Tesseract) { say('Распознавание не загрузилось. Нужен интернет при первом запуске.'); return; }
  var bar = $('bar'), bi = $('barI'); bar.style.display = 'block'; bi.style.width = '0';
  var found = plan.slice(), had = plan.length, worker = null, lastRaw = '';
  try {
    say('Готовлю распознавание…');
    var cur = 0;
    worker = await Tesseract.createWorker('eng+deu', 1, { logger: function (m) {
      if (m.status === 'recognizing text') bi.style.width = Math.round(((cur + m.progress) / files.length) * 100) + '%';
    } });
    for (var i = 0; i < files.length; i++) {
      cur = i; say('Читаю снимок ' + (i + 1) + ' из ' + files.length + '…');
      var r = await worker.recognize(await prep(files[i])), got = parse(r.data.text);
      lastRaw = r.data.text;
      if (!got.length) { r = await worker.recognize(await prep(files[i], true)); got = parse(r.data.text); if (r.data.text.length > lastRaw.length) lastRaw = r.data.text; }
      got.forEach(function (s) {
        var key = flat(s.zip + s.street), dup = null;
        found.forEach(function (f) { if (!dup && (flat(f.zip + f.street) === key || (f.zip === s.zip && sim(streetKey(f.street), streetKey(s.street)) > .85 && houseNo(f.street) === houseNo(s.street)))) dup = f; });
        if (dup) { if (!dup.dt && s.dt) dup.dt = s.dt; if (!dup.act && s.act) dup.act = s.act; } else found.push(s);
      });
    }
    found.forEach(function (s) { if (s.done === undefined) s.done = false; });
    var added = found.length - had;
    plan = found; savePlan(); shots = [];
    /* значки загрузки/выгрузки у точно найденных точек дописываются сами, дата изменения при этом не меняется */
    var seen = {};
    plan.forEach(function (s) {
      var m = findPoint(s);
      if (m && m.sure && s.act && !m.p[s.act]) { var pr = seen[m.p.id] || (seen[m.p.id] = {}); pr[s.act] = true; }
    });
    Object.keys(seen).forEach(function (id) { enqueue({ type: 'upd', id: id, patch: seen[id], quiet: true }); });
    say(added > 0 ? (had ? 'Добавлено в конец плана: ' + added + '. Всего ' + plan.length + '. Сверь с экраном.' : 'Найдено остановок: ' + added + '. Сверь с экраном.') : had ? 'Новых остановок нет: эти уже в плане.' : 'Адресов не нашёл. Попробуй снимок почётче.' + (lastRaw ? ' Прочитано: «' + lastRaw.replace(/\s+/g, ' ').trim().slice(0, 250) + '»' : ''));
  } catch (x) { say('Не получилось прочитать. Проверь интернет (первый запуск) и попробуй ещё раз.'); }
  try { if (worker) await worker.terminate(); } catch (x) {}
  bar.style.display = 'none'; shotsUpd(); draw();
  if (ops.length) sync();
};

/* ---------- база ---------- */
function baseRow(p) {
  var isOpen = !!openBase[p.id];
  var w = el('div', { class: 'pl' });
  var ch = el('span', { class: 'chv' }); ch.innerHTML = isOpen ? ICO_UP : ICO_DOWN;
  w.appendChild(el('div', { class: 'ph', role: 'button', tabindex: '0', onclick: function () { openBase[p.id] = !isOpen; drawBase(); } }, [
    el('div', { class: 'ph1' }, [boxEl(p), flagEl(p.country), el('span', { class: 'cty', text: p.city || '' }), el('span', { class: 'sp' }),
      pending[p.id] ? el('span', { class: 'tag new', text: 'не отправлено' }) : null, ch]),
    el('div', { class: 'nm', text: p.name || '(без названия)' })]));
  if (isOpen) {
    var b = el('div', { class: 'pb' }, detail(p));
    b.appendChild(el('button', { class: 'pbtn sm', text: 'Править', onclick: function () { requireEdit(function () { edit(p); }); } }));
    w.appendChild(b);
  }
  return w;
}
function drawBase() {
  $('baseScr').style.display = baseOpen ? 'block' : 'none';
  if (!baseOpen) { if (!$('ov').style.display || $('ov').style.display === 'none') document.body.style.overflow = ''; return; }
  document.body.style.overflow = 'hidden';
  var qv = flat($('q').value), box = $('base'); box.replaceChildren();
  var list = pts.filter(function (p) { return flat(p.name + p.city + p.zip + p.street + p.country).indexOf(qv) >= 0; }).sort(function (a, b) { return String(a.name).localeCompare(b.name); });
  list.slice(0, baseLim).forEach(function (p) { box.appendChild(baseRow(p)); });
  if (!list.length) box.appendChild(el('div', { class: 'msg', text: pts.length ? 'Ничего не найдено.' : 'База пуста.' }));
  var more = $('more'); more.style.display = list.length > baseLim ? 'flex' : 'none'; more.textContent = 'Показать ещё (' + (list.length - baseLim) + ')';
}
function draw() { $('baseN').textContent = pts.length; $('baseT').textContent = pts.length + ' точек'; drawPlan(); drawBase(); }
function openBaseScr() { if (baseOpen) return; baseOpen = true; try { history.pushState({ pb: 1 }, ''); } catch (e) {} drawBase(); }
function closeBaseScr() { baseOpen = false; drawBase(); }
window.addEventListener('popstate', function () { if (baseOpen) { closeSheet(); closeBaseScr(); } });
$('baseBtn').onclick = openBaseScr;
$('baseBack').onclick = function () { if (history.state && history.state.pb) history.back(); else closeBaseScr(); };
$('back').onclick = function (e) { e.preventDefault(); if (history.length > 1) history.back(); else location.href = '../index.html'; };
$('q').oninput = function () { baseLim = 60; drawBase(); };
$('more').onclick = function () { baseLim += 60; drawBase(); };
$('sync').onclick = async function () { say('Обновляю базу…'); var ok = await sync(); say(ok ? 'База обновлена: ' + pts.length + ' точек.' : 'Не получилось обновить: ' + lastErr + (ops.length ? ' Правки ждут отправки.' : '')); };
$('pend').onclick = $('sync').onclick;
$('addOne').onclick = function () { edit({ country: 'DE' }); };

/* ---------- правка (только в базе) ---------- */
function coord(s) { var m = String(s || '').match(/(-?\d{1,2}\.\d{3,})[^\d-]+(-?\d{1,3}\.\d{3,})/); return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? m[1] + ', ' + m[2] : ''; }
function closeSheet() { $('ov').style.display = 'none'; $('ov').style.alignItems = ''; document.body.style.overflow = baseOpen ? 'hidden' : ''; $('sheet').replaceChildren(); }
function edit(p) {
  if (!ready) { say('Подожди, база ещё не загрузилась.'); return; }
  var f = {};
  function inp(k, label, ph) { var i = el('input', { placeholder: ph || '', autocomplete: 'off' }); i.value = p[k] || ''; f[k] = i; return el('label', {}, [document.createTextNode(label), i]); }
  var notes = el('textarea', { rows: '4', placeholder: 'Нажми микрофон на клавиатуре и наговори' }); notes.value = p.notes || '';
  var err = el('div', { class: 'err', role: 'alert' }), armed = false;
  var fl = { l: !!p.l, u: !!p.u };
  function tg(k, text) {
    var b = el('button', { class: 'pbtn sm', style: 'width:100%' });
    var paint = function () { b.innerHTML = boxIco(k === 'l', k === 'u', 20) + '<span>' + text + '</span>'; b.classList.toggle('acc', fl[k]); };
    b.onclick = function () { fl[k] = !fl[k]; paint(); }; paint(); return b;
  }
  var kinds = el('div', { class: 'g3' }, [tg('l', 'Загрузка'), tg('u', 'Выгрузка')]);
  $('sheet').replaceChildren(
    el('b', { text: p.id ? 'Правка точки' : 'Новая точка' }),
    inp('name', 'Фирма'), inp('street', 'Улица и дом'),
    el('div', { class: 'g2' }, [inp('zip', 'Индекс'), inp('city', 'Город')]),
    inp('country', 'Страна (DE, NL, BE, LU…)'),
    inp('gate', 'Координаты заезда', '49.90796, 8.49559'), inp('ramp', 'Координаты рампы или офиса', 'что это, напиши в заметке'),
    kinds, el('label', {}, [document.createTextNode('Заметка'), notes]), err,
    el('div', { class: 'g3' }, [
      el('button', { class: 'pbtn acc', text: 'Сохранить', onclick: async function (e) {
        var btn = e.currentTarget, v = function (k) { return f[k].value.trim(); };
        for (var k of ['gate', 'ramp']) if (v(k) && !coord(v(k))) { err.textContent = 'Не понял координаты. Нужно так: 49.90796, 8.49559'; return; }
        if (!v('name') && !v('street')) { err.textContent = 'Впиши название или адрес.'; return; }
        var rec = { id: p.id || newId(), name: v('name'), street: v('street'), zip: v('zip'), city: v('city'), country: v('country').toUpperCase(), gate: coord(v('gate')), ramp: coord(v('ramp')), notes: notes.value.trim(), l: fl.l, u: fl.u };
        btn.disabled = true; btn.textContent = 'Сохраняю…';
        var r = await saveRec(rec, p.id ? p : null);
        closeSheet(); if (r === 'same') say('Без изменений.'); else savedMsg(r);
      } }),
      el('button', { class: 'pbtn', text: 'Отмена', onclick: closeSheet })]),
    p.id && canDel() ? el('button', { class: 'pbtn red', text: 'Удалить точку', onclick: async function (e) {
      var btn = e.currentTarget;
      if (!armed) { armed = true; btn.textContent = 'Нажми ещё раз, чтобы удалить'; return; }
      btn.disabled = true; err.textContent = '';
      try {
        if (!pending[p.id] || cache.rows.some(function (r) { return r.id === p.id; })) await cloudDelete(p.id);
        cache.rows = cache.rows.filter(function (x) { return x.id !== p.id; }); lsSet(K_CACHE, cache);
        ops = ops.filter(function (o) { return o.id !== p.id; }); lsSet(K_OPS, ops); rebuild();
        closeSheet(); say('Точка удалена.'); draw(); syncUi();
      } catch (x) { err.textContent = 'Не удалилось: ' + x.message; btn.disabled = false; armed = false; btn.textContent = 'Удалить точку'; }
    } }) : null);
  $('ov').style.display = 'flex'; document.body.style.overflow = 'hidden';
}
$('ov').onclick = function (e) { if (e.target === $('ov')) closeSheet(); };

/* ---------- резервная копия ---------- */
$('exp').onclick = function () {
  var a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(pts, null, 1)], { type: 'application/json' })), download: 'moi-tochki.json' });
  document.body.appendChild(a); a.click(); a.remove(); say('Файл скачан.');
};
$('impBtn').onclick = function () { requireEdit(function () { $('imp').click(); }); };
$('authBtn').onclick = function () { if (sessUser()) logout(); else loginSheet(); };
$('imp').onchange = async function (e) {
  var fl = e.target.files[0]; e.target.value = ''; if (!fl || !ready || !canEdit()) return;
  try {
    var a = JSON.parse(await fl.text()), n = 0, seen = {};
    if (!Array.isArray(a)) throw new Error('bad');
    a.forEach(function (p) {
      if (!p || !(p.name || p.street)) return;
      var id = /^[\w-]+$/.test(p.id || '') ? p.id : newId();
      if (seen[id]) return; seen[id] = 1;
      enqueue({ type: 'ins', id: id, rec: { id: id, name: esc(p.name), street: esc(p.street), zip: esc(p.zip), city: esc(p.city), country: esc(p.country), gate: coord(p.gate), ramp: coord(p.ramp), notes: esc(p.notes), l: !!p.l, u: !!p.u } }); n++;
    });
    if (!n) { say('В файле нет точек.'); return; }
    draw(); await sync();
    say(ops.length ? 'Загружено в телефон: ' + n + '. В облако отправится, когда появится связь.' : 'Загружено в облако точек: ' + n);
  } catch (x) { say('Этот файл не подошёл.'); }
};

/* ---------- запуск ---------- */
var retryBtn = null;
function waitLogin() {
  var w = lsGet(K_WAIT, null);
  if (w && w.mail && Date.now() - w.at < 3600000 && !sessUser() && $('ov').style.display !== 'flex') loginSheet();
}
document.addEventListener('visibilitychange', function () { if (!document.hidden) waitLogin(); });
async function init() {
  if (retryBtn) { retryBtn.remove(); retryBtn = null; }
  cache = lsGet(K_CACHE, { at: '', rows: [] }); ops = lsGet(K_OPS, []); plan = lsGet(K_PLAN, []);
  if (!Array.isArray(ops)) ops = []; if (!Array.isArray(plan)) plan = [];
  rebuild(); draw(); syncUi(); shotsUpd(); authUi();
  waitLogin();
  if (cache.at) {
    setReady(true); say('База на телефоне: ' + pts.length + ' точек. Обновляю…');
    var ok = await sync();
    say(ok ? 'База обновлена: ' + pts.length + ' точек.' : 'Работаю без связи с облаком (' + lastErr + ') — база из телефона.');
    return;
  }
  setReady(false); say('Загружаю базу из облака…');
  if (await sync()) { setReady(true); say('База загружена: ' + pts.length + ' точек.'); }
  else {
    say(lastErr + ' Первый раз базу нужно загрузить из облака, пока нет связи распознавание и поиск недоступны.');
    retryBtn = el('button', { class: 'pbtn sm', text: 'Повторить', style: 'margin-top:8px', onclick: init });
    $('msg').after(retryBtn);
  }
}
window.addEventListener('online', function () { if (ready) sync(); });
init();
})();
