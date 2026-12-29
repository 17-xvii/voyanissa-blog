// 603 骨骼轻量水下弹簧物理与呼吸微动态驱动
// 驱动：上半身自然呼吸、头部克制跟随、长发主链、多层裙摆、鱼鳍水翼、耳坠、珍珠链与飘带
// 静态冗余骨骼仍保持冻结，保证高帧率与零穿模

const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function collectChain(boneMap, names) {
  const out = [];
  for (const name of names) {
    const bone = boneMap.get(name);
    if (bone) out.push(bone);
  }
  return out;
}

function numberedNames(prefix, from, to) {
  const list = [];
  for (let i = from; i <= to; i++) list.push(prefix + i);
  return list;
}

export function createCharacterPhysics(actor) {
  const { boneMap, restRot } = actor;
  const activeBones = new Set();

  function track(bone) {
    if (!bone) return null;
    activeBones.add(bone);
    const rest = restRot.get(bone.name) || { x: bone.rotation.x, y: bone.rotation.y, z: bone.rotation.z };
    return { bone, rest };
  }

  function makeChain(names, opts) {
    const nodes = collectChain(boneMap, names).map(track).filter(Boolean);
    if (!nodes.length) return null;
    return { nodes, ...opts };
  }

  // 1) 长发主链与侧发链（水下轻盈漂浮 + 转身延迟甩动）
  const hairChains = [
    makeChain(numberedNames('左f_', 1, 24),  { side: 1,  phase: 0.2,  ampX: 1.55, ampZ: 1.85, drag: 1.0,  rootSkip: 1 }),
    makeChain(numberedNames('右f_', 1, 24),  { side: -1, phase: 1.5,  ampX: 1.55, ampZ: 1.85, drag: 1.0,  rootSkip: 1 }),
    makeChain(numberedNames('左f1_', 1, 12), { side: 1,  phase: 2.3,  ampX: 1.65, ampZ: 2.00, drag: 1.15, rootSkip: 0 }),
    makeChain(numberedNames('右f1_', 1, 12), { side: -1, phase: 3.6,  ampX: 1.65, ampZ: 2.00, drag: 1.15, rootSkip: 0 }),
    makeChain(numberedNames('左f2_', 1, 12), { side: 1,  phase: 0.9,  ampX: 1.50, ampZ: 1.75, drag: 1.05, rootSkip: 0 }),
    makeChain(numberedNames('右f2_', 1, 12), { side: -1, phase: 2.7,  ampX: 1.50, ampZ: 1.75, drag: 1.05, rootSkip: 0 }),
    makeChain(numberedNames('左f3_', 1, 15), { side: 1,  phase: 4.1,  ampX: 1.45, ampZ: 1.65, drag: 0.95, rootSkip: 1 }),
    makeChain(numberedNames('右f3_', 1, 15), { side: -1, phase: 5.2,  ampX: 1.45, ampZ: 1.65, drag: 0.95, rootSkip: 1 }),
    makeChain(numberedNames('左f4_', 1, 17), { side: 1,  phase: 1.9,  ampX: 1.40, ampZ: 1.60, drag: 0.90, rootSkip: 1 }),
    makeChain(numberedNames('右f4_', 1, 17), { side: -1, phase: 3.1,  ampX: 1.40, ampZ: 1.60, drag: 0.90, rootSkip: 1 }),
    makeChain(['Bone_HairE01_R', 'Bone_HairE02_R', 'Bone_HairE03_R', 'Bone_HairE04_R'], { side: -1, phase: 0.7, ampX: 1.3, ampZ: 1.6, drag: 0.7, rootSkip: 0 }),
    makeChain(['Bone_HairG01_L', 'Bone_HairG02_L'], { side: 1, phase: 2.1, ampX: 1.2, ampZ: 1.5, drag: 0.65, rootSkip: 0 }),
  ].filter(Boolean);

  // 短鬓角/刘海细微浮动（非常克制，不穿脸颊）
  const bangNodes = [
    'Bone_HairA01_L', 'Bone_HairB01_R', 'Bone_HairC01_R',
    'Bone_HairD01_R', 'Bone_HairF01_L',
  ].map((n, idx) => {
    const item = track(boneMap.get(n));
    return item ? { ...item, phase: idx * 1.17 } : null;
  }).filter(Boolean);

  // 2) 鱼鳍水翼 + 耳坠 + 脑后珍珠链 + 胸前丝带与吊坠
  const plumes = [
    { item: track(boneMap.get('Bone_PlumeA01_L')), side: 1, phase: 0.0 },
    { item: track(boneMap.get('Bone_PlumeA01_R')), side: -1, phase: 0.45 },
  ].filter((p) => p.item);

  const ornaments = [
    { item: track(boneMap.get('Bone_EarPendantA01_L')), ampX: 2.8, ampZ: 3.8, phase: 0.5, drag: 1.4 },
    { item: track(boneMap.get('Bone_ChainA01_L')),      ampX: 1.8, ampZ: 2.4, phase: 1.2, drag: 1.0 },
    { item: track(boneMap.get('Bone_ChainB01_R')),      ampX: 1.8, ampZ: 2.4, phase: 2.1, drag: 1.0 },
    { item: track(boneMap.get('Bone_ChainB03_M')),      ampX: 2.2, ampZ: 2.8, phase: 2.6, drag: 1.2 },
    { item: track(boneMap.get('Bone_RibbonB01_L')),     ampX: 2.2, ampZ: 2.2, phase: 0.8, drag: 1.1 },
    { item: track(boneMap.get('Bone_RibbonB02_L')),     ampX: 3.0, ampZ: 3.0, phase: 1.3, drag: 1.3 },
    { item: track(boneMap.get('Bone_RibbonB01_R')),     ampX: 2.2, ampZ: 2.2, phase: 1.7, drag: 1.1 },
    { item: track(boneMap.get('Bone_RibbonB02_R')),     ampX: 3.0, ampZ: 3.0, phase: 2.2, drag: 1.3 },
    { item: track(boneMap.get('Bone_PendantA01_M')),    ampX: 1.8, ampZ: 2.4, phase: 0.3, drag: 1.2 },
    { item: track(boneMap.get('Bone_PendantA02_M')),    ampX: 2.5, ampZ: 3.2, phase: 0.9, drag: 1.4 },
    { item: track(boneMap.get('Bone_PendantB01_L')),    ampX: 3.2, ampZ: 3.6, phase: 1.9, drag: 1.5 },
    { item: track(boneMap.get('Bone_PendantC01_R')),    ampX: 3.2, ampZ: 3.6, phase: 2.9, drag: 1.5 },
    { item: track(boneMap.get('Bone_VisionA01_M')),     ampX: 1.0, ampZ: 1.4, phase: 0.6, drag: 0.6 },
  ].filter((o) => o.item);

  // 3) 长裙飘带与外层裙摆（仅轻柔向外漂动，防穿腿）
  const skirtChains = [
    makeChain(numberedNames('左qd_', 1, 25),  { side: 1,  phase: 0.5, ampX: 1.15, ampZ: 1.35, drag: 0.95, outward: 0.6 }),
    makeChain(numberedNames('右qd_', 1, 25),  { side: -1, phase: 1.8, ampX: 1.15, ampZ: 1.35, drag: 0.95, outward: 0.6 }),
    makeChain(numberedNames('左qd1_', 1, 17), { side: 1,  phase: 2.6, ampX: 0.95, ampZ: 1.10, drag: 0.80, outward: 0.45 }),
    makeChain(numberedNames('右qd1_', 1, 17), { side: -1, phase: 3.9, ampX: 0.95, ampZ: 1.10, drag: 0.80, outward: 0.45 }),
  ].filter(Boolean);

  // 裙网外缘几条主骨列（只做极轻柔微浮，避免裙面穿插大腿）
  for (let col = 1; col <= 14; col++) {
    const colNames = [];
    for (let row = 0; row <= 12; row++) {
      const name = `q_${row}_${col}`;
      if (boneMap.has(name)) colNames.push(name);
    }
    if (colNames.length >= 4) {
      const side = col <= 7 ? 1 : -1;
      const chain = makeChain(colNames, {
        side,
        phase: col * 0.48,
        ampX: 0.65,
        ampZ: 0.72,
        drag: 0.65,
        outward: 0.32,
        isSkirtGrid: true,
      });
      if (chain) skirtChains.push(chain);
    }
  }

  // 4) 躯干呼吸与头部/颈部柔和跟随骨骼
  const spine = {
    upper:  track(boneMap.get('上半身')),
    upper1: track(boneMap.get('上半身1')),
    upper2: track(boneMap.get('上半身2')),
    neck:   track(boneMap.get('首')),
    head:   track(boneMap.get('頭')),
    shL:    track(boneMap.get('左肩')),
    shR:    track(boneMap.get('右肩')),
  };

  // 二阶弹簧状态：追踪转身惯性与水平轻风
  let lastTurn = 0;
  let hasLastTurn = false;
  let sway = 0, swayVel = 0;
  let lift = 0, liftVel = 0;
  let headYaw = 0, headPitch = 0, headRoll = 0;

  function stepSpring(dt, turn, pointerX, pointerY) {
    if (!hasLastTurn) { lastTurn = turn; hasLastTurn = true; }
    const dTurn = turn - lastTurn;
    lastTurn = turn;
    // 转身角速度转化为发裙惯性推力（有上限，避免快拖滚动条时甩穿模）
    const angularVel = clamp(dTurn / Math.max(dt, 1e-3), -6.5, 6.5);
    const targetSway = clamp(-angularVel * 0.28 + pointerX * 0.10, -1.35, 1.35);
    const targetLift = clamp(Math.abs(angularVel) * 0.22, 0, 0.95);

    // 欠阻尼弹簧：松手后长发与裙摆会如在水中般轻柔回荡两次再归于舒缓
    const k = 16.0, damp = 5.4;
    swayVel += ((targetSway - sway) * k - swayVel * damp) * dt;
    sway += swayVel * dt;

    liftVel += ((targetLift - lift) * 14.0 - liftVel * 5.8) * dt;
    lift += liftVel * dt;

    // 头部极克制跟随指针（仅在正面区间生效，背面不拧头）
    const frontFactor = Math.max(0, Math.cos(turn));
    const wantYaw = clamp(pointerX * 5.2 * frontFactor, -5.5, 5.5);
    const wantPitch = clamp(-pointerY * 3.4 * frontFactor, -3.5, 3.5);
    const wantRoll = clamp(-pointerX * 2.1 * frontFactor, -2.5, 2.5);
    const hk = Math.min(1, dt * 4.5);
    headYaw += (wantYaw - headYaw) * hk;
    headPitch += (wantPitch - headPitch) * hk;
    headRoll += (wantRoll - headRoll) * hk;
  }

  function applyChain(chain, time, intensity) {
    const nodes = chain.nodes;
    const len = nodes.length;
    const skip = chain.rootSkip || 0;
    for (let i = skip; i < len; i++) {
      const u = (i - skip + 1) / Math.max(1, len - skip);
      // 根部稳重、中尾段柔顺舒展
      const weight = (0.28 + 0.72 * Math.pow(u, 0.85)) * intensity;
      // 沿发丝/裙带传递的缓慢水波相位延迟
      const wave1 = Math.sin(time * 1.35 - u * 2.8 + chain.phase);
      const wave2 = Math.sin(time * 0.78 - u * 1.9 + chain.phase * 1.7) * 0.45;
      const wave = wave1 + wave2;

      const rotZ = (wave * chain.ampZ + sway * 5.4 * chain.drag) * weight * RAD;
      const outwardBias = (chain.outward || 0) * (0.4 + 0.6 * lift);
      const rotX = ((Math.cos(time * 1.05 - u * 2.4 + chain.phase) * chain.ampX + lift * 2.6 * chain.drag) + outwardBias) * weight * RAD;

      const { bone, rest } = nodes[i];
      bone.rotation.set(rest.x + rotX, rest.y, rest.z + rotZ);
      bone.updateMatrix();
    }
  }

  function update({ dt, time, turn, pointerX, pointerY, poseHeadBias = null, fullPhysics = true }) {
    stepSpring(dt, turn, pointerX, pointerY);

    // 1) 真实上半身呼吸起伏与头颈微倾（自然灵动，不僵直）
    const br1 = Math.sin(time * 1.45);
    const br2 = Math.sin(time * 0.68 + 1.2);
    const bias = poseHeadBias || { x: 0, y: 0, z: 0 };

    if (spine.upper) {
      const { bone, rest } = spine.upper;
      bone.rotation.set(rest.x + br1 * 0.75 * RAD, rest.y + br2 * 0.55 * RAD, rest.z + br2 * 0.45 * RAD);
      bone.updateMatrix();
    }
    if (spine.upper1) {
      const { bone, rest } = spine.upper1;
      bone.rotation.set(rest.x + br1 * 0.85 * RAD, rest.y, rest.z);
      bone.updateMatrix();
    }
    if (spine.upper2) {
      const { bone, rest } = spine.upper2;
      bone.rotation.set(rest.x + br1 * 1.05 * RAD, rest.y + br2 * 0.45 * RAD, rest.z - br2 * 0.4 * RAD);
      bone.updateMatrix();
    }
    if (spine.shL) {
      const { bone, rest } = spine.shL;
      bone.rotation.set(rest.x, rest.y, rest.z - (0.6 + br1 * 0.75) * RAD);
      bone.updateMatrix();
    }
    if (spine.shR) {
      const { bone, rest } = spine.shR;
      bone.rotation.set(rest.x, rest.y, rest.z + (0.6 + br1 * 0.75) * RAD);
      bone.updateMatrix();
    }
    if (spine.neck) {
      const { bone, rest } = spine.neck;
      bone.rotation.set(
        rest.x + (headPitch * 0.38 - br1 * 0.45 + (bias.x || 0) * 0.35) * RAD,
        rest.y + (headYaw * 0.38 + (bias.y || 0) * 0.35) * RAD,
        rest.z + (headRoll * 0.40 + (bias.z || 0) * 0.35) * RAD
      );
      bone.updateMatrix();
    }
    if (spine.head) {
      const { bone, rest } = spine.head;
      bone.rotation.set(
        rest.x + (headPitch * 0.62 - br1 * 0.55 + (bias.x || 0) * 0.65) * RAD,
        rest.y + (headYaw * 0.62 + (bias.y || 0) * 0.65) * RAD,
        rest.z + (headRoll * 0.60 + br2 * 0.8 + (bias.z || 0) * 0.65) * RAD
      );
      bone.updateMatrix();
    }

    // 2) 鱼鳍水翼柔和扇动（像浅海精灵呼吸）
    for (const p of plumes) {
      const flap = Math.sin(time * 1.65 + p.phase) * 2.6 + sway * 3.0;
      const { bone, rest } = p.item;
      bone.rotation.set(rest.x + Math.cos(time * 1.1 + p.phase) * 0.9 * RAD, rest.y + flap * p.side * RAD, rest.z + flap * 0.45 * p.side * RAD);
      bone.updateMatrix();
    }

    // 3) 耳坠、脑后珍珠链、胸前丝带、袖口挂饰
    for (const o of ornaments) {
      const w1 = Math.sin(time * 1.75 + o.phase);
      const w2 = Math.cos(time * 1.25 + o.phase * 1.3);
      const { bone, rest } = o.item;
      bone.rotation.set(
        rest.x + (w2 * o.ampX + lift * 2.2 * o.drag) * RAD,
        rest.y,
        rest.z + (w1 * o.ampZ + sway * 4.5 * o.drag) * RAD
      );
      bone.updateMatrix();
    }

    // 4) 刘海鬓角极细微拂动
    for (const b of bangNodes) {
      const w = Math.sin(time * 1.55 + b.phase);
      b.bone.rotation.set(b.rest.x + w * 0.55 * RAD, b.rest.y, b.rest.z + (w * 0.75 + sway * 1.2) * RAD);
      b.bone.updateMatrix();
    }

    // 5) 长发物理链（移动端/低画质仅跑强度缩减版主束，桌面端跑全套发裙物理）
    const hairInt = fullPhysics ? 1.0 : 0.72;
    for (let i = 0; i < hairChains.length; i++) {
      if (!fullPhysics && i >= 4) break;
      applyChain(hairChains[i], time, hairInt);
    }

    if (fullPhysics) {
      for (const sc of skirtChains) {
        applyChain(sc, time, sc.isSkirtGrid ? 0.62 : 0.85);
      }
    }
  }

  function getActiveBoneNames() {
    return Array.from(activeBones, (b) => b.name);
  }

  return { update, getActiveBoneNames };
}
