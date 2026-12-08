// AI Content Engine funnel: small page helpers (same origin, no network requests).
(function () {
  'use strict';
  var q = new URLSearchParams(location.search);
  var root = document.documentElement;

  // ?v=a (desktop hero) or ?v=b (phone page) forces one version of /engine.
  var v = q.get('v');
  if (v === 'a' || v === 'b') root.setAttribute('data-v', v);

  // First name from ?n= (text only, max 40 chars).
  var raw = (q.get('n') || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 40);
  var name = raw || 'friend';
  function ready(fn) { if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn); }

  ready(function () {
    document.querySelectorAll('[data-name]').forEach(function (el) { el.textContent = name; });

    // Registration source: ?v= goes into the form's hidden v input, only when it fits the server's rule (V_RE in src/engine.js).
    var src = (v || '').trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(src)) {
      document.querySelectorAll('input[name="v"]').forEach(function (el) { el.value = src; });
    }

    // Carry ?n= forward on links marked data-keep-n.
    if (raw) {
      document.querySelectorAll('a[data-keep-n]').forEach(function (a) {
        try {
          var u = new URL(a.getAttribute('href'), location.href);
          if (u.origin !== location.origin) return;
          u.searchParams.set('n', raw);
          a.setAttribute('href', u.pathname + u.search + u.hash);
        } catch (e) { /* leave link as is */ }
      });
    }

    // Registration error note (?err=1) and open the form.
    if (q.get('err') === '1') {
      document.querySelectorAll('[data-err]').forEach(function (el) { el.hidden = false; });
      var reg = document.getElementById('register');
      if (reg) reg.classList.add('open');
    }
    document.querySelectorAll('[data-close]').forEach(function (a) {
      a.addEventListener('click', function () {
        var reg = document.getElementById('register');
        if (reg) reg.classList.remove('open');
      });
    });

    // Room link: show the full address and copy it.
    var room = location.origin + '/engine/watch';
    document.querySelectorAll('[data-room]').forEach(function (el) { el.textContent = room; });
    document.querySelectorAll('[data-copy]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var label = btn.textContent;
        function done(ok) {
          btn.textContent = ok ? 'Copied' : 'Select and copy the link above';
          setTimeout(function () { btn.textContent = label; }, 2200);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(room).then(function () { done(true); }, function () { done(fallback()); });
        } else { done(fallback()); }
      });
    });
    function fallback() {
      try {
        var t = document.createElement('textarea');
        t.value = room; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
        document.body.appendChild(t); t.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(t);
        return ok;
      } catch (e) { return false; }
    }

    // Countdown from data-start (ISO time). Shows 00 when past or unparseable.
    var cds = document.querySelectorAll('[data-start]');
    if (!cds.length) return;
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    function tick() {
      cds.forEach(function (el) {
        var end = Date.parse(el.getAttribute('data-start'));
        var s = isNaN(end) ? 0 : Math.max(0, Math.floor((end - Date.now()) / 1000));
        var parts = { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
        el.querySelectorAll('[data-cd]').forEach(function (b) { b.textContent = pad(parts[b.getAttribute('data-cd')]); });
      });
    }
    tick();
    setInterval(tick, 1000);
  });
})();
