/* shifts.js — недели, смены и журнал.
   Подключается из index.html. Здесь вся логика смен: кнопки «Начало недели / Начало смены / Конец смены»,
   журнал (книжечка), правка записей, контроль 144 часов. Сюда же добавлять будущие правила (9/10/15 ч и т.д.).
   Использует из index.html: userProfile, profiles, currentProfileIndex, saveProfilesStorage, showToast, updateDashboard. */

// ================= НЕДЕЛИ И СМЕНЫ: журнал =================
// Структура: userProfile.weeks = [{ start:'ДД.ММ.ГГГГ ЧЧ:ММ', end:null|строка, shifts:[{start, end}] }]
// Последняя неделя считается текущей. Старые поля weekStart/shiftStart/shiftEnd держим синхронными (для главного экрана и паузы).
const WEEK_MS = 144 * 3600 * 1000;
// «Сейчас» по Варшаве: возвращает мс такие, что локальные геттеры Date (getHours и т.д.) дают варшавские часы
function nowW() {
    const p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
    return new Date(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute).getTime();
}
const jPad = n => String(n).padStart(2, '0');
const noYearStr = str => String(str).replace(/\.(\d{4})(?= )/, '');
function parseDT(s) {
    if (!s) return null;
    const m = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2})$/.exec(s);
    return m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]).getTime() : null;
}
function fmtDT(ms) {
    const d = new Date(ms);
    return `${jPad(d.getDate())}.${jPad(d.getMonth() + 1)}.${d.getFullYear()} ${jPad(d.getHours())}:${jPad(d.getMinutes())}`;
}
function ensureWeeks(p) {
    if (!p || Array.isArray(p.weeks)) return;
    p.weeks = [];
    if (p.weekStart) {
        const w = { start: p.weekStart, end: null, shifts: [] };
        if (p.shiftStart) w.shifts.push({ start: p.shiftStart, end: p.shiftEnd || null });
        p.weeks.push(w);
    }
}
function syncLegacy(p) {
    const w = p.weeks[p.weeks.length - 1];
    if (!w) { p.weekStart = null; p.shiftStart = null; p.shiftEnd = null; return; }
    p.weekStart = w.start;
    const s = w.shifts[w.shifts.length - 1];
    p.shiftStart = s ? s.start : null;
    p.shiftEnd = s ? (s.end || null) : null;
}
function persistJournal() {
    syncLegacy(userProfile);
    profiles[currentProfileIndex] = userProfile;
    saveProfilesStorage();
    updateDashboard();
}
function curWeek() {
    ensureWeeks(userProfile);
    return userProfile.weeks[userProfile.weeks.length - 1] || null;
}
function weekLastClosedEnd(w) {
    let best = parseDT(w.start);
    w.shifts.forEach(s => { const e = parseDT(s.end); if (e !== null && e > best) best = e; });
    return best;
}
function weekExpired(w, nowMs) {
    const s = w ? parseDT(w.start) : null;
    return s !== null && (nowMs - s) > WEEK_MS;
}
// Неделя не заканчивается по часам: её закрывает только новая неделя или конец каденции (по графику).
// 144 ч от начала недели — лишь ориентир (срок начала недельного отдыха), он ничего не блокирует.
function weekPast144(w, nowMs) { return weekExpired(w, nowMs); }
// Рабочий блок графика, к которому относится неделя w (по дате её начала). null — график не задан.
function weekBlock(w) {
    try {
        if (!w || typeof window.planTimeline !== 'function' || !userProfile || !userProfile.schedule) return null;
        const p = String(w.start).split(' ')[0].split('.');
        if (p.length < 3) return null;
        const ws = Math.round(Date.UTC(+p[2], +p[1] - 1, +p[0]) / 86400000);
        const tl = window.planTimeline(userProfile.schedule, userProfile.day || 'Суббота');
        if (!tl || tl.empty) return null;
        const blk = tl.blocks.filter(b => b.t === 'w' && b.e >= ws).sort((x, y) => x.s - y.s)[0];
        return blk ? { blk: blk, T: tl.T } : null;
    } catch (e) { return null; }
}
// Закончилась ли каденция, в которой началась неделя w. null — график не задан.
function weekClosedByCadence(w) {
    const r = weekBlock(w);
    if (!r) return null;
    const last = w.shifts[w.shifts.length - 1];
    if (last && !last.end) return false;          // смена ещё идёт — неделя не закрыта
    return r.T > r.blk.e;
}
// Каденция фактически закончена: по графику она уже прошла, либо сегодня её последний день и все смены закрыты.
// Нужна только для главного блока статуса; остальная логика недель остаётся на weekClosedByCadence.
function cadenceOver(w) {
    const c = weekClosedByCadence(w);
    if (c !== false) return c;
    const r = weekBlock(w), last = w && w.shifts && w.shifts[w.shifts.length - 1];
    return !!(r && last && last.end && r.T >= r.blk.e);
}
// Начались ли недели a и b в одной каденции (между ними не было дома). Без графика считаем, что да.
function sameCadence(a, b) {
    const x = weekBlock(a), y = weekBlock(b);
    return !x || !y || x.blk.s === y.blk.s;
}
function durStr(a, b) {
    const mins = Math.max(0, Math.round((b - a) / 60000));
    return `${Math.floor(mins / 60)}:${jPad(mins % 60)}`;
}

// --- универсальное подтверждение ---
let flowYes = null;
function flowConfirm(title, text, yesText, onYes, noText) {
    flowYes = onYes;
    document.getElementById('flowNo').innerText = noText || 'Отмена';
    document.getElementById('flowTitle').innerText = title;
    document.getElementById('flowText').innerText = text;
    document.getElementById('flowYes').innerText = yesText || 'Да';
    // обычное подтверждение: акцент на «Да». Если задана своя подпись «Нет» (вопрос с безопасным ответом по умолчанию) — акцент на «Нет»
    const ACC = 'background:#f5a524;color:#1f1300;font-weight:700;', NEU = 'background:#2f3550;color:#c9cfdf;font-weight:600;', BASE = 'border-radius:12px;padding:10px;font-size:12px;';
    document.getElementById('flowNo').style.cssText = BASE + (noText ? ACC : NEU);
    document.getElementById('flowYes').style.cssText = BASE + (noText ? NEU : ACC);
    document.getElementById('flowModal').style.display = 'flex';
}
function flowClose(ok) {
    document.getElementById('flowModal').style.display = 'none';
    const f = flowYes; flowYes = null;
    if (ok && f) f();
}

// --- действия ---
function confirmStartWeek() {
    const c = curWeek(), l = c && c.shifts[c.shifts.length - 1];
    if (l && !l.end) { showToast('⚠️ Идёт смена (с ' + noYearStr(l.start) + '). Сначала завершите её.'); return; }
    document.getElementById('weekModal').classList.remove('hidden');
}
function closeWeekModal(ok) {
    document.getElementById('weekModal').classList.add('hidden');
    if (ok) { if (homeNow()) askArrive(startWeekNow); else startWeekNow(); }
}
// Новая неделя: прошлая закрывается по концу её последней закрытой смены
function startWeekNow() {
    if (jDebounce('start')) return;
    ensureWeeks(userProfile);
    const now = fmtDT(nowW());
    const cur = curWeek();
    if (cur && !cur.end) cur.end = fmtDT(weekLastClosedEnd(cur));
    userProfile.weeks.push({ start: now, end: null, shifts: [{ start: now, end: null }] });
    persistJournal();
    showToast(`✅ Неделя начата, смена открыта:\n${now}`);
    if (typeof restAsk === 'function') setTimeout(restAsk, 1200);
}
// защита от двойного нажатия: повтор того же действия в течение 4 с игнорируется
const jDeb = {};
function jDebounce(k) {
    const n = Date.now();
    if (jDeb[k] && n - jDeb[k] < 4000) { showToast('Уже записано'); return true; }
    jDeb[k] = n; return false;
}
function doStartShift() {
    if (jDebounce('start')) return;
    const cur = curWeek();
    const now = fmtDT(nowW());
    cur.shifts.push({ start: now, end: null });
    persistJournal();
    showToast(`✅ Смена начата:\n${now}`);
}
// По графику сегодня дома (каденции нет)? Только для обычного графика с заданными каденциями.
function homeNow() {
    try {
        const sc = userProfile && userProfile.schedule;
        if (!sc || sc.free || typeof window.planTimeline !== 'function') return false;
        const tl = window.planTimeline(sc, userProfile.day || 'Суббота');
        if (!tl || tl.empty) return false;
        return !tl.where(tl, tl.T).cur;
    } catch (e) { return false; }
}
// Заезд сегодня: будущие заезды в графике убираем, ставим каденцию с сегодняшнего дня
function moveArrivalToToday() {
    const sc = userProfile.schedule, p = fmtDT(nowW()).split(' ')[0].split('.');
    const todayIso = p[2] + '-' + p[1] + '-' + p[0];
    const dnum = x => { const q = String(x).split('-'); return Math.round(Date.UTC(+q[0], +q[1] - 1, +q[2]) / 86400000); };
    const n = dnum(todayIso), win = (window.Plan && Plan.EDIT_WIN) || 21;
    sc.cadences = (sc.cadences || []).filter(c => c.start < todayIso);
    sc.cadences.push({ start: todayIso, end: null });
    sc.cadences.sort((a, b) => a.start < b.start ? -1 : 1);
    sc.edits = (sc.edits || []).filter(x => !(x.k === 'arr' && Math.abs(dnum(x.d) - n) <= win));
}
function askArrive(then) {
    flowConfirm('Начать новую вахту?', 'По графику сейчас ты дома. Вахта начнётся сегодня, заезд в графике переносится на сегодня (запланированный заезд заменится).', 'Начать', () => { moveArrivalToToday(); then(); });
}
function startShiftAction() {
    const cur = curWeek();
    if (!cur) { if (homeNow()) askArrive(startWeekNow); else startWeekNow(); return; }
    if (weekClosedByCadence(cur) === true) {
        if (homeNow()) { askArrive(startWeekNow); return; }
        flowConfirm('Начать новую неделю?', `Каденция, в которой началась неделя (${noYearStr(cur.start)}), закончилась по графику. Неделя начнётся сейчас вместе со сменой.`, 'Начать', startWeekNow);
        return;
    }
    const last = cur.shifts[cur.shifts.length - 1];
    if (last && !last.end) {
        flowConfirm('Предыдущая смена не закрыта', `Смена с ${noYearStr(last.start)} без конца. Начать новую? У предыдущей в журнале останется прочерк.`, 'Начать новую', doStartShift);
        return;
    }
    doStartShift();
}
function endShiftAction() {
    const cur = curWeek();
    const last = cur && cur.shifts[cur.shifts.length - 1];
    if (!last || last.end) { showToast('Нет открытой смены'); return; }
    if (jDebounce('end')) return;
    const now = fmtDT(nowW());
    const st = parseDT(last.start);
    last.end = now;
    persistJournal();
    // окно закрытия: пауза 3 ч (только если смена от 3 ч; нужна для суточного отдыха) и распечатка (всегда)
    endDialog(last, now, st !== null && nowW() - st >= 3 * 3600000);
}
let endLast = null;
function endDialog(last, now, withP3) {
    endLast = last;
    document.getElementById('endTime').innerText = '⏹ ' + now;
    document.getElementById('endP3Row').style.display = withP3 ? 'block' : 'none';
    endSet('endP3', false); endSet('endPR', false);
    document.getElementById('endModal').style.display = 'flex';
}
function endSet(id, on) {
    const e = document.getElementById(id), c = e.dataset.c, bx = e.firstChild;
    e.dataset.on = on ? '1' : '0';
    e.style.borderColor = on ? c : '#343a52';
    e.style.background = on ? c + '1a' : '#1f2333';
    bx.style.borderColor = on ? c : '#6a7396';
    bx.style.background = on ? c : 'transparent';
    bx.style.color = '#10131f';
    bx.innerText = on ? '✓' : '';
}
function endTog(id) { endSet(id, document.getElementById(id).dataset.on !== '1'); }
function endDone() {
    document.getElementById('endModal').style.display = 'none';
    const l = endLast; endLast = null; if (!l) return;
    const p3 = document.getElementById('endP3Row').style.display !== 'none' && document.getElementById('endP3').dataset.on === '1';
    const pr = document.getElementById('endPR').dataset.on === '1';
    if (p3) l.p3 = 1;
    if (pr) l.pr = 1;
    if (p3 || pr) persistJournal();
}

// --- окно журнала ---
let jOpen = {}, jGOpen = {};
function openJournal() {
    ensureWeeks(userProfile);
    jOpen = {}; jGOpen = {};
    renderJournal();
    document.getElementById('journalModal').style.display = 'flex';
}
function closeJournal() { document.getElementById('journalModal').style.display = 'none'; }
const JWD = ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
const jHM = ms => { const m = Math.round(ms / 60000); return Math.floor(m / 60) + ':' + jPad(m % 60); };
const jD = ms => jPad(new Date(ms).getDate()) + '.' + jPad(new Date(ms).getMonth() + 1);
const jT = ms => jPad(new Date(ms).getHours()) + ':' + jPad(new Date(ms).getMinutes());
// ночной период задаётся в профиле (по умолчанию 00:00–04:00, время смен — по Варшаве); смена «попадает» в него, если хоть минута пересекается с окном
function jNightWin() {
    const n = (userProfile && userProfile.night) || {};
    const p = s => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? (+m[1] * 60 + +m[2]) : null; };
    let f = p(n.from), t = p(n.to);
    if (f === null || t === null) { f = 0; t = 240; }
    return { f: f, t: t };
}
function jNightLabel() {
    const w = jNightWin(), h = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    return h(w.f) + '–' + h(w.t);
}
let jMoonSeen = false;
function jNight(a, b) {
    if (a === null) return false;
    const end = b !== null ? b : nowW();
    if (end <= a) return false;
    const w = jNightWin();
    if (w.f === w.t) return false;
    const d0 = new Date(a); d0.setHours(0, 0, 0, 0);
    for (let k = -1; ; k++) {
        const y = d0.getFullYear(), m = d0.getMonth(), d = d0.getDate() + k;
        const s = new Date(y, m, d, 0, w.f).getTime();
        const e = w.t > w.f ? new Date(y, m, d, 0, w.t).getTime() : new Date(y, m, d + 1, 0, w.t).getTime();
        if (s >= end) break;
        if (a < e && end > s) return true;
    }
    return false;
}
const J_PRINT = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-1px;"><path d="M6 2h12v20l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 22z"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>';
const PR_COL = '#4fd1e6';
const J_MOON = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-1px;"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
function jShiftRow(wi, si, w, isCurWeek) {
    const s = w.shifts[si];
    const a = parseDT(s.start), b = parseDT(s.end);
    const lastShift = si === w.shifts.length - 1;
    const now = nowW();
    const work = (b !== null && a !== null) ? jHM(b - a) : (isCurWeek && lastShift ? 'идёт' : '');
    const day = a !== null ? JWD[new Date(a).getDay()] + ' ' + jD(a) : '';
    const times = (a !== null ? jT(a) : '?') + ' → ' + (b !== null ? ((a !== null && jD(b) !== jD(a) ? jD(b) + ' ' : '') + jT(b)) : '<span style="color:var(--yellow);">—</span>');
    let rest = '', restOn = false;
    const nx = w.shifts[si + 1];
    if (b !== null && nx) { const na = parseDT(nx.start); if (na !== null && na > b) rest = jHM(na - b); }
    else if (b !== null && lastShift) {
        const nw = userProfile.weeks[wi + 1];
        const na = nw ? parseDT(nw.start) : null;
        if (nw && na !== null && sameCadence(w, nw)) {
            // отдых после последней смены — до начала следующей недели
            if (na > b) rest = jHM(na - b);
        } else {
            // последняя смена каденции: пауза идёт до конца дня съезда (00:00 следующих суток), дальше уже дом
            const r = weekBlock(w);
            if (r) {
                const d = new Date(r.blk.e * 86400000);
                const endMs = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1).getTime();
                if (r.T > r.blk.e) { if (endMs > b) rest = jHM(endMs - b); }
                else if (isCurWeek && !nw && now > b) { rest = jHM(now - b); restOn = true; }
            } else if (isCurWeek && !nw && now > b) { rest = jHM(now - b); restOn = true; }
        }
    }
    const prI = s.pr ? `<span title="Распечатка" style="color:${PR_COL};margin-left:6px;">${J_PRINT}</span>` : '';
    const moon = (jMoonSeen = jMoonSeen || jNight(a, b)) && jNight(a, b) ? `<span style="color:var(--vac);margin-left:6px;">${J_MOON}</span>` : '';
    return `<div style="display:grid;grid-template-columns:minmax(0,1fr) 48px 48px 28px;align-items:center;gap:8px;padding:7px 2px;border-top:1px solid var(--line-solid);">
        <div style="min-width:0;"><div style="font-size:12px;color:var(--mut);margin-bottom:1px;">${si + 1} · ${day}${moon}${prI}</div><div style="font-size:15px;color:var(--txt);white-space:nowrap;">${times}${s.p3 ? '<span title="Была пауза 3 ч и больше" style="margin-left:6px;font-size:10px;font-weight:600;color:var(--mut);border:1px solid var(--bline);border-radius:5px;padding:0 4px;vertical-align:1px;">3ч</span>' : ''}</div></div>
        <span style="color:var(--acc);font-size:13px;font-weight:600;text-align:right;">${work}</span>
        <span style="color:var(--in);font-size:13px;font-weight:600;text-align:right;${restOn ? 'opacity:.55;' : ''}">${rest}</span>
        <button onclick="editShift(${wi},${si})" aria-label="Изменить" style="width:28px;height:28px;border-radius:8px;border:1px solid var(--bline);background:transparent;color:var(--mut);font-size:13px;">&#9998;</button>
    </div>`;
}
// плашка между неделями: недельный отдых (обычный ≥45 ч зелёный, сокращённый 24–45 ч оранжевый с хвостом) или «Дома» при съезде домой
let jDebtLog = [];
function jBetween(w, nxw, a, wi) {
    const b = parseDT(nxw.start); if (b === null || b <= a) return '';
    const H = 3600000, L = b - a, hm = ms => { const m = Math.round(ms / 60000); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
    let txt, col, bg, bd;
    if (!sameCadence(w, nxw)) { txt = 'Дома · ' + Math.max(1, Math.round(L / 86400000)) + ' дн.'; col = '#9fb4ff'; bg = 'rgba(122,162,255,.12)'; bd = 'rgba(122,162,255,.45)'; }
    else if (L >= 45 * H) {
        const pd = jDebtLog.filter(d => d.paid && d.paid.via === 'w' && d.paid.tr === wi), sum = pd.reduce((x, d) => x + d.amt, 0);
        txt = 'Отдых ' + hm(L) + ' <span style="font-weight:500;opacity:.85;">обычный' + (sum ? ' · с компенсацией ' + hm(sum) : '') + '</span>'; col = '#3fc9b0'; bg = 'rgba(63,201,176,.12)'; bd = 'rgba(63,201,176,.45)'; }
    else if (L >= 24 * H) {
        const dd = jDebtLog.find(d => d.tr === wi), dm2 = ms => jD(ms), now0 = nowW();
        let tail = '';
        if (dd) {
            if (dd.paid && dd.paid.via === 'h') tail = ' · <span style="color:#3fc9b0;">закрыт съездом домой</span>';
            else if (dd.paid) tail = ' · <span style="color:#3fc9b0;">✓ возвращено ' + dm2(dd.paid.at) + '</span>';
            else if (dd.dl < now0) tail = ' · <span style="color:#ff6b6b;">срок прошёл ' + dm2(dd.dl) + '</span>';
            else tail = ' · до ' + dm2(dd.dl);
        }
        txt = 'Отдых ' + hm(L) + ' <span style="font-weight:500;opacity:.85;">сокращённый −' + hm(45 * H - L) + tail + '</span>'; col = '#f5a524'; bg = 'rgba(245,165,36,.12)'; bd = 'rgba(245,165,36,.5)'; }
    else { txt = 'Пауза ' + hm(L); col = '#c9cfdf'; bg = 'rgba(201,207,223,.08)'; bd = 'rgba(201,207,223,.3)'; }
    return `<div style="margin:0 8px 0 34px;padding:3px 0 3px 10px;border-left:2px solid ${col};font-size:12px;font-weight:700;color:${col};">${txt}</div>`;
}
function renderJournal() {
    const weeks = userProfile.weeks;
    const box = document.getElementById('journalBody');
    if (!weeks.length) {
        box.innerHTML = '<div style="color:var(--mut);font-size:13px;padding:14px 4px;text-align:center;">Записей пока нет. Нажмите «Начало недели».</div>';
        return;
    }
    const ci = weeks.length - 1;
    jMoonSeen = false;
    jDebtLog = window.restDebtLog ? window.restDebtLog() : [];
    let h = '';
    const weekHtml = (wi, first) => {
        let h = '';
        const w = weeks[wi], isCur = wi === ci;
        // граница недель: конец прошлой = начало следующей; у последней — конец последней смены, если каденция закончилась
        const nxw = weeks[wi + 1];
        const lastEnd = weekLastClosedEnd(w);
        const endMs = (nxw || w.end || (isCur && weekClosedByCadence(w) === true)) ? (lastEnd !== null ? lastEnd : (nxw ? parseDT(nxw.start) : (w.end ? parseDT(w.end) : null))) : null;
        const dt = ms => `${JWD[new Date(ms).getDay()]} ${jD(ms)} <span style="font-weight:400;font-size:11px;color:var(--mut);">(${jT(ms)})</span>`;
        const sMs = parseDT(w.start);
        const headTxt = (sMs !== null ? dt(sMs) : '') + (endMs !== null ? ' → ' + dt(endMs) : ' →');
        let nn = 0; w.shifts.forEach(x => { if (jNight(parseDT(x.start), parseDT(x.end))) nn++; });
        if (nn) jMoonSeen = true;
        const np = w.shifts.filter(x => x.pr).length;
        const prBadge = np ? `<span style="color:${PR_COL};display:inline-flex;align-items:center;gap:2px;font-weight:600;">${np}×${J_PRINT}</span>` : '';
        const nightBadge = nn ? `<span style="color:var(--vac);display:inline-flex;align-items:center;gap:2px;font-weight:600;">${nn}×${J_MOON}</span>` : '';
        const open = jOpen[wi] === undefined ? isCur : !!jOpen[wi];
        const chev = open ? '&#9662;' : '&#9656;';
        h += `<div style="margin:4px 8px 0 18px;border:1px solid ${isCur ? 'var(--acc)' : 'var(--line-solid)'};border-radius:12px;overflow:hidden;${open ? '' : 'opacity:.85;'}">`;
        h += `<div onclick="jToggle(${wi})" style="display:flex;justify-content:space-between;align-items:center;padding:10px;background:#27325e;font-size:13px;color:${isCur ? 'var(--acc)' : '#cfd9ff'};">
            <span style="min-width:0;"><span style="font-weight:600;white-space:nowrap;display:block;">${headTxt}</span></span>
            <span style="display:flex;align-items:center;gap:8px;white-space:nowrap;color:var(--mut);font-size:12px;">${open ? '' : prBadge + nightBadge}${open ? `<button onclick="event.stopPropagation();editWeek(${wi})" aria-label="Изменить начало недели" style="width:28px;height:28px;border-radius:8px;border:1px solid var(--bline);background:transparent;color:var(--mut);font-size:13px;">&#9998;</button>` : ''}<span style="font-size:15px;color:${isCur ? 'var(--acc)' : 'var(--txt)'};">${chev}</span></span></div>`;
        if (open) {
            h += `<div style="padding:0 8px 6px;">`;
            h += `<div style="display:grid;grid-template-columns:minmax(0,1fr) 48px 48px 28px;gap:8px;align-items:center;padding:6px 2px 2px;font-size:10px;letter-spacing:.04em;text-transform:uppercase;"><span></span><span style="text-align:right;color:var(--acc);">смена</span><span style="text-align:right;color:var(--in);">отдых</span><span></span></div>`;
            // вахта по графику уже закончилась, а последняя смена не закрыта — напоминание
            if (isCur) { const lb = w.shifts[w.shifts.length - 1], br = weekBlock(w); if (lb && !lb.end && br && br.T > br.blk.e) h += `<div style="margin:6px 0 2px;padding:8px 10px;border:1px dashed var(--yellow);border-radius:10px;font-size:12px;color:var(--yellow);">Смена с ${noYearStr(lb.start)} не закрыта, а вахта по графику закончилась. Укажите конец смены (карандаш у смены).</div>`; }
            if (!w.shifts.length) h += '<div style="color:var(--mut);font-size:13px;padding:8px 4px;">Смен пока нет</div>';
            w.shifts.forEach((s, si) => { h += jShiftRow(wi, si, w, isCur); });
            h += '</div>';
        }
        h += '</div>';
        if (nxw && lastEnd !== null && sameCadence(w, nxw)) h += jBetween(w, nxw, lastEnd, wi);
        return h;
    };
    // группы по каденциям (вахтам)
    const groups = [];
    weeks.forEach((w, wi) => { if (!wi || !sameCadence(weeks[wi - 1], w)) groups.push([]); groups[groups.length - 1].push(wi); });
    const yNow = new Date(nowW()).getFullYear(), cntY = {};
    const dY = ms => jD(ms) + '.' + String(new Date(ms).getFullYear()).slice(2);
    groups.forEach((g, gi) => {
        const f = weeks[g[0]], l = weeks[g[g.length - 1]];
        const a = parseDT(f.start), y = a !== null ? new Date(a).getFullYear() : yNow;
        cntY[y] = (cntY[y] || 0) + 1;
        const isLast = gi === groups.length - 1;
        let e = weekLastClosedEnd(l); if (e === null && l.end) e = parseDT(l.end);
        const cross = a !== null && e !== null && new Date(e).getFullYear() !== y;
        const fy = (y !== yNow || cross);
        const ds = ms => fy ? dY(ms) : jD(ms);
        let nn = 0; g.forEach(i => weeks[i].shifts.forEach(x => { if (jNight(parseDT(x.start), parseDT(x.end))) nn++; }));
        if (nn) jMoonSeen = true;
        let npg = 0; g.forEach(i => weeks[i].shifts.forEach(x => { if (x.pr) npg++; }));
        const open = jGOpen[gi] === undefined ? isLast : !!jGOpen[gi];
        if (gi > 0) {
            const pe = weekLastClosedEnd(weeks[groups[gi - 1][groups[gi - 1].length - 1]]);
            const dd = (pe !== null && a !== null && a > pe) ? Math.max(1, Math.round((a - pe) / 86400000)) : null;
            h += `<div style="display:flex;align-items:center;gap:10px;margin:14px 0 10px;color:#9fb4ff;font-size:13px;font-weight:700;"><span style="flex:1;height:1px;background:rgba(122,162,255,.45);"></span><span>Дома${dd ? ' · ' + dd + ' дн.' : ''}</span><span style="flex:1;height:1px;background:rgba(122,162,255,.45);"></span></div>`;
        }
        const txt = 'Вахта ' + cntY[y] + ' · ' + (isLast && !l.end && weekClosedByCadence(l) !== true ? 'с ' + (a !== null ? ds(a) : '') + ' · идёт' : (a !== null ? ds(a) : '') + (e !== null ? ' – ' + ds(e) : ''));
        const prG = npg ? `<span style="color:${PR_COL};display:inline-flex;align-items:center;gap:2px;font-weight:600;font-size:12px;margin-right:8px;">${npg}×${J_PRINT}</span>` : '';
        const badge = prG + (nn ? `<span style="color:var(--vac);display:inline-flex;align-items:center;gap:2px;font-weight:600;font-size:12px;margin-right:8px;">${nn}×${J_MOON}</span>` : '');
        h += `<div style="border:1px solid var(--line-solid);border-radius:14px;padding-bottom:${open ? 8 : 0}px;background:var(--card);"><div onclick="gToggle(${gi})" style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:13px 13px 0 0;background:${isLast ? 'rgba(245,165,36,.14)' : 'rgba(201,207,223,.07)'};font-size:14px;font-weight:700;color:${isLast ? 'var(--acc)' : 'var(--txt)'};"><span>${txt}</span><span style="display:flex;align-items:center;">${badge}<span style="font-size:15px;">${open ? '&#9662;' : '&#9656;'}</span></span></div>`;
        if (open) g.forEach((i, k) => { h += weekHtml(i, k === 0); });
        h += '</div>';
    });
    if (jMoonSeen) h += `<div style="margin-top:12px;padding:0 4px;font-size:12px;color:var(--mut);"><span style="color:var(--vac);">${J_MOON}</span> — смена попала в ночной период (${jNightLabel()})</div>`;
    if (weeks.some(w => w.shifts.some(x => x.pr))) h += `<div style="margin-top:6px;padding:0 4px;font-size:12px;color:var(--mut);"><span style="color:${PR_COL};">${J_PRINT}</span> — была распечатка с тахографа</div>`;
    box.innerHTML = h;
    if (jOpen._scroll !== false) box.scrollTop = box.scrollHeight;
}
function gToggle(gi) { const n = userProfile.weeks.length; let cnt = 0; const gs = []; userProfile.weeks.forEach((w, i) => { if (!i || !sameCadence(userProfile.weeks[i - 1], w)) gs.push(0); }); const cur = jGOpen[gi] === undefined ? gi === gs.length - 1 : jGOpen[gi]; jGOpen[gi] = !cur; jOpen._scroll = false; const y = document.getElementById('journalBody').scrollTop; renderJournal(); document.getElementById('journalBody').scrollTop = y; }
function jToggle(wi) { const ci = userProfile.weeks.length - 1; const cur = jOpen[wi] === undefined ? wi === ci : jOpen[wi]; jOpen[wi] = !cur; jOpen._scroll = false; const y = document.getElementById('journalBody').scrollTop; renderJournal(); document.getElementById('journalBody').scrollTop = y; }

// --- правка времени: цифровая клавиатура ДДММЧЧММ, год берётся из записи ---
let tmState = null;
function dtDigits(ms) { const d = new Date(ms); return jPad(d.getDate()) + jPad(d.getMonth() + 1) + jPad(d.getHours()) + jPad(d.getMinutes()); }
function tmFmt(dg) {
    return dg.slice(0, 2) + (dg.length > 2 ? '.' + dg.slice(2, 4) : '') + (dg.length > 4 ? ' ' + dg.slice(4, 6) : '') + (dg.length > 6 ? ':' + dg.slice(6, 8) : '');
}
function tmParse(f) {
    if (f.digits.length === 0) return f.optional ? { ok: true, ms: null } : { ok: false, err: `Заполните: ${f.label}` };
    if (f.digits.length < 8) return { ok: false, err: `${f.label}: нужно 8 цифр (ДДММЧЧММ)` };
    const d = +f.digits.slice(0, 2), m = +f.digits.slice(2, 4), h = +f.digits.slice(4, 6), mi = +f.digits.slice(6, 8);
    if (m < 1 || m > 12) return { ok: false, err: `${f.label}: месяц 01–12` };
    const dim = new Date(f.year, m, 0).getDate();
    if (d < 1 || d > dim) return { ok: false, err: `${f.label}: в этом месяце нет такого дня` };
    if (h > 23 || mi > 59) return { ok: false, err: `${f.label}: время некорректно` };
    return { ok: true, ms: new Date(f.year, m - 1, d, h, mi).getTime() };
}
function openTimeEdit(title, fields, onSave, onDelete, extra) {
    tmState = {
        title, onSave, onDelete, extra, active: 0, msg: '',
        f: fields.map(x => ({
            label: x.label, optional: !!x.optional,
            digits: (x.ms !== null && x.ms !== undefined) ? dtDigits(x.ms) : '',
            year: (x.ms !== null && x.ms !== undefined) ? new Date(x.ms).getFullYear() : new Date(nowW()).getFullYear()
        }))
    };
    renderTimeEdit();
    document.getElementById('timeModal').style.display = 'flex';
}
function renderTimeEdit() {
    const t = tmState;
    let h = `<div style="font-size:17px;font-weight:600;margin-bottom:8px;">${t.title}</div>`;
    t.f.forEach((f, i) => {
        const on = i === t.active;
        h += `<div style="color:#a3acc2;font-size:11px;text-transform:uppercase;letter-spacing:.04em;margin:8px 0 4px;">${f.label}<span style="color:#7d86a0;"> · год ${f.year}${f.optional ? ' · можно пусто' : ''}</span></div>
            <div onclick="tmPick(${i})" style="background:#1c2030;border:1.5px solid ${on ? '#f5a524' : '#454d6b'};border-radius:10px;padding:9px;text-align:center;font-size:24px;font-weight:700;letter-spacing:.05em;min-height:50px;">${f.digits ? tmFmt(f.digits) : '<span style="color:#454d6b;">ДД.ММ ЧЧ:ММ</span>'}</div>`;
    });
    h += '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px;">';
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '&#9003;'].forEach(k => {
        h += `<button onclick="tmKey('${k}')" style="background:#2f3550;border:1px solid #454d6b;border-radius:10px;color:#e9ecf4;font-size:21px;font-weight:600;padding:10px 0;">${k}</button>`;
    });
    h += `</div><div style="min-height:30px;margin-top:8px;font-size:13px;text-align:center;color:#f0707a;">${t.msg}</div>
        <div style="display:flex;gap:8px;margin-top:6px;">
            <button onclick="tmSave()" style="flex:1;border-radius:12px;padding:12px 4px;font-size:14px;font-weight:600;background:#f5a524;border:1.5px solid #f5a524;color:#1f1300;">Сохранить</button>
            <button onclick="tmClose()" style="flex:1;border-radius:12px;padding:12px 4px;font-size:14px;font-weight:600;background:transparent;border:1.5px solid #454d6b;color:#e9ecf4;">Отмена</button>
        </div>`;
    if (t.p3 !== undefined) h += `<button onclick="tmP3()" style="width:100%;margin-top:8px;border-radius:12px;padding:10px;font-size:13px;font-weight:600;background:transparent;border:1px solid ${t.p3 ? '#7aa2ff' : '#454d6b'};color:${t.p3 ? '#7aa2ff' : '#e9ecf4'};">Пауза 3 ч внутри смены: ${t.p3 ? 'да' : 'нет'}</button>`;
    if (t.pr !== undefined) h += `<button onclick="tmPR()" style="width:100%;margin-top:8px;border-radius:12px;padding:10px;font-size:13px;font-weight:600;background:transparent;border:1px solid ${t.pr ? PR_COL : '#454d6b'};color:${t.pr ? PR_COL : '#e9ecf4'};">Распечатка: ${t.pr ? 'да' : 'нет'}</button>`;
    if (t.onDelete) h += `<button onclick="tmDelete()" style="width:100%;margin-top:8px;border-radius:12px;padding:10px;font-size:13px;font-weight:600;background:transparent;border:1px solid rgba(240,112,122,.5);color:#f0707a;">Удалить запись</button>`;
    if (t.extra) h += `<button onclick="tmExtra()" style="width:100%;margin-top:8px;border-radius:12px;padding:10px;font-size:13px;font-weight:600;background:transparent;border:1px solid #454d6b;color:#e9ecf4;">${t.extra.label}</button>`;
    document.getElementById('timeBody').innerHTML = h;
}
function tmPR() { tmState.pr = !tmState.pr; renderTimeEdit(); }
function tmP3() { tmState.p3 = !tmState.p3; renderTimeEdit(); }
function tmPick(i) { tmState.active = i; renderTimeEdit(); }
function tmKey(k) {
    const f = tmState.f[tmState.active];
    if (k === 'C') f.digits = '';
    else if (k === '&#9003;') f.digits = f.digits.slice(0, -1);
    else if (f.digits.length < 8) f.digits += k;
    tmState.msg = '';
    renderTimeEdit();
}
function tmClose() { document.getElementById('timeModal').style.display = 'none'; tmState = null; }
function tmSave() {
    const vals = [];
    for (const f of tmState.f) {
        const r = tmParse(f);
        if (!r.ok) { tmState.msg = r.err; renderTimeEdit(); return; }
        vals.push(r.ms);
    }
    const err = tmState.onSave(vals);
    if (err) { tmState.msg = err; renderTimeEdit(); return; }
    tmClose();
    renderJournal();
}
function tmExtra() { const x = tmState.extra; tmClose(); x.fn(); }
function tmDelete() {
    const del = tmState.onDelete, tx = tmState.delText || 'Это действие нельзя отменить.', twice = tmState.delTwice;
    const fin = () => { del(); tmClose(); renderJournal(); };
    flowConfirm('Удалить запись?', tx, 'Удалить', twice ? () => flowConfirm('Точно удалить?', twice, 'Да, удалить', fin) : fin);
}
function editShift(wi, si) {
    const w = userProfile.weeks[wi], s = w.shifts[si];
    const sa = parseDT(s.start), sb = parseDT(s.end);
    openTimeEdit('Смена ' + (si + 1), [
        { label: 'Начало', ms: parseDT(s.start) },
        { label: 'Конец', ms: parseDT(s.end), optional: true }
    ], vals => {
        if (vals[1] !== null && vals[1] < vals[0]) return 'Конец раньше начала';
        const nw = nowW();
        if (vals[0] > nw || (vals[1] !== null && vals[1] > nw)) return 'Время позже текущего';
        const hi = vals[1] !== null ? vals[1] : vals[0];
        for (let wj = 0; wj < userProfile.weeks.length; wj++) {
            const ww = userProfile.weeks[wj];
            for (let sj = 0; sj < ww.shifts.length; sj++) {
                if (ww.shifts[sj] === s) continue;
                const c = parseDT(ww.shifts[sj].start); if (c === null) continue;
                const dd = parseDT(ww.shifts[sj].end), d = dd !== null ? dd : nw;
                if (vals[0] < d && c < hi) return 'Пересекается со сменой ' + noYearStr(ww.shifts[sj].start) + (dd !== null ? ' → ' + jT(dd) : '');
            }
        }
        s.start = fmtDT(vals[0]); s.end = vals[1] === null ? null : fmtDT(vals[1]);
        if (tmState.p3) s.p3 = 1; else delete s.p3;
        if (tmState.pr) s.pr = 1; else delete s.pr;
        w.shifts.sort((a, b) => parseDT(a.start) - parseDT(b.start));
        persistJournal();
        return null;
    }, () => { w.shifts.splice(si, 1); persistJournal(); },
    si > 0 ? { label: 'Начать новую неделю с этой смены', fn: () => splitWeekAt(wi, si) } : null);
    tmState.p3 = !!s.p3; tmState.pr = !!s.pr;
    renderTimeEdit();
    tmState.delText = 'Смена ' + (sa !== null ? JWD[new Date(sa).getDay()] + ' ' + jD(sa) + ' ' + jT(sa) : '?') + ' → ' + (sb !== null ? jT(sb) : '—') + ' будет удалена. Это действие нельзя отменить.';
}
// Новая неделя задним числом: смена si и все после неё переходят в новую неделю, прошлая закрывается по концу своей последней смены
function splitWeekAt(wi, si) {
    const w = userProfile.weeks[wi], s = w.shifts[si];
    flowConfirm('Новая неделя с этой смены?', 'Смены с ' + noYearStr(s.start) + ' и позже перейдут в новую неделю.', 'Да', () => {
        const rest = w.shifts.splice(si);
        const nw = { start: rest[0].start, end: w.end || null, shifts: rest };
        w.end = fmtDT(weekLastClosedEnd(w));
        userProfile.weeks.splice(wi + 1, 0, nw);
        jOpen = {}; jGOpen = {};
        persistJournal();
        renderJournal();
    });
}
function editWeek(wi) {
    const w = userProfile.weeks[wi];
    openTimeEdit('Начало недели', [{ label: 'Начало', ms: parseDT(w.start) }], vals => {
        w.start = fmtDT(vals[0]);
        persistJournal();
        return null;
    }, () => {
        userProfile.weeks.splice(wi, 1);
        const last = userProfile.weeks[userProfile.weeks.length - 1];
        if (last) last.end = null;
        persistJournal();
    });
    const n = w.shifts.length;
    tmState.delText = 'Неделя с ' + noYearStr(w.start) + (n ? ' будет удалена вместе со сменами: ' + n + '.' : ' будет удалена (смен в ней нет).');
    if (n > 1) tmState.delTwice = 'Вместе с неделей пропадут все её смены (' + n + '). Вернуть их будет нельзя.';
}


// Шрифт блока «Неделя / Смены» подбирается по ширине: максимально крупный (до 16px), при котором самая длинная строка не вылезает
function fitShiftBlock() {
    const rows = ['displayWeekStart', 'displayShiftStart', 'displayShiftEnd'].map(i => document.getElementById(i)).filter(Boolean);
    if (!rows.length || !rows[0].clientWidth) return;
    let px = 16;
    const set = v => rows.forEach(r => { r.style.fontSize = v + 'px'; r.style.lineHeight = '1.95'; });
    set(px);
    while (px > 11 && rows.some(r => r.scrollWidth > r.clientWidth + 1)) { px -= 0.5; set(px); }
}
window.addEventListener('resize', () => { try { fitShiftBlock(); } catch (e) {} });
window.addEventListener('load', () => { try { fitShiftBlock(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitShiftBlock); } catch (e) {} });
// Отображение блока «Неделя / Смена началась / Смена закончена» на главной
// большие кнопки смены: идёт смена — горит «Конец», иначе «Начало»
function shiftBtnPaint() {
    const c = curWeek(), l = c && c.shifts[c.shifts.length - 1], open = !!(l && !l.end);
    const a = document.getElementById('btnShiftStart'), b = document.getElementById('btnShiftEnd');
    if (a) a.classList.toggle('dim', open);
    if (b) b.classList.toggle('dim', !open);
}
// дата серым, время голубым: одно правило для всех строк на главной
function dtc(str, tc) {
    const p = String(str).split(' ');
    const t = p.pop();
    return `<span style="color:#cfd4e6;">${p.join(' ')}</span> <span style="color:${tc || '#8ab4ff'};">${t}</span>`;
}
let cadNextStr = '';
function renderShiftInfo() {
    ensureWeeks(userProfile);
    syncLegacy(userProfile);
    shiftBtnPaint();
    const noYear = noYearStr;
    const noYearW = t => { const m = parseDT(t); return (m !== null ? JWD[new Date(m).getDay()] + ' ' : '') + noYearStr(t); };
    const weekInfo = document.getElementById('displayWeekStart');
    if (userProfile.weekStart) {
        const parts = userProfile.weekStart.split(' ');
        const dParts = parts[0].split('.');
        const tParts = parts[1].split(':');
        let endDate = new Date(dParts[2], dParts[1] - 1, dParts[0], tParts[0], tParts[1]);
        endDate.setTime(endDate.getTime() + (144 * 60 * 60 * 1000));
        const endStr = `${String(endDate.getDate()).padStart(2, '0')}.${String(endDate.getMonth() + 1).padStart(2, '0')}.${endDate.getFullYear()} ${String(endDate.getHours()).padStart(2, '0')}:${String(endDate.getMinutes()).padStart(2, '0')}`;
        const cw = curWeek();
        const closed = cadenceOver(cw) === true;
        cadNextStr = '';
        if (closed) {
            let cdEnd = '';
            try { const le2 = weekLastClosedEnd(cw); if (le2) cdEnd = ' · ' + noYear(fmtDT(le2)).split(' ')[0]; } catch (e) {}
            try {
                const tl = window.planTimeline(userProfile.schedule, userProfile.day || 'Суббота');
                const nb = tl && !tl.empty ? tl.where(tl, tl.T).next : null;
                if (nb) {
                    const dd = new Date(nb.s * 86400000);
                    cadNextStr = `Следующий заезд: <span style="color:#cfd4e6;">${JWD[dd.getUTCDay()]} ${jPad(dd.getUTCDate())}.${jPad(dd.getUTCMonth() + 1)}</span>`;
                }
            } catch (e) {}
            weekInfo.innerHTML = `<span style="color:var(--mut);">Каденция завершена${cdEnd}</span>`;
        } else if (weekPast144(cw, nowW())) {
            weekInfo.innerHTML = `Неделя: ${dtc(noYearW(userProfile.weekStart))} → ${dtc(noYearW(endStr), 'var(--yellow)')}<span style="display:block;font-size:12px;line-height:1.3;color:var(--yellow);padding-bottom:5px;">Прошло 144 ч с начала недели</span>`;
        } else {
            weekInfo.innerHTML = `Неделя: ${dtc(noYearW(userProfile.weekStart))} → ${dtc(noYearW(endStr), 'var(--yellow)')}`;
        }
    } else {
        weekInfo.innerText = "Неделя: не начата";
    }

    const shiftInfo = document.getElementById('displayShiftStart');
    const cadDone = !!userProfile.weekStart && cadenceOver(curWeek()) === true;
    shiftInfo.style.display = '';
    document.getElementById('displayShiftEnd').style.display = (cadDone && !cadNextStr) ? 'none' : '';
    const pauseOn = !!(userProfile.shiftEnd && userProfile.shiftStart && !cadDone);
    if (cadDone) {
        // каденция закончена: сколько длится отдых с конца последней смены
        let le = null; try { le = weekLastClosedEnd(curWeek()); } catch (e) {}
        const mins = le !== null && le !== undefined ? Math.max(0, Math.floor((nowW() - le) / 60000)) : 0, hh = Math.floor(mins / 60), mm = mins % 60;
        const dur = mins >= 2880 ? Math.floor(hh / 24) + ' дн ' + (hh % 24) + ' ч' : hh + ' ч ' + mm + ' мин';
        shiftInfo.innerHTML = `Отдых: <span style="color:#4ade80;font-weight:600;">${dur}</span>`;
    } else if (pauseOn) {
        // смена закрыта: показываем паузу — с какого времени и сколько идёт
        const pe = parseDT(userProfile.shiftEnd), mins = pe !== null ? Math.max(0, Math.floor((nowW() - pe) / 60000)) : 0;
        const hh = Math.floor(mins / 60), mm = mins % 60;
        const dur = hh + ' ч ' + mm + ' мин';
        shiftInfo.innerHTML = `Пауза: <span style="color:#4ade80;font-weight:600;">${dur}</span>`;
    } else if (userProfile.shiftStart) {
        shiftInfo.innerHTML = `${userProfile.shiftEnd ? 'Смена началась' : 'Смена открыта'}: ${dtc(noYear(userProfile.shiftStart))}`;
    } else {
        shiftInfo.innerText = "Смена открыта: —";
    }

    const shiftEndInfo = document.getElementById('displayShiftEnd');
    if (cadDone) {
        shiftEndInfo.innerHTML = cadNextStr;
    } else if (pauseOn) {
        const same = userProfile.shiftStart.split(' ')[0] === userProfile.shiftEnd.split(' ')[0];
        shiftEndInfo.innerHTML = `Последняя смена: ${dtc(noYear(userProfile.shiftStart))} → ${same ? '<span style="color:#8ab4ff;">' + userProfile.shiftEnd.split(' ')[1] + '</span>' : dtc(noYear(userProfile.shiftEnd))}`;
    } else if (userProfile.shiftEnd) {
        shiftEndInfo.innerHTML = `Смена закончена: ${dtc(noYear(userProfile.shiftEnd))}`;
    } else {
        let lim = '';
        try {
            const d = (typeof restDaily === 'function') ? restDaily() : null;
            if (d && d.open) {
                const col = d.lvl === 'rd' ? '#f87171' : d.lvl === 'am' ? '#f5a524' : '#8ab4ff';
                lim = `Закрыть не позднее: <span style="color:#cfd4e6;">${jD(d.eff)}</span> <span style="color:${col};">${jT(d.eff)}</span>`;
            }
        } catch (e) {}
        shiftEndInfo.innerHTML = lim || 'Смена закончена: —';
    }
    if (typeof restPaint === 'function') restPaint();
    fitShiftBlock();

}

// Окна журнала (подтверждение, журнал, правка времени) вставляются в страницу отсюда
(function () {
    const html = `    <!-- Универсальное подтверждение (недели и смены) -->
    <div id="flowModal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.7);align-items:center;justify-content:center;padding:16px;z-index:80;">
        <div style="background:#262b3d;border:1px solid #454d6b;border-radius:16px;padding:16px;max-width:320px;width:100%;text-align:center;">
            <div id="flowTitle" style="font-size:16px;font-weight:700;color:#facc15;"></div>
            <p id="flowText" style="font-size:12px;color:#c9cfdf;margin:10px 0 14px;line-height:1.45;white-space:pre-line;"></p>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <button id="flowNo" onclick="flowClose(false)" style="background:#2f3550;color:#c9cfdf;border-radius:12px;padding:10px;font-size:12px;font-weight:600;">Отмена</button>
                <button id="flowYes" onclick="flowClose(true)" style="background:#f5a524;color:#1f1300;border-radius:12px;padding:10px;font-size:12px;font-weight:700;">Да</button>
            </div>
        </div>
    </div>
    <!-- Закрытие смены: галочки -->
    <div id="endModal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.7);align-items:center;justify-content:center;padding:16px;z-index:81;">
        <div style="background:#262b3d;border:1px solid #454d6b;border-radius:16px;padding:16px;max-width:320px;width:100%;">
            <div style="font-size:20px;font-weight:700;color:#facc15;text-align:center;">Смена закрыта</div>
            <div id="endTime" style="font-size:16px;color:#c9cfdf;text-align:center;margin:8px 0 14px;"></div>
            <div id="endP3Row" style="margin-top:4px;"><div id="endP3" onclick="endTog('endP3')" data-c="#7aa2ff" style="display:flex;align-items:center;gap:10px;height:46px;padding:0 12px;border:1px solid #343a52;border-radius:10px;background:#1f2333;font-size:14px;color:#e9ecf4;cursor:pointer;"><span class="endbx" style="width:18px;height:18px;border-radius:5px;border:1.5px solid #6a7396;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;"></span><span>Пауза 3 часа и больше внутри смены</span></div></div>
            <div style="margin-top:8px;"><div id="endPR" onclick="endTog('endPR')" data-c="#4fd1e6" style="display:flex;align-items:center;gap:10px;height:46px;padding:0 12px;border:1px solid #343a52;border-radius:10px;background:#1f2333;font-size:14px;color:#e9ecf4;cursor:pointer;"><span class="endbx" style="width:18px;height:18px;border-radius:5px;border:1.5px solid #6a7396;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;"></span><span>Распечатка</span></div></div>
            <button onclick="endDone()" style="width:100%;margin-top:14px;border-radius:12px;padding:11px;font-size:14px;font-weight:700;background:#f5a524;color:#1f1300;">Готово</button>
        </div>
    </div>
    <!-- Журнал недель и смен -->
    <div id="journalModal" onclick="if(event.target===this)closeJournal()" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.65);align-items:flex-end;justify-content:center;padding:12px;z-index:60;">
        <div style="background:#262b3d;border:1px solid #343a52;border-radius:16px;padding:14px;width:100%;max-width:420px;max-height:88vh;display:flex;flex-direction:column;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;"><span style="font-size:17px;font-weight:600;">Журнал</span></div>
            <div id="journalBody" style="overflow-y:auto;"></div>
            <button onclick="closeJournal()" style="margin-top:12px;border:1.5px solid #454d6b;background:transparent;color:#e9ecf4;border-radius:12px;padding:12px;font-size:14px;font-weight:600;">Закрыть</button>
        </div>
    </div>
    <!-- Правка времени -->
    <div id="timeModal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.7);align-items:flex-end;justify-content:center;padding:12px;z-index:70;">
        <div id="timeBody" style="background:#262b3d;border:1px solid #343a52;border-radius:16px;padding:14px;width:100%;max-width:420px;max-height:94vh;overflow-y:auto;"></div>
    </div>

`;
    document.body.insertAdjacentHTML('beforeend', html);
})();
