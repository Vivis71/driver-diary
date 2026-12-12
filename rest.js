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
        var home = homeInfo(cur);
        markHome(sc.debts, home);
        var last = cur.shifts[cur.shifts.length - 1];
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
        out.minReg = !!(sc.prev && sc.prev.kind === 'red' && wkIdx(e) - wkIdx(sc.prev.start) <= 1);
        out.min = out.minReg ? 45 * H : 24 * H;
        var nh = 0; sc.debts.forEach(function (d) { if (!d.home) nh += d.amt; });
        out.nh = nh;
        out.withComp = 45 * H + nh;
        out.urgentNow = plan(sc.debts, sc.prev, e).urgent > 0;
        // что будет, если выехать сейчас (или сразу после минимума)
        var dep = Math.max(now, e + out.min), Ld = dep - e;
        var kind = Ld >= 45 * H ? 'reg' : 'red', list = sc.debts.map(function (d) { return d; });
        if (kind === 'red') list.push({ amt: 45 * H - Ld, dl: deadlineOf(e), from: e, cur: true });
        else {
            var pay = Ld - 45 * H;
            list.sort(function (x, y) { return x.dl - y.dl; });
            list = list.filter(function (d) { if (d.amt <= pay) { pay -= d.amt; return false; } return true; });
        }
        markHome(list, home);
        out.dep = dep; out.depNow = (dep === now); out.kind = kind; out.after = list;
        out.plan = plan(list, { kind: kind, start: e }, dep + 144 * H);
        out.newDebt = kind === 'red' ? list[list.length - 1] : null;
        return out;
    }

    // ---------- оформление ----------
    var GREEN = { c: '#4ade80', b: 'rgba(74,222,128,.15)' }, AMB = { c: '#f5a524', b: 'rgba(245,165,36,.16)' },
        RED = { c: '#f87171', b: 'rgba(248,113,113,.16)' }, BLUE = { c: '#7aa2ff', b: 'rgba(122,162,255,.16)' }, GRAY = { c: '#a3acc2', b: 'rgba(163,172,194,.14)' };
    var CARD = 'background:#1c2030;border:1px solid #343a52;border-radius:12px;padding:12px 14px;margin-bottom:10px;';
    var CAP = 'font-size:12px;color:var(--mut);margin-bottom:6px;';
    var BIG = 'font-size:22px;font-weight:600;color:var(--txt);line-height:1.2;';
    function chip(t, k) { return '<span style="display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;border-radius:8px;background:' + k.b + ';color:' + k.c + ';white-space:nowrap;">' + t + '</span>'; }
    function row(a, b, first) {
        return '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;' + (first ? '' : 'border-top:1px solid #343a52;') + '">'
            + '<span style="font-size:14px;color:var(--txt);">' + a + '</span><span style="font-size:13px;color:var(--mut);text-align:right;">' + b + '</span></div>';
    }
    function note(t, k) { return '<div style="font-size:12px;line-height:1.4;margin-top:6px;color:' + (k ? k.c : 'var(--mut)') + ';">' + t + '</div>'; }
    function dayDiff(a, b) { var x = new Date(a), y = new Date(b); return Math.round((new Date(y.getFullYear(), y.getMonth(), y.getDate()).getTime() - new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()) / DAY); }
    // Приписка к новому долгу от сокращённой паузы
    function newDebtNote(d, home) {
        if (!d) return '';
        return d.home ? note('При такой паузе добавится компенсация ' + dur(d.amt) + ' — закроется съездом домой.', GREEN)
            : note('При такой паузе добавится компенсация ' + dur(d.amt) + ' до ' + wd(d.dl) + '.', AMB);
    }
    // «Следующий недельный отдых»: не позже / минимум / рекомендуется
    function nextCard(pl, latest, caption, extra) {
        var h = '<div style="' + CARD + '"><div style="' + CAP + '">Следующий недельный отдых' + (caption ? ' <span style="color:var(--mut);">· ' + caption + '</span>' : '') + '</div>';
        h += '<div style="' + BIG + '">не позже ' + wdt(latest) + '</div>' + (extra || '');
        h += row('Минимум', pl.needReg ? chip('45:00 · обычный', GREEN) : chip('24:00 · можно сокращённый', AMB), false);
        if (pl.urgent > 0) h += row('Рекомендуется', chip(dur(pl.rec) + ' = 45:00 + ' + dur(pl.urgent), BLUE), false) + note('Плюс компенсация, чтобы успеть вернуть её в срок.', BLUE);
        return h + '</div>';
    }
    function debtCard(debts, now) {
        if (!debts.length) return '';
        var sorted = debts.slice().sort(function (x, y) { return x.dl - y.dl; });
        var h = '<div style="' + CARD + '"><div style="' + CAP + '">Компенсация</div>';
        sorted.forEach(function (d, i) {
            var k, tail, n = dayDiff(now, d.dl);
            if (d.home) { k = GREEN; tail = chip('закрывается съездом домой', GREEN) + '<div style="font-size:12px;color:var(--mut);margin-top:3px;">срок ' + wd(d.dl) + '</div>'; }
            else if (d.dl < now) { k = RED; tail = chip('срок прошёл', RED) + '<div style="font-size:12px;color:var(--mut);margin-top:3px;">была до ' + wd(d.dl) + '</div>'; }
            else { k = n <= 3 ? RED : n <= 7 ? AMB : BLUE; tail = chip('до ' + wd(d.dl), k) + '<div style="font-size:12px;color:var(--mut);margin-top:3px;">ещё ' + n + ' дн.</div>'; }
            h += '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;' + (i ? 'border-top:1px solid #343a52;' : '') + '">'
                + '<span style="font-size:18px;font-weight:600;color:var(--txt);"><span style="color:' + k.c + ';font-size:14px;">●</span> ' + dur(d.amt) + (d.cur ? '<div style="font-size:11px;font-weight:400;color:var(--mut);">эта пауза</div>' : '') + '</span>'
                + '<span style="text-align:right;">' + tail + '</span></div>';
        });
        return h + '</div>';
    }
    // полоса прогресса паузы с метками 24 / 45 / с компенсацией
    function bar(L, withComp, showComp) {
        var max = Math.max(showComp ? withComp : 45 * H, 45 * H) * 1.04;
        function pc(x) { return Math.min(100, x / max * 100); }
        var col = L >= (showComp ? withComp : 1e18) ? BLUE : L >= 45 * H ? GREEN : L >= 24 * H ? AMB : GRAY;
        var marks = [[24 * H, '24'], [45 * H, '45']];
        if (showComp) marks.push([withComp, dur(withComp)]);
        var h = '<div style="position:relative;height:10px;border-radius:5px;background:#262b3d;margin:12px 2px 24px;">'
            + '<div style="position:absolute;left:0;top:0;bottom:0;width:' + pc(L) + '%;border-radius:5px;background:' + col.c + ';"></div>';
        marks.forEach(function (m) {
            h += '<div style="position:absolute;left:' + pc(m[0]) + '%;top:-3px;width:2px;height:16px;background:#8d96ae;"></div>'
                + '<div style="position:absolute;left:' + pc(m[0]) + '%;top:16px;transform:translateX(-50%);font-size:11px;color:var(--mut);white-space:nowrap;">' + m[1] + '</div>';
        });
        return h + '</div>';
    }
    function render() {
        var m = model(), el = document.getElementById('restBody'), h = '';
        if (m.st === 'none') h = note('В журнале пока нет недели.');
        else if (m.st === 'work') {
            var rest = m.limit - m.now;
            h += nextCard(m.plan, m.limit, '', rest > 0 ? note('через ' + span(rest) + ' · 144 часа от начала недели') : note('срок прошёл · 144 часа от начала недели', RED));
            h += debtCard(m.debts, m.now);
        } else {
            var showComp = m.nh > 0;
            h += '<div style="' + CARD + '"><div style="' + CAP + '">Идёт недельный отдых с ' + wdt(m.restStart) + '</div><div style="' + BIG + '">' + dur(m.L) + '</div>'
                + bar(m.L, m.withComp, showComp);
            var tmin = m.restStart + m.min;
            h += row('Минимум', chip(dur(m.min), m.minReg ? GREEN : AMB) + '<div style="font-size:12px;color:var(--mut);margin-top:3px;">не раньше ' + wdt(tmin) + (m.L >= m.min ? ' ✓' : '') + '</div>', true);
            if (showComp) {
                var tc = m.restStart + m.withComp;
                h += row(m.urgentNow ? 'Рекомендуется' : 'С компенсацией', chip(dur(m.withComp), BLUE) + '<div style="font-size:12px;color:var(--mut);margin-top:3px;">не раньше ' + wdt(tc) + (m.L >= m.withComp ? ' ✓' : '') + '</div>', false);
            }
            if (m.min < 45 * H) h += newDebtNote(m.kind === 'red' ? m.newDebt : null);
            h += '</div>';
            h += nextCard(m.plan, m.dep + 144 * H, m.depNow ? 'если выехать сейчас' : 'если выехать ' + wdt(m.dep));
            h += debtCard(m.after, m.now);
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
