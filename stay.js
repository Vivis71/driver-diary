/* stay.js — расчёт дней пребывания: один алгоритм для главного экрана и страницы «Пребывание».
   Данные: prof.yearsData[год] = {january1:'' | 'BY' | 'OUT', events:[{action:'Въезд в РБ'|'Выезд из РБ', date:'YYYY-MM-DD'}]}.
   Статус на 1 января больше никто не вводит, он выводится сам:
     1) если задан вручную (старые данные) — берём его;
     2) иначе — статус на конец ближайшего прошлого года, где есть записи (перенос);
     3) иначе — по первой записи года: «Выезд» значит до него были в РБ, «Въезд» — вне РБ;
     4) записей нет совсем — статус неизвестен (на экране прочерки). */
(function(){
  var DAYMS = 86400000, IN = 'Въезд в РБ';
  function pad(n){ return String(n).padStart(2,'0'); }
  function dn(s){ var p = s.split('-').map(Number); return Math.round(Date.UTC(p[0],p[1]-1,p[2]) / DAYMS); }
  function iso(n){ var d = new Date(n*DAYMS); return d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate()); }
  function data(prof, y){ return (prof && prof.yearsData && prof.yearsData[y]) || null; }
  function sortedEvents(prof, y){
    var d = data(prof, y);
    return ((d && Array.isArray(d.events)) ? d.events : []).slice().sort(function(a,b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function after(st, e){ return e.action === IN ? 'BY' : 'OUT'; }
  function endStatus(prof, y, depth){
    var j = jan1(prof, y, depth); if (!j.s) return '';
    var st = j.s;
    sortedEvents(prof, y).forEach(function(e){ st = after(st, e); });
    return st;
  }
  function jan1(prof, y, depth){
    depth = depth || 0;
    var d = data(prof, y);
    if (d && d.january1) return {s:d.january1, how:'manual'};
    if (depth < 40 && prof && prof.yearsData){
      var years = Object.keys(prof.yearsData).map(Number).filter(function(v){ return v < y && sortedEvents(prof, v).length; }).sort(function(a,b){ return b - a; });
      if (years.length){ var e = endStatus(prof, years[0], depth + 1); if (e) return {s:e, how:'carry', from:years[0]}; }
    }
    var evs = sortedEvents(prof, y);
    if (evs.length) return {s: evs[0].action === IN ? 'OUT' : 'BY', how:'first'};
    return {s:'', how:''};
  }
  // статус каждого дня года: 'BY' | 'OUT' | 'future'
  function dayMap(prof, y, todayIso){
    var map = {}, j = jan1(prof, y); if (!j.s) return map;
    var evs = sortedEvents(prof, y), ei = 0, st = j.s;
    for (var n = dn(y+'-01-01'); n < dn((y+1)+'-01-01'); n++){
      var d = iso(n);
      map[d] = d > todayIso ? 'future' : st;
      while (ei < evs.length && evs[ei].date <= d){ st = after(st, evs[ei]); ei++; }
    }
    return map;
  }
  // где человек сейчас: статус после всех записей с датой не позже сегодняшней ('' — неизвестно)
  function nowStatus(prof, todayIso){
    var y = parseInt(todayIso.slice(0,4), 10), j = jan1(prof, y); if (!j.s) return '';
    var st = j.s;
    sortedEvents(prof, y).forEach(function(e){ if (e.date <= todayIso) st = after(st, e); });
    return st;
  }
  window.Stay = {nowStatus:nowStatus, IN:IN, OUT:'Выезд из РБ', sortedEvents:sortedEvents, endStatus:endStatus, jan1:jan1, dayMap:dayMap};
})();
