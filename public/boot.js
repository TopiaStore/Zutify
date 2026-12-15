// Same-origin bootstrap; inline JavaScript is forbidden by the production CSP.
// Alihkan domain lama lama (tidak dipakai di Zutify)
// sambil membersihkan Service Worker lama agar tidak pernah terjadi layar kosong.
(function () {
  if (window.location.hostname === 'lama.zutify.invalid') {
    var target = 'https://zutify-pi.vercel.app' + window.location.pathname + window.location.search + window.location.hash;
    var redirected = false;
    var go = function () {
      if (redirected) return;
      redirected = true;
      window.location.replace(target);
    };
    if ('serviceWorker' in navigator) {
      window.setTimeout(go, 250);
      Promise.all([
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          return Promise.all(regs.map(function (r) { return r.unregister(); }));
        }),
        window.caches ? caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) { return caches.delete(k); }));
        }) : Promise.resolve()
      ]).then(go, go);
    } else {
      go();
    }
    return;
  }

  // Mulai permintaan bootstrap lebih awal secara paralel saat belum ada sesi
  // tersimpan agar LCP layar login di jaringan seluler jauh lebih cepat.
  try {
    if (navigator.onLine !== false && window.fetch && !localStorage.getItem('rikimusicfy-auth-session')) {
      // A failed early request must never surface as an unhandled rejection;
      // the client falls back to a normal request when this one is missing.
      window.__rmBootFetch = window.fetch('/api/auth/bootstrap', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' }
      }).then(function (response) { return response; }, function () { return null; });
    }
  } catch (_e) {                                         }

  // Sembunyikan skeleton begitu React menempelkan kontennya. Animasi opacity
  // pada skeleton di index.html hanya memakai compositor (bukan layout).
  var boot = document.getElementById('boot');
  if (!boot) return;
  var done = false;
  var hide = function () {
    if (!done && document.getElementById('root').children.length) {
      done = true;
      boot.classList.add('is-ready');
      observer.disconnect();
      window.setTimeout(function () { boot.remove(); }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
    }
  };
  var observer = new MutationObserver(hide);
  observer.observe(document.getElementById('root'), { childList: true });
  window.setTimeout(function () { if (!done) { done = true; boot.remove(); } }, 6000);
})();
