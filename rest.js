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
    function dur(ms) { var m = Math.max(0, Math.round(ms / MIN)); return Math.floor(m / 60) + ':' + p2(m % 60); }
    function monday(ms) { var d = new Date(ms), w = (d.getDay() + 6) % 7; return new Date(d.getFullYear(), d.getMonth(), d.getDate() - w).getTime(); }
    function wkIdx(ms) { return Math.floor((monday(ms) - REF) / (7 * DAY) + 0.5); }
    // конец воскресенья третьей недели после недели, в которой началась сокращённая пауза
    function deadlineOf(restStart) { var m = new Date(monday(restStart)); return new Date(m.getFullYear(), m.getMonth(), m.getDate() + 27, 23, 59, 59).getTime(); }
    function span(ms) {
        var m = Math.max(0, Math.floor(ms / MIN)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
        return d ? d + ' д ' + h + ' ч' : (h ? h + ' ч ' + mi + ' мин' : mi + ' мин');
    }

    // Долги и последний недельный отдых по журналу
    function scan(W) {
        var debts = [], prev = null;
        for (var i = 0; i < W.length - 1; i++) {
            var a = W[i], b = W[i + 1];
            var e = parseDT(a.end); if (e === null) e = weekLastClosedEnd(a);
            var s = parseDT(b.start);
            if (e === null || s === null || s <= e) continue;
            if (!sameCadence(a, b)) { debts = []; prev = null; continue; }   // дом: все долги закрыты
            var L = s - e;
            if (L < 24 * H) continue;                                         // не недельный отдых
            var kind = L >= 45 * H ? 'reg' : 'red';
            if (kind === 'reg') {
                var pay = L - 45 * H;
                debts.sort(function (x, y) { return x.dl - y.dl; });
                debts = debts.filter(function (d) { if (d.amt <= pay) { pay -= d.amt; return false; } return true; });
            } else {
                debts.push({ amt: 45 * H - L, dl: deadlineOf(e), from: e, L: L });
            }
            prev = { kind: kind, start: e, end: s, L: L };
        }
        return { debts: debts, prev: prev };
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
            if (!r || !r.blk) return null;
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
        var last = cur.shifts[cur.shifts.length - 1];
        var home = homeInfo(cur);
        markHome(sc.debts, home);
        var out = { now: now, debts: sc.debts, prev: sc.prev, home: home };
        if (last && !last.end) {
            out.st = 'work';
            out.limit = ws + 144 * H;
            out.plan = plan(sc.debts, sc.prev, out.limit);
            return out;
        }
        var e = last ? parseDT(last.end) : ws;
        if (e === null) e = ws;
        out.st = 'pause';
        out.restStart = e;
        out.L = Math.max(0, now - e);
        if (out.L >= 24 * H) {
            var kind = out.L >= 45 * H ? 'reg' : 'red';
            var list = sc.debts.slice();
            if (kind === 'red') list.push({ amt: 45 * H - out.L, dl: deadlineOf(e), from: e });
            else {
                var pay = out.L - 45 * H;
                list.sort(function (x, y) { return x.dl - y.dl; });
                list = list.filter(function (d) { if (d.amt <= pay) { pay -= d.amt; return false; } return true; });
            }
            markHome(list, home);
            out.kind = kind;
            out.newDebt = kind === 'red' ? 45 * H - out.L : 0;
            out.after = list;
            out.plan = plan(list, { kind: kind, start: e }, now + 144 * H);
        }
        return out;
    }

    // ---------- оформление ----------
    var CARD = 'background:#1c2030;border:1px solid #343a52;border-radius:12px;padding:12px 14px;margin-bottom:10px;';
    var CAP = 'font-size:12px;color:var(--mut);margin-bottom:4px;';
    var BIG = 'font-size:22px;font-weight:600;color:var(--txt);line-height:1.2;';
    var SML = 'font-size:12px;color:var(--mut);margin-top:3px;';
    function row(a, b, first) {
        return '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:7px 0;' + (first ? '' : 'border-top:1px solid #343a52;') + '">'
            + '<span style="font-size:14px;color:var(--txt);">' + a + '</span><span style="font-size:13px;color:var(--mut);text-align:right;">' + b + '</span></div>';
    }
    function typeLine(pl) { return pl.needReg ? 'обычный, от 45:00' : 'можно сокращённый, от 24:00'; }
    function nextCard(pl, hasDebts) {   // hasDebts — есть долги, которые надо возвращать в рейсе
        var h = '<div style="' + CARD + '"><div style="' + CAP + '">Следующий недельный отдых</div>';
        h += row('Вид', typeLine(pl), true);
        if (pl.urgent > 0) {
            h += '<div style="' + BIG + 'margin-top:6px;">от ' + dur(pl.rec) + '</div><div style="' + SML + '">45:00 + ' + dur(pl.urgent) + ' срочной компенсации</div>';
        } else if (hasDebts) {
            h += '<div style="' + BIG + 'margin-top:6px;">от ' + (pl.needReg ? '45:00' : '24:00') + '</div><div style="' + SML + 'color:var(--mut);">компенсацию можно вернуть позже</div>';
        } else {
            h += '<div style="' + BIG + 'margin-top:6px;">от ' + (pl.needReg ? '45:00' : '24:00') + '</div>';
            if (!pl.needReg) h += '<div style="' + SML + '">недостача до 45:00 станет компенсацией</div>';
        }
        return h + '</div>';
    }
    function debtCard(debts, now) {
        if (!debts.length) return '';
        var sorted = debts.slice().sort(function (x, y) { return x.dl - y.dl; });
        var tot = 0; sorted.forEach(function (d) { if (!d.home) tot += d.amt; });
        var h = '<div style="' + CARD + '"><div style="display:flex;justify-content:space-between;align-items:baseline;"><span style="' + CAP + '">Компенсация</span>' + (tot > 0 ? '<span style="font-size:16px;font-weight:600;color:var(--txt);">' + dur(tot) + '</span>' : '') + '</div>';
        sorted.forEach(function (d, i) {
            var late = d.dl < now, n = Math.round((new Date(new Date(d.dl).getFullYear(), new Date(d.dl).getMonth(), new Date(d.dl).getDate()).getTime() - new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate()).getTime()) / DAY);
            var tail = late ? '<span style="color:var(--acc);">срок прошёл</span>' : (n <= 7 ? '<span style="color:var(--acc);">ещё ' + n + ' дн.</span>' : 'ещё ' + n + ' дн.');
            if (d.home) { h += row('<span style="color:var(--mut);">' + dur(d.amt) + '</span>', 'закроется съездом домой<br>до ' + wd(d.dl), i === 0); return; }
            h += row(dur(d.amt), 'до ' + wd(d.dl) + '<br>' + tail, i === 0);
        });
        return h + '</div>';
    }
    function render() {
        var m = model(), el = document.getElementById('restBody'), h = '';
        if (m.st === 'none') h = '<div style="' + SML + 'padding:6px 2px;">В журнале пока нет недели.</div>';
        else if (m.st === 'work') {
            var rest = m.limit - m.now;
            h += '<div style="' + CARD + '"><div style="' + CAP + '">Недельный отдых начать не позже</div><div style="' + BIG + '">' + wdt(m.limit) + '</div>'
                + '<div style="' + SML + '">' + (rest > 0 ? 'через ' + span(rest) + ' (144 часа от начала недели)' : '<span style="color:var(--acc);">срок прошёл</span> (144 часа от начала недели)') + '</div></div>';
            h += nextCard(m.plan, m.plan.all > 0) + debtCard(m.debts, m.now);
        } else {
            h += '<div style="' + CARD + '"><div style="' + CAP + '">Пауза идёт</div><div style="' + BIG + '">' + dur(m.L) + '</div><div style="' + SML + '">с ' + wdt(m.restStart) + '</div>';
            var t24 = m.restStart + 24 * H, t45 = m.restStart + 45 * H;
            h += row('24:00', wdt(t24) + (m.L >= 24 * H ? ' ✓' : ''), false).replace('border-top:1px solid #343a52;', 'border-top:1px solid #343a52;margin-top:8px;');
            h += row('45:00', wdt(t45) + (m.L >= 45 * H ? ' ✓' : ''), false) + '</div>';
            if (m.plan) {
                h += '<div style="' + CARD + '"><div style="' + CAP + '">Если выехать сейчас</div>'
                    + row('Пауза', dur(m.L) + (m.kind === 'reg' ? ', обычная' : ', сокращённая'), true)
                    + (m.newDebt ? row('Новая компенсация', dur(m.newDebt)) : '') + '</div>';
                h += nextCard(m.plan, m.plan.all > 0) + debtCard(m.after, m.now);
            } else {
                h += debtCard(m.debts, m.now);
            }
        }
        el.innerHTML = h;
    }

    window.restModel = model;
    window.openRest = function () { render(); document.getElementById('restModal').style.display = 'flex'; };
    window.closeRest = function () { document.getElementById('restModal').style.display = 'none'; };

    var html = '<div id="restModal" onclick="if(event.target===this)closeRest()" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.65);align-items:flex-end;justify-content:center;padding:12px;z-index:65;">'
        + '<div style="background:#262b3d;border:1px solid #343a52;border-radius:16px;padding:14px;width:100%;max-width:420px;max-height:88vh;display:flex;flex-direction:column;">'
        + '<div style="font-size:17px;font-weight:600;margin-bottom:10px;">Недельный отдых</div>'
        + '<div id="restBody" style="overflow-y:auto;"></div>'
        + '<button onclick="closeRest()" style="margin-top:2px;border:1.5px solid #454d6b;background:transparent;color:#e9ecf4;border-radius:12px;padding:12px;font-size:14px;font-weight:600;">Закрыть</button>'
        + '</div></div>';
    document.body.insertAdjacentHTML('beforeend', html);
})();
