/* rest.js — недельный отдых и компенсация (регламент ЕС 561/2006). Только справка: ничего не блокирует.
   Недельный отдых = пауза между концом одной недели журнала и началом следующей (в пределах одной каденции).
   ≥45 ч — обычный, 24–45 ч — сокращённый; недостача до 45 ч = долг. Долг возвращается одним куском, присоединённым к отдыху ≥9 ч,
   до конца воскресенья третьей недели после той (календарной, пн–вс), где была сокращённая пауза.
   Пауза ≥45 ч + долг закрывает долг целиком. Пауза дома (между каденциями) закрывает все долги.
   Использует из shifts.js: userProfile, ensureWeeks, parseDT, weekLastClosedEnd, sameCadence, nowW, JWD. */
(function () {
    var H = 3600000, MIN = 60000, DAY = 24 * H;
    var REF = new Date(2024, 0, 1).getTime();   // понедельник
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    function dm(ms) { var d = new Date(ms); return p2(d.getDate()) + '.' + p2(d.getMonth() + 1); }
    function hh(ms) { var d = new Date(ms); return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
    function wd(ms) { return JWD[new Date(ms).getDay()] + ' ' + dm(ms); }
    function wdt(ms) { return wd(ms) + ' ' + hh(ms); }
    function durT(ms) { var m = Math.max(0, Math.round(ms / MIN)), h = Math.floor(m / 60); return h ? h + ' ч ' + (m % 60) + ' мин' : (m % 60) + ' мин'; }
    function dur(ms) { var m = Math.max(0, Math.round(ms / MIN)); return Math.floor(m / 60) + ':' + p2(m % 60); }
    function monday(ms) { var d = new Date(ms), w = (d.getDay() + 6) % 7; return new Date(d.getFullYear(), d.getMonth(), d.getDate() - w).getTime(); }
    function wkIdx(ms) { return Math.floor((monday(ms) - REF) / (7 * DAY) + 0.5); }
    // конец воскресенья третьей недели после недели, в которой началась сокращённая пауза
    function deadlineOf(restStart) { var m = new Date(monday(restStart)); return new Date(m.getFullYear(), m.getMonth(), m.getDate() + 27, 23, 59, 59).getTime(); }
    function span(ms) {
        var m = Math.max(0, Math.floor(ms / MIN)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
        return d ? d + ' д ' + h + ' ч' : (h ? h + ' ч ' + mi + ' мин' : mi + ' мин');
    }

    // Паузы внутри недели (между сменами), которые можно засчитать как возврат компенсации: «9 часов + хвост».
    // Решение хранится в профиле (restPaid: [{k: время конца смены, d: 1|0}]).
    function decisionOf(k) { var a = (userProfile && userProfile.restPaid) || []; for (var i = 0; i < a.length; i++) if (a[i].k === k) return a[i].d; return undefined; }
    function innerPauses(w, debts, cands, closed) {
        var sh = w.shifts || [];
        for (var j = 0; j < sh.length - 1; j++) {
            var a = parseDT(sh[j].end), b = parseDT(sh[j + 1].start);
            if (a === null || b === null || b <= a) continue;
            var L = b - a, pay = L - 9 * H;
            if (pay <= 0 || !debts.length) continue;
            var dec = decisionOf(sh[j].end);
            if (dec === 0) continue;
            var elig = debts.filter(function (d) { return d.from < a && a <= d.dl; }).sort(function (x, y) { return x.dl - y.dl; });
            var chosen = [], tot = 0;
            elig.forEach(function (d) { if (d.amt <= pay - tot) { tot += d.amt; chosen.push(d); } });
            if (!chosen.length) continue;
            if (dec === 1) { chosen.forEach(function (d) { d.paid = { at: b, via: 'p', tr: -1 }; debts.splice(debts.indexOf(d), 1); }); }
            else if (closed) cands.push({ key: sh[j].end, start: a, end: b, L: L, amt: tot });
        }
    }

    // Долги и последний недельный отдых по журналу
    function scan(W) {
        var debts = [], prev = null, cands = [], log = [];
        for (var i = 0; i < W.length; i++) {
            innerPauses(W[i], debts, cands, i < W.length - 1);
            if (i === W.length - 1) break;
            var a = W[i], b = W[i + 1];
            var e = parseDT(a.end); if (e === null) e = weekLastClosedEnd(a);
            var s = parseDT(b.start);
            if (e === null || s === null || s <= e) continue;
            if (!sameCadence(a, b)) { debts.forEach(function (d) { d.paid = { at: s, via: 'h', tr: i }; }); debts = []; prev = null; continue; }   // дом: все долги закрыты
            var L = s - e;
            if (L < 24 * H) continue;                                         // не недельный отдых
            var kind = L >= 45 * H ? 'reg' : 'red';
            if (kind === 'reg') {
                var pay = L - 45 * H;
                debts.sort(function (x, y) { return x.dl - y.dl; });
                debts = debts.filter(function (d) { if (d.amt <= pay) { pay -= d.amt; d.paid = { at: s, via: 'w', tr: i }; return false; } return true; });
            } else {
                var nd = { amt: 45 * H - L, dl: deadlineOf(e), from: e, L: L, tr: i }; debts.push(nd); log.push(nd);
            }
            prev = { kind: kind, start: e, end: s, L: L };
        }
        return { debts: debts, prev: prev, cands: cands, log: log };
    }

    // Что нужно от следующего недельного отдыха, если его надо начать не позже limit
    function plan(debts, prev, limit) {
        var needReg = !!(prev && prev.kind === 'red' && wkIdx(limit) - wkIdx(prev.start) <= 1);
        var urgent = 0, all = 0;
        debts.forEach(function (d) {
            if (d.home) return;                  // закроется съездом домой — возвращать не нужно
            all += d.amt;
            // даже если следующий отдых взять в последний момент и он будет 45 ч, следующий за ним не успеет вернуть долг к сроку
            if (limit + 45 * H + 144 * H + 45 * H + d.amt > d.dl) urgent += d.amt;
        });
        return { needReg: needReg, urgent: urgent, all: all, rec: 45 * H + urgent, full: 45 * H + all };
    }

    // Планируемый съезд домой (конец рабочего блока графика, в котором идёт неделя): долги со сроком позже этого дня закроются паузой дома
    function homeInfo(cur) {
        try {
            var r = (typeof weekBlock === 'function') ? weekBlock(cur) : null;
            if (!r || !r.blk || r.blk.o) return null;      // свободный график: вахта без даты съезда — дома пока никто не собирается
            var u = new Date(r.blk.e * 86400000);
            return { day: r.blk.e, ms: new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()).getTime() };
        } catch (e) { return null; }
    }
    function markHome(list, home) {
        list.forEach(function (d) {
            var q = new Date(d.dl), dd = Math.round(Date.UTC(q.getFullYear(), q.getMonth(), q.getDate()) / 86400000);
            d.home = !!(home && home.day < dd);
        });
    }
    function model() {
        var P = (typeof userProfile !== 'undefined') ? userProfile : null;
        if (!P) return { st: 'none' };
        ensureWeeks(P);
        var W = P.weeks || [], n = W.length;
        if (!n) return { st: 'none' };
        var now = nowW(), sc = scan(W), cur = W[n - 1];
        var ws = parseDT(cur.start);
        if (ws === null) return { st: 'none' };
        var home = homeInfo(cur);
        markHome(sc.debts, home);
        var last = cur.shifts[cur.shifts.length - 1];
        var out = { now: now, debts: sc.debts, cands: sc.cands };
        if (last && !last.end) {                       // неделя идёт: следующий отдых надо начать не позже 144 ч от начала недели
            out.st = 'work';
            out.limit = ws + 144 * H;
            out.plan = plan(sc.debts, sc.prev, out.limit);
        } else {                                       // идёт недельный отдых: смотрим, какой он должен быть
            var e = last ? parseDT(last.end) : ws;
            if (e === null) e = ws;
            out.st = 'pause';
            out.limit = ws + 144 * H;
            out.restStart = e;
            out.plan = plan(sc.debts, sc.prev, e);
        }
        return out;
    }


    // ---------- суточный отдых: «девятки» ----------
    // Отдых после смены учитывается в окне 24 ч от начала этой смены: в окно попало ≥11 ч — обычный; 9–11 ч — сокращённый («девятка»);
    // если в смене была непрерывная пауза ≥3 ч (shift.p3) и в окно попало ≥9 ч — разделённый 3+9, считается обычным. Меньше 9 ч — нарушение.
    // Паузы между неделями (недельный отдых) сюда не входят. Девяток за неделю — 3, с новой неделей счётчик сбрасывается.
    function dayKind(sh, j) {
        var a = parseDT(sh[j].start), b = parseDT(sh[j].end), n = parseDT(sh[j + 1].start);
        if (a === null || b === null || n === null || n <= b) return null;
        var L = n - b, portion = Math.min(L, DAY - (b - a));
        var kind = portion >= 11 * H ? 'reg' : portion >= 9 * H ? (sh[j].p3 ? 'reg' : 'red') : 'bad';
        return { kind: kind, L: L, portion: portion };
    }
    function daily() {
        var P = (typeof userProfile !== 'undefined') ? userProfile : null;
        if (!P) return null;
        ensureWeeks(P);
        var W = P.weeks || [], cur = W[W.length - 1];
        if (!cur) return null;
        var ws = parseDT(cur.start); if (ws === null) return null;
        var sh = cur.shifts || [], red = 0, bad = 0, now = nowW();
        for (var j = 0; j < sh.length - 1; j++) { var r = dayKind(sh, j); if (!r) continue; if (r.kind === 'red') red++; else if (r.kind === 'bad') bad++; }
        // последняя смена закрыта, следующей ещё нет: если смена длиннее 13 ч, отдых после неё в окне 24 ч уже не дотянет до 11 ч — девятка тратится сразу
        var lst = sh[sh.length - 1], pend = false;
        if (lst && lst.end && !(typeof weekClosedByCadence === 'function' && weekClosedByCadence(cur) === true)) {
            var la = parseDT(lst.start), lb = parseDT(lst.end);
            if (la !== null && lb !== null && lb > la && (DAY - (lb - la)) < 11 * H && !lst.p3) { if (DAY - (lb - la) >= 9 * H) red++; else bad++; pend = true; }
        }
        var left = Math.max(0, 3 - red), last = sh[sh.length - 1], S = (last && !last.end) ? parseDT(last.start) : null;
        var wk = ws + 144 * H, out = { pend: pend, red: red, bad: bad, left: left, now: now, weekly: wk, open: S !== null, lvl: 'ok' };
        function lv(t) { return t <= H ? 'rd' : t <= 3 * H ? 'am' : 'ok'; }
        if (S !== null) {
            out.S = S; out.daily = S + (left > 0 ? 15 : 13) * H;
            out.alt = left === 0 ? S + 15 * H : null;
            out.eff = Math.min(out.daily, wk); out.byWeek = wk < out.daily;
            out.t = out.eff - now; out.lvl = lv(out.t);
        } else if (wk > now && last && last.end && !(typeof weekClosedByCadence === 'function' && weekClosedByCadence(cur) === true)) {
            out.lvl = (wk - now) <= 3 * H ? lv(wk - now) : 'ok';      // между сменами: подсвечиваем только близкий срок недельного отдыха
        }
        return out;
    }
    var LVL = { ok: { c: '#e9ecf4' }, am: { c: '#f5a524' }, rd: { c: '#f87171' } };
    function ninesHtml(left) {
        var h = '<span style="display:inline-flex;gap:7px;">';
        for (var i = 0; i < 3; i++) {
            var used = i >= left, c = used ? '#4a5070' : '#7aa2ff';
            h += '<span style="position:relative;width:28px;height:28px;border-radius:50%;border:2px solid ' + c + ';color:' + c + ';font-weight:800;font-size:14px;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;">9'
                + (used ? '<span style="position:absolute;left:-3px;right:-3px;top:50%;height:2px;background:#e05a6a;transform:rotate(-35deg);border-radius:1px;"></span>' : '') + '</span>';
        }
        return h + '</span>';
    }
    function limText(ms, now) { return dayDiff(now, ms) === 0 ? hh(ms) : wd(ms).slice(0, 2) + ' ' + hh(ms); }
    function dayCard(d) {
        if (!d) return '';
        var h = '<div style="' + CARD + '"><div style="' + CAP + '">Сегодня</div>';
        h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">'
            + '<span style="font-size:13px;color:var(--mut);">' + (d.open ? 'Смена с <b style="font-size:16px;color:var(--txt);">' + hh(d.S) + '</b>' : 'Смена не открыта') + '</span>' + ninesHtml(d.left) + '</div>';
        if (d.open) {
            var late = d.t <= 0, k = LVL[d.lvl].c;
            h += '<div style="height:1px;background:#343a52;margin:12px 0;"></div>'
                + '<div style="display:flex;justify-content:space-between;align-items:flex-end;gap:10px;">'
                + '<div style="font-size:13px;color:var(--mut);">Не позднее<b style="display:block;font-size:22px;color:var(--txt);margin-top:2px;">' + limText(d.eff, d.now) + '</b></div>'
                + '<div style="text-align:right;"><div style="font-size:11px;color:var(--mut);">' + (late ? '' : 'осталось') + '</div><b style="font-size:' + (late ? 18 : 24) + 'px;color:' + k + ';font-variant-numeric:tabular-nums;">' + (late ? 'срок прошёл' : durT(d.t)) + '</b></div></div>';
            if (d.byWeek) h += sub('Ограничивает недельный отдых (144 ч)');
            else if (d.alt && d.alt <= d.weekly) h += sub('С паузой 3 ч внутри смены — до <b style="color:var(--txt);">' + limText(d.alt, d.now) + '</b>');
        }
        return h + '</div>';
    }
    // цвет кнопки-кроватки на главной
    function paint() {
        var b = document.getElementById('restBtn'); if (!b) return;
        var d = null; try { d = daily(); } catch (e) {}
        var lv = d ? d.lvl : 'ok';
        var P = lv === 'rd' ? ['rgba(248,113,113,.8)', 'rgba(248,113,113,.2)', '#f87171'] : lv === 'am' ? ['rgba(245,165,36,.75)', 'rgba(245,165,36,.18)', '#f5a524'] : null;
        if (!P) { b.style.removeProperty('border-color'); b.style.removeProperty('background'); b.style.removeProperty('color'); return; }
        b.style.setProperty('border-color', P[0], 'important'); b.style.setProperty('background', P[1], 'important'); b.style.setProperty('color', P[2], 'important');
    }
    window.restDaily = function () { try { return daily(); } catch (e) { return null; } };
    window.restPaint = paint;
    function tick() {
        try {
            paint();
            if (typeof renderShiftInfo === 'function' && typeof userProfile !== 'undefined' && userProfile && userProfile.shiftEnd) renderShiftInfo();
            var m = document.getElementById('restModal'); if (m && m.style.display === 'flex') render();
            if (typeof renderShiftInfo === 'function' && typeof userProfile !== 'undefined' && userProfile) renderShiftInfo();
        } catch (e) {}
    }
    setInterval(tick, 30000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
    setTimeout(paint, 500);

    // ---------- оформление ----------
    var GREEN = { c: '#4ade80', b: 'rgba(74,222,128,.15)' }, AMB = { c: '#f5a524', b: 'rgba(245,165,36,.16)' },
        RED = { c: '#f87171', b: 'rgba(248,113,113,.16)' }, BLUE = { c: '#7aa2ff', b: 'rgba(122,162,255,.16)' };
    var CARD = 'background:#1c2030;border:1px solid #343a52;border-radius:12px;padding:12px 14px;margin-bottom:10px;';
    var CAP = 'font-size:12px;color:var(--mut);margin-bottom:6px;';
    function chip(t, k) { return '<span style="display:inline-block;font-size:15px;font-weight:600;padding:4px 12px;border-radius:8px;background:' + k.b + ';color:' + k.c + ';white-space:nowrap;">' + t + '</span>'; }
    function row(a, b, first) {
        return '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;' + (first ? '' : 'border-top:1px solid #343a52;') + '">'
            + '<span style="font-size:14px;color:var(--txt);">' + a + '</span><span style="text-align:right;">' + b + '</span></div>';
    }
    function sub(t) { return '<div style="font-size:12px;color:var(--mut);margin-top:3px;">' + t + '</div>'; }
    function subS(t) { return '<div style="font-size:11px;color:var(--mut);margin-top:2px;line-height:1.25;">' + t + '</div>'; }
    function dayDiff(a, b) { var x = new Date(a), y = new Date(b); return Math.round((new Date(y.getFullYear(), y.getMonth(), y.getDate()).getTime() - new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()) / DAY); }
    function restCard(m) {
        var pl = m.plan, h = '<div style="' + CARD + '"><div style="' + CAP + '">Недельный отдых</div>', first = true;
        var left = m.limit - m.now, hint;
        if (m.st === 'work') hint = left > 0 ? 'через ' + span(left) : '<span style="color:' + RED.c + ';">срок прошёл</span>';
        else hint = '';
        h += row('Начать не позже', '<b style="font-size:16px;color:var(--txt);">' + wdt(m.limit) + '</b>' + (hint ? sub(hint) : ''), true);
        first = false;
h += row('Минимум', chip(pl.needReg ? '45 ч' : '24 ч', pl.needReg ? GREEN : AMB), first);
        return h + '</div>';
    }
    function debtCard(debts, now) {
        if (!debts.length) return '';
        var sorted = debts.slice().sort(function (x, y) { return x.dl - y.dl; });
        var h = '<div style="' + CARD + '"><div style="' + CAP + '">Компенсация</div>';
        sorted.forEach(function (d, i) {
            var k, tail, n = dayDiff(now, d.dl);
            if (d.home) { k = GREEN; tail = '<span style="font-size:12.5px;font-weight:600;line-height:1.25;color:' + k.c + ';">закрывается съездом домой</span>' + subS('срок ' + wd(d.dl)); }
            else if (d.dl < now) { k = RED; tail = '<span style="font-size:12.5px;font-weight:600;line-height:1.25;color:' + k.c + ';">срок прошёл</span>' + subS('была до ' + wd(d.dl)); }
            else { k = n <= 3 ? RED : n <= 7 ? AMB : BLUE; tail = '<span style="font-size:12.5px;font-weight:600;line-height:1.25;color:' + k.c + ';">до ' + wd(d.dl) + '</span>' + subS('ещё ' + n + ' дн.'); }
            h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;' + (i ? 'border-top:1px solid #343a52;' : '') + '">'
                + '<span style="font-size:16px;font-weight:600;color:var(--txt);white-space:nowrap;flex-shrink:0;"><span style="color:' + k.c + ';font-size:14px;">●</span> ' + durT(d.amt) + '</span>'
                + '<span style="text-align:right;">' + tail + '</span></div>';
        });
        return h + '</div>';
    }
    function candCard(m) {
        if (!m.cands || !m.cands.length) return '';
        var h = '<div style="' + CARD + '"><div style="' + CAP + '">Возврат компенсации?</div>';
        m.cands.forEach(function (c, i) {
            h += '<div style="' + (i ? 'border-top:1px solid #343a52;padding-top:10px;margin-top:10px;' : '') + '">'
                + '<div style="font-size:14px;color:var(--txt);">Пауза <b>' + dur(c.L) + '</b></div>'
                + sub(wdt(c.start) + ' → ' + wdt(c.end))
                + '<div style="font-size:14px;color:var(--txt);margin:6px 0 8px;">Засчитать как возврат ' + dur(c.amt) + '?</div>'
                + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">'
                + '<button data-k="' + c.key + '" data-d="1" style="border:1.5px solid ' + BLUE.c + ';background:' + BLUE.b + ';color:' + BLUE.c + ';border-radius:10px;padding:10px;font-size:14px;font-weight:600;">Засчитать</button>'
                + '<button data-k="' + c.key + '" data-d="0" style="border:1.5px solid #454d6b;background:transparent;color:var(--mut);border-radius:10px;padding:10px;font-size:14px;font-weight:600;">Не засчитывать</button></div></div>';
        });
        return h + '</div>';
    }
    function setDecision(key, d) {
        var a = userProfile.restPaid = (userProfile.restPaid || []).filter(function (x) { return x.k !== key; });
        a.push({ k: key, d: d });
        persistJournal();
    }
    function render() {
        var m = model(), el = document.getElementById('restBody');
        el.innerHTML = m.st === 'none'
            ? '<div style="font-size:13px;color:var(--mut);padding:4px 2px;">В журнале пока нет недели.</div>'
            : dayCard(daily()) + candCard(m) + restCard(m) + debtCard(m.debts, m.now);
        [].forEach.call(el.querySelectorAll('button[data-k]'), function (b) {
            b.onclick = function () { try { setDecision(b.getAttribute('data-k'), +b.getAttribute('data-d')); } catch (e) {} render(); };
        });
    }

    // Вопрос при открытии новой недели: не была ли в прошлой неделе пауза, которую можно засчитать как возврат компенсации
    window.restAsk = function () {
        try {
            var m = model(), c = m.cands && m.cands[0];
            if (!c || typeof flowConfirm !== 'function') return;
            flowConfirm('Возврат компенсации?', 'В прошлой неделе была пауза ' + dur(c.L) + '\n(' + wdt(c.start) + ' → ' + wdt(c.end) + ').\nЗасчитать её как возврат ' + dur(c.amt) + '?\n\nОтмена — решить позже в окне «Отдых».', 'Засчитать', function () {
                setDecision(c.key, 1);
                setTimeout(window.restAsk, 400);
            });
        } catch (e) {}
    };
    window.restModel = model;
    window.restDebtLog = function () { try { ensureWeeks(userProfile); return scan(userProfile.weeks || []).log; } catch (e) { return []; } };
    window.openRest = function () { render(); document.getElementById('restModal').style.display = 'flex'; };
    window.closeRest = function () { document.getElementById('restModal').style.display = 'none'; };

    var html = '<div id="restModal" onclick="if(event.target===this)closeRest()" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.65);align-items:flex-end;justify-content:center;padding:12px;z-index:65;">'
        + '<div style="background:#262b3d;border:1px solid #343a52;border-radius:16px;padding:14px;width:100%;max-width:420px;max-height:88vh;display:flex;flex-direction:column;">'
        + '<div style="font-size:17px;font-weight:600;margin-bottom:10px;">Смена и отдых</div>'
        + '<div id="restBody" style="overflow-y:auto;"></div>'
        + '<button onclick="closeRest()" style="margin-top:2px;border:1.5px solid #454d6b;background:transparent;color:#e9ecf4;border-radius:12px;padding:12px;font-size:14px;font-weight:600;">Закрыть</button>'
        + '</div></div>';
    document.body.insertAdjacentHTML('beforeend', html);
})();
