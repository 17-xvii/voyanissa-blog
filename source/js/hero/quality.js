// 设备画质分档与像素预算：保持 2K/1080p 原生锐利不降采样，同时控住 4K/超宽屏 4x MSAA 核显开销
export function createHeroQuality({ devicePixelRatio = 1, compact = false } = {}) {
  const maxRatio = compact ? 1.5 : 2.0;
  const pixelBudget = compact ? 1400000 : 4800000;
  let width = 1, height = 1, scale = 1, ratio = 1;
  let samples = 0, slow = 0, total = 0, reductions = 0;

  function resize(w, h) {
    width = Math.max(1, w); height = Math.max(1, h);
    const base = Math.min(devicePixelRatio, maxRatio, Math.sqrt(pixelBudget / (width * height)));
    const floor = compact ? Math.min(devicePixelRatio, 0.9) : Math.min(devicePixelRatio, 1.0);
    ratio = Math.max(floor, base * scale);
    return ratio;
  }

  function sample(intervalMs, moving) {
    if (!moving || intervalMs > 100 || intervalMs < 8) {
      samples = slow = total = 0;
      return false;
    }
    samples++; total += intervalMs;
    if (intervalMs > 25) slow++;
    if (samples < 90) return false;
    const overloaded = total / samples > 23 && slow / samples > .35;
    samples = slow = total = 0;
    const minRatio = compact ? 0.9 : Math.min(devicePixelRatio, 1.0);
    if (!overloaded || reductions >= 2 || ratio <= minRatio + 0.01) return false;
    reductions++; scale *= .85;
    const previous = ratio;
    resize(width, height);
    return previous !== ratio;
  }

  return {
    resize, sample,
    get pixelRatio() { return ratio; },
    get compact() { return compact; },
    get motionBlurMax() { return 0; },
    get fullPhysics() { return !compact && reductions < 1; },
    get particles() { return reductions < 2; },
    snapshot() {
      return {
        profile: compact ? 'compact' : 'balanced',
        pixelRatio: ratio,
        reductions,
        activeFpsCap: 120,
        idleFpsCap: 60,
        fullPhysics: !compact && reductions < 1,
        particles: reductions < 2,
      };
    },
  };
}
