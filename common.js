/* common.js — общие функции подразделов (график, кошелёк, доход, пребывание). Подключается до скрипта страницы. */
var $ = function(id){ return document.getElementById(id); };
var DAY = 86400000;
function pad(n){ return String(n).padStart(2,'0'); }
function esc(t){ return String(t).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
function toast(t, ms){
  var e = $('toast'); e.textContent = t; e.style.opacity = 1;
  clearTimeout(toast._t); toast._t = setTimeout(function(){ e.style.opacity = 0; }, ms || 3200);
}

/* даты: целые номера дней, без часовых поясов */
function dn(s){ var p = s.split('-').map(Number); return Math.round(Date.UTC(p[0],p[1]-1,p[2]) / DAY); }
function iso(n){ var d = new Date(n*DAY); return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate()); }
function wd(n){ return new Date(n*DAY).getUTCDay(); }
function todayIso(){ var t = new Date(); return t.getFullYear()+'-'+pad(t.getMonth()+1)+'-'+pad(t.getDate()); }
function addDays(s, n){ var t = new Date(s + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0,10); }

/* сеть: JSON с таймаутом */
function fetchJson(url){
  return new Promise(function(res, rej){
    var done = false, ctl = window.AbortController ? new AbortController() : null;
    var tm = setTimeout(function(){ if (ctl) ctl.abort(); if (!done){ done = true; rej(new Error('timeout')); } }, 7000);
    fetch(url, ctl ? {signal: ctl.signal} : {}).then(function(r){ if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function(j){ clearTimeout(tm); if (!done){ done = true; res(j); } },
            function(e){ clearTimeout(tm); if (!done){ done = true; rej(e); } });
  });
}

/* профили в localStorage: один способ читать и писать для всех страниц */
var Store = {
  load: function(){
    var profiles;
    try { profiles = JSON.parse(localStorage.getItem('driver_profiles')) || []; } catch(e){ profiles = []; }
    var i = parseInt(localStorage.getItem('active_profile_index'), 10);
    var idx = (i >= 0 && profiles[i]) ? i : 0;
    return {profiles: profiles, idx: idx, prof: profiles[idx] || null};
  },
  save: function(profiles){
    try { localStorage.setItem('driver_profiles', JSON.stringify(profiles)); } catch(e){ toast('⚠️ Не удалось сохранить'); }
  }
};

/* цифровая клавиатура: 1-9, слева внизу «,» (суммы) или «C» (сброс), 0, справа ⌫.
   NumPad(el, {left:',' | 'C', onDigit(d), onBack(), onLeft()}) */
function NumPad(el, o){
  el.innerHTML = '';
  ['1','2','3','4','5','6','7','8','9', o.left, '0', '⌫'].forEach(function(k){
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = k;
    if (k === '⌫') b.setAttribute('aria-label', 'Стереть');
    b.onclick = function(){
      if (k === '⌫') o.onBack();
      else if (k === o.left) o.onLeft();
      else o.onDigit(k);
    };
    el.appendChild(b);
  });
}
/* ввод суммы: до 7 цифр целой части и 2 знаков после точки; возвращает новую строку */
function amtKey(amt, key){
  if (key === '⌫') return amt.slice(0, -1);
  if (key === ','){ return amt.indexOf('.') < 0 ? (amt || '0') + '.' : amt; }
  var dot = amt.indexOf('.');
  if (dot >= 0 && amt.length - dot > 2) return amt;
  if (dot < 0 && amt.length >= 7) return amt;
  return amt === '0' ? key : amt + key;
}
