import { getApi } from './api.js';
import { waitForPlayIntent } from './playback.js';

// A 429 applies to the service/IP, not just the selected song. Remember the
// server's cooldown across selections so skipping tracks cannot spam retries.
export function createAudioSourceResolver({ request = getApi, now = Date.now, timeoutMs = 23000, defaultCooldownMs = 6000, maxCooldownMs = 60000 } = {}) {
  let cooldownUntil = 0, cooldownError = null;
  return async function resolveSource(params, { signal, onWait } = {}) {
    let retries = 0;
    for (;;) {
      if (signal?.aborted) throw new DOMException('Selection superseded', 'AbortError');
      const wait = cooldownUntil - now();
      if (wait > 0) {
        // Never retry earlier than the service instructed. If the cooldown
        // is unusually long, show the error instead of an endless spinner.
        if (wait > maxCooldownMs) throw cooldownError;
        onWait?.(Math.ceil(wait / 1000));
        await waitForPlayIntent(signal, wait);
        continue;
      }
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) controller.abort();
      const timer = setTimeout(cancel, timeoutMs);
      try {
        return await request('ytplay', params, { signal: controller.signal });
      } catch (error) {
        if (signal?.aborted) throw new DOMException('Selection superseded', 'AbortError');
        if (error?.status !== 429) throw error;
        // Use server Retry-After when supplied, otherwise apply a conservative
        // fallback for third-party provider throttling. A bounded single retry
        // avoids a retry storm and leaves a useful error if the provider fails.
        const seconds = Number(error.retryAfter);
        const delay = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : defaultCooldownMs;
        cooldownError = error;
        cooldownUntil = Math.max(cooldownUntil, now() + Math.min(24 * 60 * 60 * 1000, Math.max(1000, delay)));
        if (delay > maxCooldownMs || retries++ >= 1) throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
      }
    }
  };
}
export const resolveAudioApi = createAudioSourceResolver();
