/* ===== Резервная копия всех данных: кнопки в настройках профиля (шестерёнка), без автоматических напоминаний ===== */
(function () {
    var K_PROF = 'driver_profiles', K_IDX = 'active_profile_index', K_TR = 'trailerReport_v1';
    var K_AT = 'backup_last_at';

    function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    function two(n) { return String(n).padStart(2, '0'); }
    function hasData() { try { var p = JSON.parse(ls(K_PROF) || '[]'); return Array.isArray(p) && p.length > 0; } catch (e) { return false; } }
    function fmt(ms) { var d = new Date(ms); return two(d.getDate()) + '.' + two(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); }
    function fileName() { var d = new Date(); return 'driver-diary_backup_' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + '.ddbak'; }

    function buildJson() {
        var profs = [], tr = null, idx = parseInt(ls(K_IDX), 10);
        try { profs = JSON.parse(ls(K_PROF) || '[]'); } catch (e) {}
        try { tr = JSON.parse(ls(K_TR) || 'null'); } catch (e) {}
        return JSON.stringify({ app: 'driver-diary-backup', version: 1, savedAt: new Date().toISOString(), profiles: profs, activeIndex: isNaN(idx) ? 0 : idx, trailerReport: tr }, null, 2);
    }

    /* ---- шифрование копии: AES-GCM, ключ из пароля (PBKDF2). Пустой пароль = «закодировано, но ключ встроенный» ---- */
    var OPEN_PASS = 'driver-diary-open-v1';
    function b2s(buf) { var a = new Uint8Array(buf), s = '', i; for (i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
    function s2b(b) { var s = atob(b), a = new Uint8Array(s.length), i; for (i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
    function deriveKey(pass, salt) {
        return crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']).then(function (k) {
            return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: 150000, hash: 'SHA-256' }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        });
    }
    function encryptText(text, pass) {
        var open = !pass, salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
        return deriveKey(open ? OPEN_PASS : pass, salt).then(function (k) {
            return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(text));
        }).then(function (ct) {
            return JSON.stringify({ app: 'driver-diary-enc', v: 1, mode: open ? 'open' : 'pw', salt: b2s(salt), iv: b2s(iv), data: b2s(ct) });
        });
    }
    function decryptWrap(w, pass) {
        return deriveKey(w.mode === 'open' ? OPEN_PASS : pass, s2b(w.salt)).then(function (k) {
            return crypto.subtle.decrypt({ name: 'AES-GCM', iv: s2b(w.iv) }, k, s2b(w.data));
        }).then(function (buf) { return JSON.parse(new TextDecoder().decode(buf)); });
    }
    /* окно пароля. mode 'save' — два поля + «Без пароля»; 'open' — одно поле. Возвращает Promise: строка ('' = без пароля) или null (отмена) */
    function askPassword(mode, msg) {
        return new Promise(function (resolve) {
            var ov = document.createElement('div');
            ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px';
            var inp = 'width:100%;box-sizing:border-box;background:#1c2030;border:1px solid #454d6b;border-radius:12px;padding:13px 14px;color:#e9ecf4;font-size:16px;margin-top:8px;outline:none';
            var btn = 'flex:1;border-radius:12px;padding:13px 4px;font-size:15px;font-weight:700;border:1.5px solid;cursor:pointer;font-family:inherit';
            ov.innerHTML = '<div style="background:#262b3d;border:1px solid #343a52;border-radius:18px;padding:16px;width:100%;max-width:380px;color:#e9ecf4;font-family:inherit">'
                + '<div style="font-size:17px;font-weight:600;text-align:center;margin-bottom:4px">' + (mode === 'save' ? 'Пароль для копии' : 'Введите пароль копии') + '</div>'
                + '<div id="pwMsg" style="text-align:center;font-size:12px;color:' + (msg ? '#f0707a' : '#a3acc2') + ';min-height:16px">' + (msg || (mode === 'save' ? 'Без пароля файл не открыть двойным кликом, но он не защищён по-настоящему' : '')) + '</div>'
                + '<input id="pw1" type="password" autocomplete="off" placeholder="Пароль" style="' + inp + '">'
                + (mode === 'save' ? '<input id="pw2" type="password" autocomplete="off" placeholder="Повторите пароль" style="' + inp + '">' : '')
                + '<div style="display:flex;gap:8px;margin-top:14px"><button id="pwOk" style="' + btn + ';background:#f5a524;border-color:#f5a524;color:#2a1c00">' + (mode === 'save' ? 'Сохранить' : 'Открыть') + '</button><button id="pwNo" style="' + btn + ';background:transparent;border-color:#454d6b;color:#e9ecf4">Отмена</button></div>'
                + (mode === 'save' ? '<button id="pwOpen" style="' + btn + ';width:100%;margin-top:8px;background:transparent;border-color:#454d6b;color:#a3acc2;font-weight:600">Без пароля</button>' : '')
                + '</div>';
            document.body.appendChild(ov);
            var q = function (id) { return ov.querySelector('#' + id); };
            function done(v) { ov.remove(); resolve(v); }
            q('pwNo').onclick = function () { done(null); };
            if (mode === 'save') q('pwOpen').onclick = function () { done(''); };
            q('pwOk').onclick = function () {
                var p1 = q('pw1').value;
                if (!p1) { q('pwMsg').textContent = 'Введите пароль'; q('pwMsg').style.color = '#f0707a'; return; }
                if (mode === 'save' && p1 !== q('pw2').value) { q('pwMsg').textContent = 'Пароли не совпадают'; q('pwMsg').style.color = '#f0707a'; return; }
                done(p1);
            };
            setTimeout(function () { try { q('pw1').focus(); } catch (e) {} }, 50);
        });
    }
    function buildFile(pass) {
        if (!(window.crypto && crypto.subtle)) return Promise.reject(new Error('nocrypto'));
        return encryptText(buildJson(), pass);
    }
    window.openEncBackup = function (w) {
        function tryOnce(msg) {
            var p = w.mode === 'open' ? Promise.resolve('') : askPassword('open', msg);
            return p.then(function (pass) {
                if (pass === null) return;
                return decryptWrap(w, pass).then(function (b) { window.restoreFullBackup(b); }, function () {
                    if (w.mode === 'open') { showToast('❌ Не удалось прочитать файл'); return; }
                    return tryOnce('Пароль не подошёл');
                });
            });
        }
        return tryOnce('');
    };
    function markDone() {
        lsSet(K_AT, String(Date.now()));
        window.refreshBackupBar();
    }

    function saveBlob(content, name) {
        var url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
        var a = document.createElement('a'); a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    }
    window.exportFullBackup = function () {
        if (!hasData()) { showToast('Пока нечего сохранять'); return; }
        askPassword('save').then(function (pass) {
            if (pass === null) return;
            return buildFile(pass).then(function (content) {
                var name = fileName();
                saveBlob(content, name);
                markDone();
                showToast('✅ Копия сохранена в «Загрузки»:\n' + name, 4500);
            });
        }).catch(function () { showToast('❌ Не удалось создать копию (нужно защищённое соединение)'); });
    };

    window.shareFullBackup = function () {
        if (!hasData()) { showToast('Пока нечего сохранять'); return; }
        askPassword('save').then(function (pass) {
            if (pass === null) return;
            return buildFile(pass).then(function (content) {
                var file = null, name = fileName();
                try { file = new File([content], name, { type: 'application/octet-stream' }); } catch (e) {}
                if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
                    return navigator.share({ files: [file], title: 'Копия данных', text: 'Дневник водителя: копия данных' })
                        .then(function () { markDone(); showToast('✅ Копия отправлена'); })
                        .catch(function (e) { if (e && e.name === 'AbortError') return; saveBlob(content, name); markDone(); showToast('✅ Копия сохранена в «Загрузки»:\n' + name, 4500); });
                }
                saveBlob(content, name); markDone();
                showToast('Меню «Поделиться» здесь недоступно. Копия сохранена в «Загрузки»', 4500);
            });
        }).catch(function () { showToast('❌ Не удалось создать копию (нужно защищённое соединение)'); });
    };

    window.restoreFullBackup = function (b) {
        var ok = Array.isArray(b.profiles) && b.profiles.length > 0 && b.profiles.every(function (p) { return p && p.fname && p.lname; });
        if (!ok) { showToast('❌ В файле нет данных профилей.'); return; }
        var when = ''; try { when = ' от ' + fmt(new Date(b.savedAt).getTime()); } catch (e) {}
        if (!confirm('Восстановить все данные из копии' + when + ' (профилей: ' + b.profiles.length + ')?\nТекущие данные на этом телефоне будут заменены.')) return;
        try {
            localStorage.setItem(K_PROF, JSON.stringify(b.profiles));
            var i = parseInt(b.activeIndex, 10); if (isNaN(i) || i < 0 || i >= b.profiles.length) i = 0;
            localStorage.setItem(K_IDX, String(i));
            if (b.trailerReport) localStorage.setItem(K_TR, JSON.stringify(b.trailerReport)); else localStorage.removeItem(K_TR);
            lsSet(K_AT, String(Date.now()));
        } catch (e) { showToast('❌ Не удалось восстановить данные.'); return; }
        location.reload();
    };

    window.refreshBackupBar = function () {
        var info = document.getElementById('backupInfo');
        var at = parseInt(ls(K_AT), 10) || 0;
        if (info) info.textContent = at ? 'Последняя копия: ' + fmt(at) : 'Копию ещё не делали';
    };

    window.addEventListener('load', function () {
        window.refreshBackupBar();
        // просим браузер не удалять данные самому при нехватке места (ручную очистку это не отменяет)
        try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    });
})();
