// Synthesised sound: every noise in Lanterndeep is made with WebAudio
// oscillators and filtered noise in code. No audio files, no network.

export function createLanternAudio() {
  let ctx = null, muted = false;
  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === "suspended") ctx.resume();
    return ctx;
  }
  function tone(freq, seconds, type = "sine", gain = 0.12, slideTo = null, delay = 0) {
    if (muted || !ensureContext()) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + seconds);
    amp.gain.setValueAtTime(gain, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + seconds + 0.02);
  }
  function noiseBurst(seconds, gain = 0.05, delay = 0) {
    if (muted || !ensureContext()) return;
    const t0 = ctx.currentTime + delay;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const filter = ctx.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 700;
    const amp = ctx.createGain(); amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(ctx.destination);
    src.start(t0);
  }
  return {
    unlock: ensureContext,
    toggleMute() { muted = !muted; return muted; },
    get muted() { return muted; },
    step() { noiseBurst(0.05, 0.025); },
    bump() { tone(110, 0.09, "triangle", 0.1, 70); },
    locked() { tone(220, 0.12, "square", 0.05); tone(185, 0.16, "square", 0.05, null, 0.1); },
    oil() { tone(520, 0.18, "sine", 0.12, 880); },
    fragment() { tone(784, 0.16, "triangle", 0.12); tone(1175, 0.24, "triangle", 0.1, null, 0.09); },
    key() { tone(988, 0.14, "triangle", 0.13); tone(1319, 0.22, "triangle", 0.12, null, 0.1); tone(1760, 0.3, "sine", 0.08, null, 0.2); },
    hint() { tone(440, 0.2, "sine", 0.08, 660); },
    ghostFinishes() { tone(660, 0.5, "sine", 0.09, 330); },
    win() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.34, "triangle", 0.13, null, i * 0.11)); },
  };
}
