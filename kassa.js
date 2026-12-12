/* Касса: начало, расходы, остаток и сообщение диспетчеру (PL). Данные лежат в профиле: userProfile.kassa */
(function () {
    var DEF = 150, clearT = null;

    function K() {
        var k = userProfile.kassa;
        if (!k || typeof k !== 'object') k = userProfile.kassa = { start: DEF, items: [] };
        if (!(typeof k.start === 'number' && isFinite(k.start) && k.start >= 0)) k.start = DEF;
        if (!Array.isArray(k.items)) k.items = [];
        k.items = k.items.filter(function (v) { return typeof v === 'number' && isFinite(v) && v > 0; });
        return k;
    }
    function r2(x) { return Math.round(x * 100) / 100; }
    function fmt(x) { return String(r2(x)).replace('.', ','); }
    function parse(s) {
        s = String(s || '').replace(/\s/g, '').replace(',', '.');
        if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
        var v = parseFloat(s);
        return isFinite(v) ? v : null;
    }
    function $k(id) { return document.getElementById(id); }
    function save() { try { persistProfile(); } catch (e) {} }
    function sum(k) { var t = 0; k.items.forEach(function (v) { t += v; }); return r2(t); }

    function hideMsg() { $k('kMsg').style.display = 'none'; }
    function resetClear() {
        clearTimeout(clearT);
        var b = $k('kClear'); if (b) b.textContent = 'Очистить';
    }

    function draw() {
        var k = K(), h = '';
        k.items.forEach(function (v, i) {
            h += '<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 0 4px 12px;border-bottom:1px solid #343a52;">'
                + '<span style="font-size:16px;">' + fmt(v) + '</span>'
                + '<button onclick="kassaDel(' + i + ')" aria-label="Удалить" style="width:36px;height:32px;border-radius:8px;border:1px solid var(--bline);background:var(--btn);color:var(--mut);font-size:13px;">✕</button></div>';
        });
        $k('kList').innerHTML = h;
        var left = r2(k.start - sum(k)), el = $k('kLeft');
        el.textContent = fmt(left) + ' €';
        el.style.color = left < 0 ? '#f87171' : 'var(--txt)';
    }

    window.openKassa = function () {
        var k = K();
        $k('kStart').value = fmt(k.start);
        $k('kAdd').style.display = 'none'; $k('kNew').value = ''; $k('kErr').textContent = '';
        hideMsg(); resetClear(); draw();
        $k('kassaModal').classList.remove('hidden');
    };
    window.closeKassa = function () { resetClear(); $k('kassaModal').classList.add('hidden'); };

    window.kassaStart = function (inp) {
        var v = parseOrEmpty(inp.value);
        $k('kErr').textContent = '';
        if (v === null) { $k('kErr').textContent = 'Введите число, например 150'; return; }
        K().start = v; save(); hideMsg(); draw();
    };
    function parseOrEmpty(s) { return String(s).trim() === '' ? 0 : parse(s); }

    window.kassaPlus = function () {
        var a = $k('kAdd'); a.style.display = 'flex';
        $k('kErr').textContent = '';
        try { $k('kNew').focus(); } catch (e) {}
    };
    window.kassaCommit = function () {
        var v = parse($k('kNew').value);
        if (v === null || v <= 0) { $k('kErr').textContent = 'Введите сумму больше нуля, например 20'; return; }
        K().items.push(v); save();
        $k('kNew').value = ''; $k('kErr').textContent = '';
        $k('kAdd').style.display = 'none';
        hideMsg(); resetClear(); draw();
    };
    window.kassaDel = function (i) {
        var k = K(); if (i < 0 || i >= k.items.length) return;
        k.items.splice(i, 1); save(); hideMsg(); draw();
    };
    window.kassaClear = function () {
        var k = K(), b = $k('kClear');
        if (!k.items.length) { showToast('Расходов нет', 1800); return; }
        if (b.textContent !== 'Очистить') {
            k.items = []; save(); resetClear(); hideMsg(); draw(); return;
        }
        b.textContent = 'Точно очистить?';
        clearT = setTimeout(resetClear, 3000);
    };
    window.kassaMake = function () {
        var k = K(), spent = sum(k), left = r2(k.start - spent);
        var msg = 'Początek kasy ' + fmt(k.start) + ', wydano ' + fmt(spent) + ', zostało ' + fmt(left);
        var box = $k('kMsg'); box.textContent = msg; box.style.display = 'block';
        copyToClipboard(msg).then(function (ok) {
            showToast(ok ? '✅ Скопировано\n' + msg : '⚠️ Не скопировано\n' + msg, 3500);
        });
    };
})();
