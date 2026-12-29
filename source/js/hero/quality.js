// 设备画质分档与像素预算：保证原神实机视觉特效（描边/Bloom/物理）与流畅帧率平衡
export function createHeroQuality({ devicePixelRatio = 1, compact = false } = {}) {
  const maxRatio = compact ? 1.25 : 1.5;
  const pixelBudget = compact ? 900000 : 2600000;
  let width = 1, height = 1, scale = 1, ratio = 1;
  let samples = 0, slow = 0, total = 0, reductions = 0;

  function resize(w, h) {
    width = Math.max(1, w); height = Math.max(1, h);
    const base = Math.min(devicePixelRatio, maxRatio, Math.sqrt(pixelBudget / (width * height)));
    ratio = Math.max(Math.min(devicePixelRatio, .75), base * scale);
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
    if (!overloaded || reductions >= 2 || ratio <= .8) return false;
    reductions++; scale *= .85;
    const previous = ratio;
    resize(width, height);
    return previous !== ratio;
  }

  return {
    resize, sample,
    get pixelRatio() { return ratio; },
    get compact() { return compact; },
    get motionBlurMax() { return 0; }, // 取消毁画质的 CSS 动态模糊，保持原神实机锐利度
    get bloom() { return !compact && reductions < 2; },
    get outline() { return reductions < 2; },
    get fullPhysics() { return !compact && reductions < 1; },
    get atmosphere() { return reductions < 2; },
    snapshot() {
      return {
        profile: compact ? 'compact' : 'balanced',
        pixelRatio: ratio,
        reductions,
        activeFpsCap: 60,
        idleFpsCap: 30,
        features: {
          bloom: !compact && reductions < 2,
          outline: reductions < 2,
          fullPhysics: !compact && reductions < 1,
          atmosphere: reductions < 2,
        },
      };
    },
  };
}
