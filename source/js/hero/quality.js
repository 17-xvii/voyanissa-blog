// 设备画质分档与像素预算：桌面高分屏(2K/4K)优先保障原生满清锐度，严禁亚分辨率发糊
export function createHeroQuality({ devicePixelRatio = 1, compact = false } = {}) {
  const maxRatio = compact ? 1.5 : 2.0;
  // 桌面端放宽至 850 万像素预算，确保 2560x1440 / 4K 屏以完整原生分辨率渲染，绝不拉伸发糊
  const pixelBudget = compact ? 1400000 : 8500000;
  let width = 1, height = 1, scale = 1, ratio = 1;
  let samples = 0, slow = 0, total = 0, reductions = 0;

  function resize(w, h) {
    width = Math.max(1, w); height = Math.max(1, h);
    const base = Math.min(devicePixelRatio, maxRatio, Math.sqrt(pixelBudget / (width * height)));
    // 桌面端最低保底 1.0x 原生像素（若屏幕本身 DPR >= 1），彻底杜绝 0.75x 亚分辨率糊屏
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
    // 原神实机风格默认采用原生硬件 MSAA 直出（关闭全屏离屏模糊 Bloom，保证刀锋级清晰度）
    get bloom() { return false; },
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
          bloom: false,
          outline: reductions < 2,
          fullPhysics: !compact && reductions < 1,
          atmosphere: reductions < 2,
        },
      };
    },
  };
}
