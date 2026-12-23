/* plan.js — расчёт графика (копия логики из schedule.html), чтобы главная страница знала плановый съезд.
   Функции взяты как есть; снаружи доступен только window.planTimeline(schedule, dayName). */
(function () {
var DAY = 86400000;
var DAYS = {'Воскресенье':0,'Понедельник':1,'Вторник':2,'Среда':3,'Четверг':4,'Пятница':5,'Суббота':6};
var sch = null, W = 6, preview = null;
function pad(n){ return String(n).padStart(2,'0'); }
function dn(s){ var p = s.split('-').map(Number); return Math.round(Date.UTC(p[0],p[1]-1,p[2]) / DAY); }
function wNow(){ var p={}; new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).forEach(function(x){p[x.type]=x.value;}); return new Date(+p.year,+p.month-1,+p.day); }
function iso(n){ var d = new Date(n*DAY); return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate()); }
function wd(n){ return new Date(n*DAY).getUTCDay(); }
function todayN(){ var t = wNow(); return Math.round(Date.UTC(t.getFullYear(),t.getMonth(),t.getDate()) / DAY); }
function fmt(n){ var d = new Date(n*DAY); return pad(d.getUTCDate())+'.'+pad(d.getUTCMonth()+1); }
function fmtY(n){ return fmt(n)+'.'+new Date(n*DAY).getUTCFullYear(); }
function nextWdAfter(n, W){ var x = n+1; while (wd(x) !== W) x++; return x; }
function nextWdOnOrAfter(n, W){ var x = n; while (wd(x) !== W) x++; return x; }
// конец работы, если заезд в день s: в контрольный день — N недель, иначе до ближайшей контрольной субботы и ещё N-1 неделя
function workEndFrom(s, N, W){ return wd(s) === W ? s + N*7 : nextWdAfter(s, W) + (N-1)*7; }
// заезд после выезда в день e: до ближайшей контрольной субботы (или сам день, если он контрольный) и ещё M недель
function arrivalAfter(e, M, W){ return nextWdOnOrAfter(e, W) + M*7; }
function wdName(n){ return ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][wd(n)]; }

/* ---------- расчёт графика ---------- */
var EDIT_WIN = 21;   // правка относится к ближайшему выезду/заезду в пределах трёх недель
function takeNear(list, target, min){
  var bi = -1, bd = EDIT_WIN + 1;
  for (var i = 0; i < list.length; i++){
    if (list[i].used || list[i].n < min) continue;
    var dd = Math.abs(list[i].n - target);
    if (dd < bd){ bd = dd; bi = i; }
  }
  if (bi < 0) return null;
  list[bi].used = true; return list[bi];
}
function buildTimeline(over){
  over = over || {};
  var ends = (over.ends || []).map(function(x){ return {n:x.n, d:x.d, k:'end', used:false}; });
  var arrs = (over.arrs || []).map(function(x){ return {n:x.n, d:x.d, k:'arr', used:false}; });
  var applied = [];
  var N = sch.work, M = sch.home, T = todayN();
  var cad = sch.cadences.map(function(c){ return {s:dn(c.start), e:c.end ? dn(c.end) : null}; }).sort(function(a,b){ return a.s-b.s; });
  var vac = sch.vacations.map(function(v){ return {s:dn(v.start), e:dn(v.end)}; });
  var st = new Map(), blocks = [];
  if (!cad.length) return {empty:true, st:st, blocks:blocks, vacSet:new Set(), vacWarn:[], applied:[], pending:null};
  function mark(a, b, t, f){ if (b < a) return; for (var x = a; x <= b; x++) st.set(x, t); blocks.push({t:t, s:a, e:b, f:!!f}); }

  var lastEnd = null, openInfo = null;
  for (var i = 0; i < cad.length; i++){
    var c = cad[i], nxt = cad[i+1], e = c.e, open = false;
    if (e === null && sch.free){
      e = nxt ? nxt.s - 1 : Math.max(T, c.s);      // свободный график: незакрытая каденция идёт до сегодня, прогноза нет
      open = true;
    } else if (e === null){
      var p0 = workEndFrom(c.s, N, W);
      if (!nxt){
        var oe = takeNear(ends, p0, c.s), pe;
        if (oe){ applied.push({k:'end', d:oe.d, from:p0}); e = oe.n; pe = e; }
        else { pe = p0; e = T > p0 ? nextWdOnOrAfter(T, W) : p0; }
        openInfo = {c:c, pe:pe};
      } else e = p0;
    }
    if (nxt) e = Math.min(e, nxt.s - 1);
    if (e < c.s) e = c.s;
    mark(c.s, e, 'w');
    if (open && !nxt) blocks[blocks.length - 1].o = true;
    if (nxt) mark(e+1, nxt.s-1, 'h'); else lastEnd = e;
  }

  function attach(a, endDay){
    var changed = true;
    while (changed){
      changed = false;
      for (var k = 0; k < vac.length; k++){
        var v = vac[k];
        if (v.e >= a && v.s <= a+6 && v.e > endDay){
          var na = nextWdAfter(v.e, W);
          if (na > a){ a = na; changed = true; }
        }
      }
    }
    return a;
  }

  var horizon = Math.max(T, lastEnd) + 365*3 + 60, end = lastEnd;
  while (!sch.free){
    var a = attach(arrivalAfter(end, M, W), end);
    var ea = takeNear(arrs, a, end + 1);
    if (ea){ applied.push({k:'arr', d:ea.d, from:a}); a = ea.n; }
    if (a > horizon){ mark(end+1, horizon, 'h', true); break; }
    mark(end+1, a-1, 'h', true);
    var e2 = workEndFrom(a, N, W);
    var ee = takeNear(ends, e2, a);
    if (ee){ applied.push({k:'end', d:ee.d, from:e2}); e2 = ee.n; }
    mark(a, e2, 'w', true);
    end = e2;
  }

  var pending = null;
  if (openInfo){ if (openInfo.pe <= T) pending = {k:'end', n:openInfo.pe}; }
  else { for (var bi = 0; bi < blocks.length; bi++){ if (blocks[bi].t === 'w' && blocks[bi].f){ if (blocks[bi].s <= T) pending = {k:'arr', n:blocks[bi].s}; break; } } }
  var vacSet = new Set();
  vac.forEach(function(v){ for (var x = v.s; x <= v.e; x++) vacSet.add(x); });
  var vacWarn = vac.map(function(v){ for (var x = v.s; x <= v.e; x++){ if (st.get(x) === 'w') return true; } return false; });
  // после даты окончания визы график не строим: заезд после визы заранее не известен
  // (только пока текущая каденция началась не позже визы; если после визы уже начата новая — дата визы устарела, дни между каденциями остаются «дома»)
  if (okDate(sch.visaEnd) && cad[cad.length - 1].s <= dn(sch.visaEnd)){
    var vz = dn(sch.visaEnd);
    st.forEach(function(_, x){ if (x > vz) st.delete(x); });
    blocks = blocks.filter(function(b){ return b.s <= vz; }).map(function(b){ return b.e > vz ? {t:b.t, s:b.s, e:vz, f:b.f} : b; });
    if (pending && pending.n > vz) pending = null;
    // дни после визы, которые уже наступили, — «дома» (отпуск поверх них показывается как отпуск); будущие остаются пустыми
    if (T > vz){ for (var hx = vz + 1; hx <= T; hx++) st.set(hx, 'h'); blocks.push({t:'h', s:vz + 1, e:T, f:false}); }
  }
  return {empty:false, st:st, blocks:blocks, vacSet:vacSet, vacWarn:vacWarn, applied:applied, pending:pending};
}
function dayStatus(tl, x){ return tl.vacSet.has(x) ? 'v' : (tl.st.get(x) || ''); }
function whereNow(tl, T){
  var cur = null, prev = null, next = null;
  tl.blocks.forEach(function(b){
    if (b.t !== 'w') return;
    if (b.s <= T && T <= b.e) cur = b;
    else if (b.e < T) prev = b;
    else if (b.s > T && !next) next = b;
  });
  return {cur:cur, prev:prev, next:next};
}

/* ---------- сценарий «сдвиг»: просмотр и сохранённый план ---------- */
var preview = null;   // {k:'end'|'arr', d:'YYYY-MM-DD'} — просмотр без сохранения
function overFrom(withPreview){
  var list = sch.edits.slice();
  if (withPreview && preview){
    var pn = dn(preview.d);
    list = list.filter(function(x){ return !(x.k === preview.k && Math.abs(dn(x.d) - pn) <= EDIT_WIN); });
    list.push({k:preview.k, d:preview.d});
  }
  function pick(k){ return list.filter(function(x){ return x.k === k; }).map(function(x){ return {n:dn(x.d), d:x.d}; }); }
  return {ends:pick('end'), arrs:pick('arr')};
}
function activeOver(){ return overFrom(true); }


// защита от битых данных (например, из повреждённой копии): числа вахты 1–12, даты только вида ГГГГ-ММ-ДД в 2000–2100
function okDate(s){ return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && +s.slice(0,4) >= 2000 && +s.slice(0,4) <= 2100 && !isNaN(dn(s)); }
function okNum(n, d){ n = parseInt(n, 10); return (n >= 1 && n <= 12) ? n : d; }
function clean(s){
  var c = Object.assign({}, s);
  c.free = !!s.free;
  c.visaEnd = okDate(s.visaEnd) ? s.visaEnd : null;
  c.work = okNum(s.work, 4); c.home = okNum(s.home, 2);
  c.cadences = (s.cadences || []).filter(function(x){ return x && okDate(x.start); }).map(function(x){ return {start:x.start, end: okDate(x.end) ? x.end : null}; });
  c.vacations = (s.vacations || []).filter(function(x){ return x && okDate(x.start) && okDate(x.end) && x.end >= x.start; });
  c.edits = (s.edits || []).filter(function(x){ return x && okDate(x.d); });
  return c;
}
function setCtx(schedule, dayName) {
  sch = clean(schedule);
  W = DAYS[dayName] !== undefined ? DAYS[dayName] : 6;
}
function normalized(schedule) {
  var s = Object.assign({work:4, home:2, cadences:[], vacations:[], edits:[]}, schedule);
  if (!Array.isArray(s.edits)) s.edits = [];
  if (!Array.isArray(s.cadences)) s.cadences = [];
  if (!Array.isArray(s.vacations)) s.vacations = [];
  if (s.plan){ s.edits = s.edits.slice(); if (s.plan.end) s.edits.push({k:'end', d:s.plan.end}); if (s.plan.arrival) s.edits.push({k:'arr', d:s.plan.arrival}); }
  return s;
}
/* дни месяца (m: 0–11) по статусам: w — работа, v — отпуск; единый подсчёт для календаря и доходов */
function monthDays(tl, y, m){
  var first = Math.round(Date.UTC(y, m, 1) / 86400000), n = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), w = 0, v = 0;
  for (var i = 0; i < n; i++){ var s = dayStatus(tl, first + i); if (s === 'w') w++; else if (s === 'v') v++; }
  return {w: w, v: v};
}
window.Plan = {
  EDIT_WIN: EDIT_WIN,
  dayStatus: dayStatus,
  monthDays: monthDays,
  whereNow: whereNow,
  overFrom: function (schedule, pv) { sch = clean(schedule); preview = pv || null; var r = overFrom(!!pv); preview = null; return r; },
  buildTimeline: function (schedule, dayName, over) { setCtx(schedule, dayName); return buildTimeline(over); }
};
/* для главной страницы: расчёт по сохранённому графику, без просмотра */
window.planTimeline = function (schedule, dayName) {
  if (!schedule) return null;
  var s = normalized(schedule);
  setCtx(s, dayName);
  var tl = buildTimeline(overFrom(false));
  tl.T = todayN(); tl.iso = iso; tl.where = whereNow;
  return tl;
};
})();
