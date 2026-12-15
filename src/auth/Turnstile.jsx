import { useEffect, useRef, useState } from 'react';

let loading;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;script.defer = true;
    script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error('Kotak verifikasi belum muncul. Silakan coba lagi.'));
    script.onerror = () => { script.remove();reject(new Error('Kotak verifikasi belum bisa dimuat. Periksa internet atau matikan pemblokir iklan di halaman ini.')); };
    document.head.appendChild(script);
  }).catch(error => { loading = null;throw error; });
  return loading;
}

export default function Turnstile({ siteKey, generation, onToken, disabled }) {
  const container = useRef(null), callbacks = useRef(onToken);
  callbacks.current = onToken;
  const [error, setError] = useState(''), [retry, setRetry] = useState(0);
  useEffect(() => {
    callbacks.current('');setError('');
    if (!siteKey || disabled) return undefined;
    let active = true, id;
    loadTurnstile().then(widget => {
      if (!active || !container.current) return;
      container.current.replaceChildren();
      id = widget.render(container.current, {
        sitekey: siteKey, action: 'login', theme: 'light', language: 'id',
        size: container.current.clientWidth > 0 && container.current.clientWidth < 300 ? 'compact' : 'flexible',
        callback: token => { if (active) { setError('');callbacks.current(token); } },
        'expired-callback': () => { if (active) { callbacks.current('');setError('Verifikasi sudah kedaluwarsa. Silakan ulangi.'); } },
        'error-callback': code => {
          if (!active) return;
          callbacks.current('');
          const host = typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : 'ini';
          setError(String(code || '').startsWith('1102')
            ? `Domain ${host} belum ditambahkan di pengaturan Cloudflare Turnstile (Hostname Management). Tambahkan domain tersebut di Cloudflare lalu ketuk Ulangi verifikasi.`
            : 'Verifikasi belum berhasil. Periksa koneksi internetmu lalu coba lagi.');
        },
        'timeout-callback': () => { if (active) { callbacks.current('');setError('Verifikasi memakan waktu terlalu lama. Silakan coba lagi.'); } },
      });
    }).catch(error => { if (active) setError(error.message); });
    return () => { active = false;if (id !== undefined) { try { window.turnstile?.remove(id); } catch {                       } } };
  }, [siteKey, generation, retry, disabled]);
  return <div className="auth-verification">
    <div ref={container} className="auth-verification__widget" aria-label="Verifikasi bukan robot" />
    {(!siteKey || disabled) && <div className="auth-verification__pending">Menyiapkan kotak verifikasi…</div>}
    {error && <div className="auth-verification__error" role="status"><span>{error}</span><button type="button" onClick={() => setRetry(value => value + 1)}>Ulangi verifikasi</button></div>}
  </div>;
}
