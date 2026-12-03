// 폭발음 합성기. 브라운 노이즈를 저역 통과 필터로 깎아 내리고 낮은 사인파 충격음을 더한다.
// 무기가 클수록(반경의 로그 비율) 소리가 길고 낮아진다. 첫 클릭 때 AudioContext를 만든다.
const MAX_RADIUS = 2600;

export function createBlastAudio() {
  let context = null;
  let output = null;
  let noise = null;
  let muted = false;

  const ensure = () => {
    if (!context) {
      const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioContextClass) return null;
      context = new AudioContextClass();
      output = context.createDynamicsCompressor();
      output.connect(context.destination);
    }
    if (context.state === "suspended") context.resume();
    return context;
  };

  const noiseBuffer = () => {
    if (noise) return noise;
    const length = context.sampleRate * 4;
    noise = context.createBuffer(1, length, context.sampleRate);
    const data = noise.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < length; i += 1) {
      brown = (brown + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = brown * 3.5;
    }
    return noise;
  };

  return {
    prime() {
      if (!muted) ensure();
    },
    play(weapon) {
      if (muted || !ensure()) return;
      const scale = Math.log10(weapon.blastRadius) / Math.log10(MAX_RADIUS);
      const duration = 0.6 + scale * 5;
      const start = context.currentTime;
      const source = context.createBufferSource();
      source.buffer = noiseBuffer();
      const filter = context.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1800 - scale * 1200, start);
      filter.frequency.exponentialRampToValueAtTime(60, start + duration);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.5 + scale * 0.5, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      source.connect(filter).connect(gain).connect(output);
      source.start(start);
      source.stop(start + duration + 0.1);
      const thump = context.createOscillator();
      thump.frequency.setValueAtTime(90 - scale * 40, start);
      thump.frequency.exponentialRampToValueAtTime(25, start + 0.4 + scale);
      const thumpGain = context.createGain();
      thumpGain.gain.setValueAtTime(0.8, start);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.5 + scale * 1.5);
      thump.connect(thumpGain).connect(output);
      thump.start(start);
      thump.stop(start + 2 + scale * 1.5);
    },
    setMuted(value) {
      muted = value;
    },
    close() {
      context?.close();
      context = null;
      output = null;
      noise = null;
    },
  };
}
