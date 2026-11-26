/**
 * Synthesizes crisp mechanical brass clicks and subtle warm radio tuning sweeps
 * entirely via Web Audio API so zero external sound files or CORS requests are needed.
 */

let foleyCtx: AudioContext | null = null;

const getFoleyContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!foleyCtx) {
    foleyCtx = new AudioCtx();
  }
  if (foleyCtx.state === 'suspended') {
    void foleyCtx.resume();
  }
  return foleyCtx;
};

export const playMechanicalSwitchClick = (volumeScale = 0.65): void => {
  try {
    const ctx = getFoleyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.045);

    const level = Math.max(0.03, Math.min(0.24, volumeScale * 0.2));
    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  } catch {
    // Silently ignore if browser blocks audio before user gesture
  }
};

export const playRotaryDetentTick = (volumeScale = 0.6): void => {
  try {
    const ctx = getFoleyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.025);

    const level = Math.max(0.02, Math.min(0.14, volumeScale * 0.12));
    gain.gain.setValueAtTime(level, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  } catch {
    // Ignore audio context restriction before user gesture
  }
};

export const playTuningStaticBurst = (volumeScale = 0.5): void => {
  try {
    const ctx = getFoleyContext();
    if (!ctx) return;

    const durationSec = 0.24;
    const sampleCount = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < sampleCount; i += 1) {
      const envelope = Math.sin((i / sampleCount) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * envelope * 0.35;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(1450, ctx.currentTime);
    bandpass.Q.setValueAtTime(1.8, ctx.currentTime);

    const gain = ctx.createGain();
    const level = Math.max(0.02, Math.min(0.18, volumeScale * 0.14));
    gain.gain.setValueAtTime(level, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationSec);

    noise.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
  } catch {
    // Ignore audio context restriction before user gesture
  }
};
