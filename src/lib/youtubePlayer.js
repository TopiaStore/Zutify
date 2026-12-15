let pending;

// Load the official IFrame API once, and only after the user chooses Video.
export function loadYouTubePlayer() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    let settled = false;
    const previous = window.onYouTubeIframeAPIReady;
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api'; script.async = true;
    const finish = (error) => {
      if (settled) return;
      settled = true; window.clearTimeout(timer);
      if (window.onYouTubeIframeAPIReady === ready) window.onYouTubeIframeAPIReady = previous;
      script.onerror = null;
      if (error) { pending = null; script.remove(); reject(error); } else resolve(window.YT);
    };
    const ready = () => {
      try { previous?.(); } catch {                                             }
      if (window.YT?.Player) finish(); else finish(new Error('Pemutar video belum tersedia.'));
    };
    const timer = window.setTimeout(() => finish(new Error('Pemutar video tidak merespons.')), 15000);
    window.onYouTubeIframeAPIReady = ready;
    script.onerror = () => finish(new Error('Pemutar video gagal dimuat.'));
    document.head.appendChild(script);
  });
  return pending;
}
