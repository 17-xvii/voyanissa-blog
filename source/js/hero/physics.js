// 轻量隔节水下骨骼物理与自然躯干呼吸
// 原则：1) 回归旧版「眼珠盯鼠标、头颈稳住不动」的构图与限位，不转动 neck/head
//       2) 长发链与外飘长带按 step=2 隔节驱动（活跃骨减半约 110 根，子骨随父矩阵平滑连动）
//       3) 贴身 q_* 双层裙网骨 100% 不碰，杜绝穿插；每根动骨显式 updateMatrix() 免重复 compose

const RAD = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function numberedNames(prefix, from, to, step = 1) {
  const list = [];
  for (let i = from; i <= to; i += step) list.push(prefix + i);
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
    const nodes = names.map((n) => track(boneMap.get(n))).filter(Boolean);
    if (!nodes.length) return null;
    return { nodes, ...opts };
  }

  // 1) 长发主链与侧发链（step=2 隔节驱动，幅度按节距补偿至等量柔顺摆幅）
  const hairChains = [
    makeChain(numberedNames('左f_', 2, 24, 2),  { phase: 0.2, ampX: 2.15, ampZ: 2.45, drag: 1.45, rootSkip: 0 }),
    makeChain(numberedNames('右f_', 2, 24, 2),  { phase: 1.5, ampX: 2.15, ampZ: 2.45, drag: 1.45, rootSkip: 0 }),
    makeChain(numberedNames('左f1_', 1, 12, 2), { phase: 2.3, ampX: 2.25, ampZ: 2.55, drag: 1.55, rootSkip: 0 }),
    makeChain(numberedNames('右f1_', 1, 12, 2), { phase: 3.6, ampX: 2.25, ampZ: 2.55, drag: 1.55, rootSkip: 0 }),
    makeChain(numberedNames('左f2_', 1, 12, 2), { phase: 0.9, ampX: 2.05, ampZ: 2.35, drag: 1.45, rootSkip: 0 }),
    makeChain(numberedNames('右f2_', 1, 12, 2), { phase: 2.7, ampX: 2.05, ampZ: 2.35, drag: 1.45, rootSkip: 0 }),
    makeChain(numberedNames('左f3_', 2, 15, 2), { phase: 4.1, ampX: 1.95, ampZ: 2.20, drag: 1.35, rootSkip: 0 }),
    makeChain(numberedNames('右f3_', 2, 15, 2), { phase: 5.2, ampX: 1.95, ampZ: 2.20, drag: 1.35, rootSkip: 0 }),
    makeChain(numberedNames('左f4_', 2, 17, 2), { phase: 1.9, ampX: 1.85, ampZ: 2.10, drag: 1.30, rootSkip: 0 }),
    makeChain(numberedNames('右f4_', 2, 17, 2), { phase: 3.1, ampX: 1.85, ampZ: 2.10, drag: 1.30, rootSkip: 0 }),
    makeChain(['Bone_HairE01_R', 'Bone_HairE03_R'], { phase: 0.7, ampX: 1.65, ampZ: 2.05, drag: 1.05, rootSkip: 0 }),
    makeChain(['Bone_HairG01_L'], { phase: 2.1, ampX: 1.45, ampZ: 1.75, drag: 0.90, rootSkip: 0 }),
  ].filter(Boolean);

  // 2) 外飘长带（左qd_*/右qd_* 隔节驱动；贴身的 q_* 双层裙网骨完全不动）
  const ribbonTails = [
    makeChain(numberedNames('左qd_', 2, 25, 2), { phase: 0.5, ampX: 0.95, ampZ: 1.12, drag: 0.85, rootSkip: 0 }),
    makeChain(numberedNames('右qd_', 2, 25, 2), { phase: 1.8, ampX: 0.95, ampZ: 1.12, drag: 0.85, rootSkip: 0 }),
  ].filter(Boolean);

  // 3) 鱼鳍水翼 + 耳坠 + 脑后珍珠链 + 丝带与吊坠
  const plumes = [
    { item: track(boneMap.get('Bone_PlumeA01_L')), side: 1, phase: 0.0 },
    { item: track(boneMap.get('Bone_PlumeA01_R')), side: -1, phase: 0.45 },
  ].filter((p) => p.item);

  const ornaments = [
    { item: track(boneMap.get('Bone_EarPendantA01_L')), ampX: 2.2, ampZ: 2.8, phase: 0.5, drag: 1.1 },
    { item: track(boneMap.get('Bone_ChainA01_L')),      ampX: 1.4, ampZ: 1.8, phase: 1.2, drag: 0.85 },
    { item: track(boneMap.get('Bone_ChainB01_R')),      ampX: 1.4, ampZ: 1.8, phase: 2.1, drag: 0.85 },
    { item: track(boneMap.get('Bone_ChainB03_M')),      ampX: 1.6, ampZ: 2.1, phase: 2.6, drag: 1.0 },
    { item: track(boneMap.get('Bone_RibbonB01_L')),     ampX: 1.6, ampZ: 1.6, phase: 0.8, drag: 0.9 },
    { item: track(boneMap.get('Bone_RibbonB02_L')),     ampX: 2.1, ampZ: 2.1, phase: 1.3, drag: 1.05 },
    { item: track(boneMap.get('Bone_RibbonB01_R')),     ampX: 1.6, ampZ: 1.6, phase: 1.7, drag: 0.9 },
    { item: track(boneMap.get('Bone_RibbonB02_R')),     ampX: 2.1, ampZ: 2.1, phase: 2.2, drag: 1.05 },
    { item: track(boneMap.get('Bone_PendantA01_M')),    ampX: 1.3, ampZ: 1.7, phase: 0.3, drag: 0.95 },
    { item: track(boneMap.get('Bone_PendantA02_M')),    ampX: 1.8, ampZ: 2.3, phase: 0.9, drag: 1.1 },
    { item: track(boneMap.get('Bone_PendantB01_L')),    ampX: 2.4, ampZ: 2.6, phase: 1.9, drag: 1.2 },
    { item: track(boneMap.get('Bone_PendantC01_R')),    ampX: 2.4, ampZ: 2.6, phase: 2.9, drag: 1.2 },
    { item: track(boneMap.get('Bone_VisionA01_M')),     ampX: 0.7, ampZ: 0.9, phase: 0.6, drag: 0.45 },
  ].filter((o) => o.item);

  // 4) 仅保留极轻躯干呼吸，不偏转头颈（回归旧版精准眼球追踪）
  const spine = {
    upper:  track(boneMap.get('上半身')),
    upper1: track(boneMap.get('上半身1')),
    upper2: track(boneMap.get('上半身2')),
    shL:    track(boneMap.get('左肩')),
    shR:    track(boneMap.get('右肩')),
  };

  let lastTurn = 0, hasLastTurn = false;
  let sway = 0, swayVel = 0;
  let lift = 0, liftVel = 0;

  function stepSpring(dt, turn, pointerX) {
    if (!hasLastTurn) { lastTurn = turn; hasLastTurn = true; }
    const dTurn = turn - lastTurn;
    lastTurn = turn;
    const angularVel = clamp(dTurn / Math.max(dt, 1e-3), -5.5, 5.5);
    const targetSway = clamp(-angularVel * 0.24 + pointerX * 0.08, -1.1, 1.1);
    const targetLift = clamp(Math.abs(angularVel) * 0.18, 0, 0.75);

    const k = 15.0, damp = 5.6;
    swayVel += ((targetSway - sway) * k - swayVel * damp) * dt;
    sway += swayVel * dt;

    liftVel += ((targetLift - lift) * 13.0 - liftVel * 6.0) * dt;
    lift += liftVel * dt;
  }

  function applyChain(chain, time, intensity) {
    const nodes = chain.nodes;
    const len = nodes.length;
    const skip = chain.rootSkip || 0;
    for (let i = skip; i < len; i++) {
      const u = (i - skip + 1) / Math.max(1, len - skip);
      const weight = (0.28 + 0.72 * Math.pow(u, 0.85)) * intensity;
      const wave = Math.sin(time * 1.25 - u * 2.6 + chain.phase)
        + Math.sin(time * 0.72 - u * 1.8 + chain.phase * 1.6) * 0.4;
      const rotZ = (wave * chain.ampZ + sway * 4.6 * chain.drag) * weight * RAD;
      const rotX = (Math.cos(time * 0.98 - u * 2.2 + chain.phase) * chain.ampX + lift * 2.0 * chain.drag) * weight * RAD;
      const { bone, rest } = nodes[i];
      bone.rotation.set(rest.x + rotX, rest.y, rest.z + rotZ);
      bone.updateMatrix();
    }
  }

  function update({ dt, time, turn, pointerX, fullPhysics = true }) {
    stepSpring(dt, turn, pointerX);

    const br1 = Math.sin(time * 1.38);
    const br2 = Math.sin(time * 0.64 + 1.1);

    if (spine.upper) {
      const { bone, rest } = spine.upper;
      bone.rotation.set(rest.x + br1 * 0.55 * RAD, rest.y + br2 * 0.38 * RAD, rest.z + br2 * 0.28 * RAD);
      bone.updateMatrix();
    }
    if (spine.upper1) {
      const { bone, rest } = spine.upper1;
      bone.rotation.set(rest.x + br1 * 0.65 * RAD, rest.y, rest.z);
      bone.updateMatrix();
    }
    if (spine.upper2) {
      const { bone, rest } = spine.upper2;
      bone.rotation.set(rest.x + br1 * 0.75 * RAD, rest.y + br2 * 0.32 * RAD, rest.z - br2 * 0.28 * RAD);
      bone.updateMatrix();
    }
    if (spine.shL) {
      const { bone, rest } = spine.shL;
      bone.rotation.set(rest.x, rest.y, rest.z - (0.45 + br1 * 0.55) * RAD);
      bone.updateMatrix();
    }
    if (spine.shR) {
      const { bone, rest } = spine.shR;
      bone.rotation.set(rest.x, rest.y, rest.z + (0.45 + br1 * 0.55) * RAD);
      bone.updateMatrix();
    }

    for (const p of plumes) {
      const flap = Math.sin(time * 1.55 + p.phase) * 2.1 + sway * 2.4;
      const { bone, rest } = p.item;
      bone.rotation.set(rest.x + Math.cos(time * 1.05 + p.phase) * 0.7 * RAD, rest.y + flap * p.side * RAD, rest.z + flap * 0.4 * p.side * RAD);
      bone.updateMatrix();
    }

    for (const o of ornaments) {
      const w1 = Math.sin(time * 1.65 + o.phase);
      const w2 = Math.cos(time * 1.18 + o.phase * 1.3);
      const { bone, rest } = o.item;
      bone.rotation.set(
        rest.x + (w2 * o.ampX + lift * 1.8 * o.drag) * RAD,
        rest.y,
        rest.z + (w1 * o.ampZ + sway * 3.8 * o.drag) * RAD
      );
      bone.updateMatrix();
    }

    const hairInt = fullPhysics ? 1.0 : 0.68;
    for (let i = 0; i < hairChains.length; i++) {
      if (!fullPhysics && i >= 4) break;
      applyChain(hairChains[i], time, hairInt);
    }

    if (fullPhysics) {
      for (const tail of ribbonTails) {
        applyChain(tail, time, 1.0);
      }
    }
  }

  function getActiveBoneNames() {
    return Array.from(activeBones, (b) => b.name);
  }

  return { update, getActiveBoneNames };
}
