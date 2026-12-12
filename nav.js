/* Кнопка «Назад» телефона: сначала закрывает открытое окно (журнал, настройки и т.п.), и только потом выходит из приложения */
(function () {
    var OV = ['timeModal', 'flowModal', 'restModal', 'weekModal', 'pauseModal', 'kassaModal', 'profileSettingsModal', 'journalModal'];
    function isOpen(el) {
        if (!el) return false;
        if (el.classList.contains('hidden')) return false;
        if (el.style && el.style.display) return el.style.display !== 'none';
        return el.className.indexOf('fixed') >= 0;
    }
    function closeTop() {
        for (var i = 0; i < OV.length; i++) {
            var el = document.getElementById(OV[i]);
            if (isOpen(el)) {
                if (OV[i] === 'journalModal' && typeof window.closeJournal === 'function') window.closeJournal();
                else if (el.style && el.style.display) el.style.display = 'none';
                else el.classList.add('hidden');
                return true;
            }
        }
        return false;
    }
    try {
        var st = history.state;
        if (!st || !st.top) {
            history.replaceState({ base: 1 }, '');
            history.pushState({ top: 1 }, '');
        }
    } catch (e) {}
    window.addEventListener('popstate', function (e) {
        var st = e.state;
        if (st && st.top) return;            // вернулись на «верхнюю» запись — ничего не делаем
        if (closeTop()) { try { history.pushState({ top: 1 }, ''); } catch (er) {} }
        else { try { history.back(); } catch (er) {} }   // окон нет — обычный выход
    });
})();
