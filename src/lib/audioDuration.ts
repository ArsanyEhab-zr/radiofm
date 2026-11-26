/**
 * Attempts to read audio duration automatically in the background from MP3 metadata
 * so church admins never need to calculate or enter durations in seconds.
 */
export const detectAudioDurationSeconds = (
  audioUrl: string,
  fallbackSeconds = 180
): Promise<number> => {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined' || !audioUrl.trim()) {
      resolve(fallbackSeconds);
      return;
    }

    const probe = new Audio();
    probe.preload = 'metadata';

    let settled = false;
    const finish = (seconds: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      probe.removeEventListener('loadedmetadata', onLoaded);
      probe.removeEventListener('error', onError);
      probe.src = '';
      resolve(seconds);
    };

    const onLoaded = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 5) {
        finish(Math.round(probe.duration));
      } else {
        finish(fallbackSeconds);
      }
    };

    const onError = () => finish(fallbackSeconds);

    const timer = window.setTimeout(() => finish(fallbackSeconds), 4500);
    probe.addEventListener('loadedmetadata', onLoaded, { once: true });
    probe.addEventListener('error', onError, { once: true });
    probe.src = audioUrl.trim();
  });
};
