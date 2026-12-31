import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createCharacterAnimator } from './hero/character.js';
import { createHeroQuality } from './hero/quality.js';
import { createCameraTrack } from './hero/camera.js';
import { createPmxMaterials } from './hero/materials.js';
import { createCharacterPhysics } from './hero/physics.js';
import { createHeroInspect } from './hero/inspect.js';
import { IDLE, KEYS } from './hero/config.js';

const stage = document.querySelector('.hero-sticky');
const canvas = document.querySelector('.hero-canvas');
const scroller = document.querySelector('.hero-scroll');
const panels = Array.from(document.querySelectorAll('.hero-panel'));
const hint = document.querySelector('.hero-hint');
const fxBlur = document.querySelector('.hero-fx-blur');

/* 浅海流光参数：保持与 .hero-flow 的亮度阶梯，滚出淡出时接缝自然 */
const FLOW_GLOW = 0x9ceaff;
const FLOW_AMOUNT = 1.2;
const DARK_BG = 0.30;
const DARK_FLOW = 0.70;

/* 六幕资料卡中心点与渐隐窗口（完整保留原有六幕节奏与全部文案） */
const PANEL_CENTERS = [0.02, 0.20, 0.40, 0.60, 0.80, 0.97];
const PANEL_SOLID = 0.07;
const PANEL_SPAN = 0.115;

function shadeAt(a, b, t) {
  return (a.shade || 0) + ((b.shade || 0) - (a.shade || 0)) * t;
}

const deg = THREE.MathUtils.degToRad;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const sstep = (e0, e1, v) => {
  const t = clamp((v - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/* 原始无损 沃雅妮莎.pmx 双网格减负重建高精度 GLB（无量化、2048² 主贴图 + 无损 PNG 脸/眼 + 24 合并材质 + 5 必要面部 Morph） */
const MODEL_DEFS = [{ id: 'stand', url: '/assets/model.glb?v=pmx-hq2' }];
const ACTORS = {};
const actorList = [];
const compactDevice = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
const quality = createHeroQuality({ devicePixelRatio: window.devicePixelRatio || 1, compact: compactDevice });
const nextBg = new THREE.Color();
let frameRequest = 0, renderingStopped = false, lastRendered = 0;
let scrollTop = 0, scrollSpan = 1;

let renderer, scene, camera, shadowPlane, skyMat;
let pmxMats = null, particles = null, inspect = null, inspectBtn = null, inspectTip = null;
let headBone = null;
let box = new THREE.Box3(), size = new THREE.Vector3(), center = new THREE.Vector3();
const _faceOffset = new THREE.Vector3(0, 0.641, 0.884);
const _faceCenter = new THREE.Vector3(0, 2.0463, 0.1179);
const _faceRight = new THREE.Vector3(1, 0, 0);
const _faceUp = new THREE.Vector3(0, 1, 0);
const _faceForward = new THREE.Vector3(0, 0, 1);
const _faceBasis = { center: _faceCenter, right: _faceRight, up: _faceUp, forward: _faceForward };
const _eyeCamDir = new THREE.Vector3();
let lastBaseShot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: KEYS[0].cam.fov };
let lastBtnHidden = null;
const cameraTrack = createCameraTrack({ THREE, box, size, center });
let bgColor = new THREE.Color(KEYS[0].bg), targetBg = new THREE.Color(KEYS[0].bg);
let bgTop = new THREE.Color(KEYS[0].bg), bgBot = new THREE.Color(KEYS[0].bg2);
let targetBgTop = new THREE.Color(KEYS[0].bg), targetBgBot = new THREE.Color(KEYS[0].bg2);
let progress = 0, target = 0, ready = false, frozen = null;
let mouse = { x: 0, y: 0 }, mouseSmooth = { x: 0, y: 0 };
let eyeSmooth = { x: 0, y: 0 };
let lastShade = -1;
let currentTurn = 0, currentCloseup = 0;
const camBase = new THREE.Vector3();
const MIN_FRAME_MS = 7.5;

/* 惯性滚动（Lenis） */
const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let lenis = null;
function initSmoothScroll() {
  if (!reduced && typeof window.Lenis === 'function') {
    lenis = new window.Lenis({
      lerp: 0.1,
      wheelMultiplier: 1,
      touchMultiplier: 1.6,
      smoothWheel: true,
      autoRaf: false,
    });
  }
}

let PROG_LERP = 7;
const FADE_SPAN = 0.50;
let lastStageOpacity = -1;
let lastDarkState = document.documentElement.classList.contains('hb-dark');

/* 眨眼曲线：闭合快、微停、睁开柔和，偶尔连眨 */
const BLINK_DEPTH = 0.98;
const BLINK_CLOSE = 0.40;
const BLINK_HOLD = 0.14;
let blinkValue = 0, blinkNext = 1.6 + Math.random() * 2.4;
let blinkT = -1, blinkLen = 0.2, blinkQueue = 0, blinkOverride = null;

function initRenderer() {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(quality.resize(stage.clientWidth, stage.clientHeight));
  stage.dataset.quality = quality.compact ? 'compact' : 'balanced';
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  // 彻底关闭整屏 CSS 模糊与动态模糊，全程原生硬件 MSAA 直出
  if (fxBlur) fxBlur.style.display = 'none';
  if (canvas.style.filter) canvas.style.filter = '';

  scene = new THREE.Scene();
  scene.background = bgColor;
  camera = new THREE.PerspectiveCamera(KEYS[0].cam.fov, 16 / 9, 0.05, 200);

  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: {
      uTop: { value: new THREE.Color(KEYS[0].bg) },
      uBot: { value: new THREE.Color(KEYS[0].bg2) },
      uGlow: { value: new THREE.Color(FLOW_GLOW) },
      uTime: { value: 0 },
      uFlow: { value: FLOW_AMOUNT },
      uAspect: { value: 16 / 9 },
    },
    vertexShader: /* glsl */ `
      varying float vX; varying float vY;
      void main() {
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        float w = max(1e-4, p.w);
        vX = p.x / w; vY = p.y / w;
        gl_Position = p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop; uniform vec3 uBot; uniform vec3 uGlow;
      uniform float uTime; uniform float uFlow; uniform float uAspect;
      varying float vX; varying float vY;

      vec3 lin2srgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(0.41666)) - 0.055;
        return mix(hi, lo, step(c, vec3(0.0031308)));
      }

      float caustic(vec2 p, float t) {
        return 0.5 * (sin(p.x * 1.85 + t * 0.62) * cos(p.y * 2.25 - t * 0.45)
          + sin((p.x - p.y * 1.25) * 1.65 - t * 0.28));
      }

      void main() {
        float h = clamp(vY * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(uBot, uTop, pow(h, 0.85));
        float t = uTime;
        vec2 sp = vec2((vX * 0.5 + 0.5) * uAspect, h);

        float ca = caustic(sp * vec2(2.4, 2.1), t * 0.85);
        float glow = smoothstep(0.08, 0.92, ca);

        float y1 = 0.58 + 0.30 * sin(t * 0.050);
        float y2 = 0.26 + 0.26 * sin(t * 0.037 + 2.1);
        float d1 = (h - y1) * 7.0;
        float d2 = (h - y2) * 9.5;
        float b1 = exp(-d1 * d1);
        float b2 = exp(-d2 * d2);

        // 无循环双束斜向光柱，保持海面通透均匀
        float dr1 = (fract(sp.x * 0.52 + h * 0.32 + t * 0.012) - 0.26) * 10.5;
        float dr2 = (fract(sp.x * 0.48 + h * 0.30 + 0.42 + t * 0.010) - 0.62) * 12.0;
        float rays = exp(-dr1 * dr1) + 0.72 * exp(-dr2 * dr2);

        col += uGlow * ((glow * 0.14) + (b1 + b2) * 0.18 + rays * 0.08) * uFlow;
        gl_FragColor = vec4(lin2srgb(max(col, vec3(0.0))), 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), skyMat);
  sky.renderOrder = -2;
  sky.frustumCulled = false;
  scene.add(sky);

  // 真实体积光与实时可拖拽点光源球完全由 pmxMats 着色器驱动，无需额外灯光节点
  pmxMats = createPmxMaterials(THREE, renderer);
}

/* 极克制的轻量水下氛围粒子（36 个微光水泡 + 20 片小白花瓣，环形避开正脸） */
function createSubtleParticles() {
  const BUBBLES = 36, PETALS = 20, total = BUBBLES + PETALS;
  const positions = new Float32Array(total * 3);
  const seeds = new Float32Array(total * 4);
  for (let i = 0; i < total; i++) {
    const isPetal = i >= BUBBLES;
    const ang = Math.random() * Math.PI * 2;
    const rad = (isPetal ? 0.65 : 0.56) + Math.random() * 1.45;
    positions[i * 3] = center.x + Math.cos(ang) * rad * 1.35;
    positions[i * 3 + 1] = center.y - size.y * 0.62 + Math.random() * size.y * 1.30;
    positions[i * 3 + 2] = center.z + Math.sin(ang) * rad * 0.90 - 0.25;
    seeds[i * 4] = Math.random() * Math.PI * 2;
    seeds[i * 4 + 1] = isPetal ? (0.042 + Math.random() * 0.048) : (0.06 + Math.random() * 0.09);
    seeds[i * 4 + 2] = isPetal ? (9.5 + Math.random() * 10.0) : (5.0 + Math.random() * 9.5);
    seeds[i * 4 + 3] = isPetal ? 1.0 : 0.0;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const uniforms = {
    uTime: { value: 0 },
    uDark: { value: 0 },
    uPixelRatio: { value: 1 },
    uSpanY: { value: size.y * 1.30 },
    uBaseY: { value: center.y - size.y * 0.62 },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime; uniform float uPixelRatio; uniform float uSpanY; uniform float uBaseY;
      varying vec4 vSeed; varying float vFade;
      void main() {
        vSeed = aSeed;
        vec3 p = position;
        float dir = mix(1.0, -0.6, aSeed.w);
        float relY = mod((p.y - uBaseY) + uTime * aSeed.y * dir + uSpanY * 10.0, uSpanY);
        p.y = uBaseY + relY;
        p.x += sin(uTime * (0.42 + aSeed.y * 1.8) + aSeed.x) * mix(0.05, 0.12, aSeed.w);
        p.z += cos(uTime * (0.35 + aSeed.y * 1.4) + aSeed.x * 1.2) * 0.05;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = max(0.5, -mv.z);
        vFade = smoothstep(0.0, 0.15, relY / uSpanY) * smoothstep(1.0, 0.85, relY / uSpanY) * smoothstep(0.65, 1.45, dist);
        gl_PointSize = clamp((aSeed.z * uPixelRatio) * (2.0 / dist), 2.0, 26.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uDark;
      varying vec4 vSeed; varying float vFade;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        if (vSeed.w < 0.5) {
          float r = length(uv);
          if (r > 1.0) discard;
          float rim = smoothstep(0.62, 0.94, r) * (1.0 - smoothstep(0.92, 1.0, r));
          float spec = exp(-dot(uv - vec2(-0.32, -0.34), uv - vec2(-0.32, -0.34)) * 20.0);
          vec3 col = mix(vec3(0.86, 0.97, 1.0), vec3(0.62, 0.88, 1.0), uDark);
          gl_FragColor = vec4(col, (rim * 0.45 + spec * 0.62) * vFade * 0.65);
        } else {
          float ang = uTime * (0.4 + vSeed.y * 2.5) + vSeed.x;
          float ca = cos(ang), sa = sin(ang);
          vec2 p = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);
          p.x *= 1.55; p.y += 0.1 * p.x * p.x;
          float r = length(p);
          if (r > 0.86) discard;
          vec3 col = mix(vec3(0.99, 0.99, 1.0), vec3(0.82, 0.90, 1.0), smoothstep(0.2, 0.82, r));
          gl_FragColor = vec4(col, (1.0 - smoothstep(0.54, 0.86, r)) * vFade * 0.46);
        }
      }
    `,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  scene.add(pts);
  return { pts, uniforms };
}

function makeShadow() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(128, 128, 0, 128, 128, 126);
  rg.addColorStop(0, 'rgba(56,60,68,0.28)');
  rg.addColorStop(0.55, 'rgba(56,60,68,0.10)');
  rg.addColorStop(1, 'rgba(56,60,68,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MODEL_SCALE = 0.115;

function measureActor(a) {
  a.model.scale.setScalar(1);
  a.model.updateMatrixWorld(true);
  a.box.setFromObject(a.model);
  a.box.min.multiplyScalar(MODEL_SCALE);
  a.box.max.multiplyScalar(MODEL_SCALE);
  a.model.scale.setScalar(MODEL_SCALE);
  a.size.copy(a.box.getSize(new THREE.Vector3()));
  a.center.copy(a.box.getCenter(new THREE.Vector3()));
}

function measure() {
  actorList.forEach(measureActor);

  const s = ACTORS.stand;
  shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(s.size.x * 1.5, s.size.z * 3.2),
    new THREE.MeshBasicMaterial({ map: makeShadow(), transparent: true, depthWrite: false })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(s.center.x, s.box.min.y + 0.001, s.center.z);
  scene.add(shadowPlane);

  box.copy(s.box);
  size.copy(s.size);
  center.copy(s.center);

  particles = createSubtleParticles();
}

function applyKey(px) {
  let i = 0;
  while (i < KEYS.length - 2 && px > KEYS[i + 1].at) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const span = Math.max(1e-6, b.at - a.at);
  const t = easeInOut(clamp((px - a.at) / span, 0, 1));

  const cam = cameraTrack.interpolate(a.cam, b.cam, t);
  const turn = a.turn + (b.turn - a.turn) * t;
  currentTurn = turn;
  currentCloseup = (a.closeup || 0) + ((b.closeup || 0) - (a.closeup || 0)) * t;

  targetBg.setHex(a.bg).lerp(nextBg.setHex(b.bg), t);
  targetBgTop.copy(targetBg);
  targetBgBot.setHex(a.bg2).lerp(nextBg.setHex(b.bg2), t);
  if (document.documentElement.classList.contains('hb-dark')) {
    targetBg.multiplyScalar(DARK_BG);
    targetBgTop.multiplyScalar(DARK_BG);
    targetBgBot.multiplyScalar(DARK_BG);
  }

  for (const actor of actorList) {
    actor.animator.pose(a.pose || IDLE, b.pose || IDLE, t);
    actor.animator.morph(a.morph, b.morph, t, blinkValue);
    actor.model.rotation.y = turn;
  }

  const c = cameraTrack.sample(cam, mouseSmooth, camera.aspect);
  camBase.copy(c.base);
  lastBaseShot.pos.copy(c.pos);
  lastBaseShot.look.copy(c.look);
  lastBaseShot.fov = cam.fov;

  if (!inspect || !inspect.isActive()) {
    camera.position.copy(c.pos);
    camera.lookAt(c.look);
    if (Math.abs(camera.fov - cam.fov) > 1e-4) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
  }

  const shade = shadeAt(a, b, t);
  if (stage && Math.abs(shade - lastShade) > 0.002) {
    lastShade = shade;
    stage.style.setProperty('--shade', shade.toFixed(3));
  }

  panels.forEach((el, k) => {
    const d = Math.abs(px - PANEL_CENTERS[k]);
    const o = d <= PANEL_SOLID ? 1
      : clamp(1 - (d - PANEL_SOLID) / (PANEL_SPAN - PANEL_SOLID), 0, 1);
    const opacity = o.toFixed(3);
    const transform = 'translateY(' + ((1 - o) * 18).toFixed(1) + 'px)';
    if (el.style.opacity !== opacity) el.style.opacity = opacity;
    if (el.style.transform !== transform) el.style.transform = transform;
    const visibility = o < 0.005 ? 'hidden' : '';
    if (el.style.visibility !== visibility) el.style.visibility = visibility;
  });
  if (hint) hint.style.opacity = String(clamp(1 - px * 8, 0, 0.85));
}

function blinkCurve(t) {
  if (t < BLINK_CLOSE) {
    const u = t / BLINK_CLOSE;
    return u * u * (3 - 2 * u);
  }
  if (t < BLINK_CLOSE + BLINK_HOLD) return 1;
  const u = (t - BLINK_CLOSE - BLINK_HOLD) / (1 - BLINK_CLOSE - BLINK_HOLD);
  return 1 - u * u * (3 - 2 * u);
}

function updateBlink(dt) {
  if (blinkOverride !== null) { blinkValue = blinkOverride; return; }
  if (blinkT >= 0) {
    blinkT += dt;
    if (blinkT >= blinkLen) {
      blinkT = -1;
      blinkValue = 0;
      if (blinkQueue > 0) {
        blinkQueue--;
        blinkNext = 0.11 + Math.random() * 0.07;
      } else {
        blinkNext = 2.4 + Math.random() * 3.6;
      }
    } else {
      blinkValue = blinkCurve(blinkT / blinkLen) * BLINK_DEPTH;
    }
    return;
  }
  blinkNext -= dt;
  if (blinkNext <= 0) {
    blinkT = 0;
    blinkLen = 0.18 + Math.random() * 0.07;
    if (Math.random() < 0.25) blinkQueue = 1;
  }
}

/* 眼球精准跟随鼠标指针 */
const EYE_BONES = ['左目', '右目'];
const EYE_YAW_MAX = 13 * Math.PI / 180;
const EYE_UP_MAX = 8 * Math.PI / 180;
const EYE_DOWN_MAX = 15 * Math.PI / 180;
const EYE_PLANE = 0.45;
let eyeRig = null;
let eyeOverride = null;
const _qW = new THREE.Quaternion(), _qP = new THREE.Quaternion(), _qA = new THREE.Quaternion();
const _qT = new THREE.Quaternion(), _qID = new THREE.Quaternion();
const _qE = new THREE.Quaternion(), _eul = new THREE.Euler();
const _ey = new THREE.Vector3(), _dA = new THREE.Vector3(), _dB = new THREE.Vector3();
const _pin = new THREE.Vector3();
const _matrixScale = new THREE.Vector3(), _parentPosition = new THREE.Vector3();
const _rx = new THREE.Vector3(), _ry = new THREE.Vector3();

function buildEyeRig() {
  const actor = ACTORS.stand;
  if (!actor) return;
  const eyes = [];
  EYE_BONES.forEach((name) => {
    const bone = actor.boneMap.get(name);
    if (!bone) return;
    eyes.push({ bone, rest: bone.quaternion.clone() });
  });
  const parents = [];
  for (const eye of eyes) {
    const chain = [];
    for (let parent = eye.bone.parent; parent; parent = parent.parent) chain.unshift(parent);
    for (const parent of chain) if (!parents.includes(parent)) parents.push(parent);
  }
  eyeRig = eyes.length ? { eyes, parents } : null;
}

function updateEyeLook() {
  if (!eyeRig) return;
  eyeRig.eyes.forEach((e) => { e.bone.quaternion.copy(e.rest); e.bone.updateMatrix(); });
  if (eyeOverride) {
    _eul.set(-eyeOverride.pitch * Math.PI / 180, eyeOverride.yaw * Math.PI / 180, 0, 'XYZ');
    _qE.setFromEuler(_eul);
    eyeRig.eyes.forEach((e) => { e.bone.quaternion.premultiply(_qE); e.bone.updateMatrix(); });
    return;
  }
  for (const parent of eyeRig.parents) parent.updateWorldMatrix(false, false);
  camera.updateMatrixWorld();
  let trackWeight = 1;
  if (inspect && inspect.isActive() && headBone) {
    // 绕到侧面偏后或背面时平滑回到正视，防止背面翻白眼
    headBone.updateWorldMatrix(true, false);
    headBone.matrixWorld.extractBasis(_faceRight, _faceUp, _faceForward);
    _faceForward.normalize();
    _faceCenter.copy(_faceOffset).applyMatrix4(headBone.matrixWorld);
    _eyeCamDir.copy(camera.position).sub(_faceCenter).normalize();
    trackWeight = sstep(0.05, 0.45, _eyeCamDir.dot(_faceForward));
  }
  if (trackWeight < 0.005) return;
  eyeRig.eyes.forEach((e) => {
    e.bone.updateWorldMatrix(false, false);
    e.bone.matrixWorld.decompose(_ey, _qW, _matrixScale);
    const dist = camera.position.distanceTo(_ey);
    const halfV = Math.tan(deg(camera.fov) * 0.5) * dist * EYE_PLANE;
    _pin.set(eyeSmooth.x * halfV * camera.aspect, eyeSmooth.y * halfV, -dist * EYE_PLANE)
      .applyMatrix4(camera.matrixWorld);
    _dA.copy(camera.position).sub(_ey).normalize();
    _dB.copy(_pin).sub(_ey).normalize();
    _qA.setFromUnitVectors(_dA, _dB);
    _rx.set(1, 0, 0).applyQuaternion(_qW);
    _ry.set(0, 1, 0).applyQuaternion(_qW);
    const pitchUp = -2 * (_qA.x * _rx.x + _qA.y * _rx.y + _qA.z * _rx.z);
    const yawLeft = 2 * (_qA.x * _ry.x + _qA.y * _ry.y + _qA.z * _ry.z);
    const lim = Math.hypot(yawLeft / EYE_YAW_MAX, pitchUp / (pitchUp > 0 ? EYE_UP_MAX : EYE_DOWN_MAX));
    _qT.copy(_qA);
    if (lim > 1) _qT.copy(_qID).slerp(_qA, 1 / lim);
    if (trackWeight < 0.999) _qT.copy(_qID).slerp(_qT, trackWeight);
    e.bone.parent.matrixWorld.decompose(_parentPosition, _qP, _matrixScale);
    _qP.invert().multiply(_qT.multiply(_qW));
    e.bone.quaternion.copy(_qP);
    e.bone.updateMatrix();
  });
}

function resize() {
  if (!renderer) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setPixelRatio(quality.resize(w, h));
  renderer.setSize(w, h, false);
  const rect = scroller.getBoundingClientRect();
  scrollTop = rect.top + window.scrollY;
  scrollSpan = Math.max(1, rect.height - window.innerHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (skyMat) skyMat.uniforms.uAspect.value = Math.max(0.6, w / Math.max(1, h));
}

const yieldFrame = () => new Promise((r) => setTimeout(r, 0));
const SHADER_SLICES = 6;

async function warmShaders(slices) {
  const targets = [];
  scene.traverse((o) => { if (o.material && (o.isMesh || o.isLine || o.isPoints || o.isSprite)) targets.push(o); });
  if (!targets.length) { try { renderer.compile(scene, camera); } catch (e) {} return; }
  const n = Math.max(1, Math.min(slices || 1, targets.length));
  const per = Math.ceil(targets.length / n);
  const saved = new Array(targets.length);
  for (let i = 0; i < n; i++) {
    const upto = Math.min(targets.length, (i + 1) * per);
    for (let k = upto; k < targets.length; k++) { saved[k] = targets[k].material; targets[k].material = null; }
    try { renderer.compile(scene, camera); } catch (e) {} finally {
      for (let k = upto; k < targets.length; k++) { targets[k].material = saved[k]; saved[k] = null; }
    }
    if (window.__heroPerf) window.__heroPerf.phases.push(['warm' + i, Math.round(performance.now())]);
    if (i + 1 < n) await yieldFrame();
  }
}

async function warmTextures() {
  if (!renderer || typeof renderer.initTexture !== 'function') return;
  const seen = new Set();
  const textures = [];
  const collect = (tex) => {
    if (tex && tex.isTexture && !seen.has(tex)) {
      seen.add(tex);
      textures.push(tex);
    }
  };
  scene.traverse((o) => {
    if (!o.material) return;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    list.forEach((m) => {
      if (!m) return;
      collect(m.map);
      collect(m.normalMap);
      collect(m.roughnessMap);
      collect(m.metalnessMap);
      collect(m.emissiveMap);
      if (m.uniforms) {
        Object.values(m.uniforms).forEach((u) => collect(u && u.value));
      }
    });
  });
  const batchSize = 3;
  for (let i = 0; i < textures.length; i += batchSize) {
    for (let k = i; k < Math.min(i + batchSize, textures.length); k++) {
      try { renderer.initTexture(textures[k]); } catch (e) {}
    }
    if (i + batchSize < textures.length) await yieldFrame();
  }
}

function heroMetrics() {
  return { scrolled: window.scrollY - scrollTop, span: scrollSpan };
}
function scrollProgress(m) {
  if (frozen !== null) return frozen;
  return clamp(m.scrolled / m.span, 0, 1);
}

function renderScene(nowSec, dt, darkNow, snapBg = false) {
  for (const actor of actorList) {
    if (actor.physics) {
      actor.physics.update({
        dt,
        time: nowSec,
        turn: currentTurn,
        pointerX: mouseSmooth.x,
        pointerY: mouseSmooth.y,
        fullPhysics: quality.fullPhysics,
      });
    }
    actor.model.position.y = Math.sin(nowSec * 1.1) * 0.0020;
  }

  if (inspect) {
    inspect.update(dt, lastBaseShot, nowSec);
  }

  updateEyeLook();

  if (headBone) {
    // 骨骼世界矩阵含 MODEL_SCALE=0.115 缩放，三轴基向量必须单位化
    headBone.updateWorldMatrix(true, false);
    headBone.matrixWorld.extractBasis(_faceRight, _faceUp, _faceForward);
    _faceRight.normalize();
    _faceUp.normalize();
    _faceForward.normalize();
    _faceCenter.copy(_faceOffset).applyMatrix4(headBone.matrixWorld);
  }

  const k = snapBg ? 1 : Math.min(1, dt * 4);
  bgColor.lerp(targetBg, k);
  bgTop.lerp(targetBgTop, k);
  bgBot.lerp(targetBgBot, k);
  scene.background = bgColor;
  if (skyMat) {
    skyMat.uniforms.uTop.value.copy(bgTop);
    skyMat.uniforms.uBot.value.copy(bgBot);
    skyMat.uniforms.uFlow.value = FLOW_AMOUNT * (darkNow ? DARK_FLOW : 1);
    skyMat.uniforms.uTime.value = nowSec;
  }
  if (stage && stage.style.backgroundColor !== '#' + bgBot.getHexString()) {
    stage.style.backgroundColor = '#' + bgBot.getHexString();
  }

  if (pmxMats) {
    const dirs = inspect ? inspect.getLightDirs() : null;
    pmxMats.update({
      time: nowSec,
      dark: darkNow,
      closeup: currentCloseup,
      keyDir: dirs?.worldDir,
      keyViewDir: dirs?.viewDir,
      faceBasis: headBone ? _faceBasis : null,
    });
  }
  if (particles) {
    particles.pts.visible = quality.particles;
    if (quality.particles) {
      particles.uniforms.uTime.value = nowSec;
      particles.uniforms.uDark.value = darkNow ? 1.0 : 0.0;
      particles.uniforms.uPixelRatio.value = quality.pixelRatio;
    }
  }

  // 全程原生 WebGL2 主帧缓冲硬件 MSAA 直出（零离屏 RT 糊屏）
  renderer.render(scene, camera);
}

let last = performance.now();
let lastSky = 0;
let heroPausedByScroll = false;
let lastScrollActivityMs = performance.now();
function wakeHeroLoop() {
  lastScrollActivityMs = performance.now();
  if (heroPausedByScroll) {
    heroPausedByScroll = false;
    last = performance.now();
    lastRendered = 0;
  }
  scheduleFrame();
}
function scheduleFrame() {
  if (!frameRequest && !renderingStopped && !document.hidden) frameRequest = requestAnimationFrame(frame);
}

function frame(now) {
  frameRequest = 0;
  if (renderingStopped || document.hidden) return;
  if (lenis) lenis.raf(now);
  const requestedProgress = frozen === null ? clamp((window.scrollY - scrollTop) / scrollSpan, 0, 1) : frozen;
  const moving = Math.abs(requestedProgress - progress) > .0001 ||
    Math.abs(mouse.x - mouseSmooth.x) + Math.abs(mouse.y - mouseSmooth.y) > .002 ||
    blinkT >= 0 || (inspect && inspect.isMoving());
  // 解除 30fps/50fps 锁帧：统一以 MIN_FRAME_MS=7.5ms 控制超高刷上限（60Hz 满 60、100Hz 满 100、120Hz 满 120）
  if (now - lastRendered < MIN_FRAME_MS - 0.5) { scheduleFrame(); return; }
  if (ready && quality.sample(now - lastRendered, moving)) resize();
  lastRendered = now;
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;

  if (ready) {
    const m = heroMetrics();
    const inspecting = inspect ? inspect.isActive() : false;
    if (!inspecting && frozen === null && m.scrolled >= m.span + FADE_SPAN * window.innerHeight) {
      if (lastStageOpacity !== 0) { lastStageOpacity = 0; stage.style.opacity = '0'; }
      if (inspectBtn && lastBtnHidden !== true) { lastBtnHidden = true; inspectBtn.classList.add('is-hidden'); }
      const lenisActive = lenis && (lenis.isScrolling || now - lastScrollActivityMs < 1200);
      if (lenisActive) {
        scheduleFrame();
      } else {
        heroPausedByScroll = true;
      }
      return;
    }
    heroPausedByScroll = false;
    target = scrollProgress(m);
    progress += (target - progress) * Math.min(1, dt * PROG_LERP);
    mouseSmooth.x += (mouse.x - mouseSmooth.x) * Math.min(1, dt * 4);
    mouseSmooth.y += (mouse.y - mouseSmooth.y) * Math.min(1, dt * 4);
    eyeSmooth.x += (mouse.x - eyeSmooth.x) * Math.min(1, dt * 12);
    eyeSmooth.y += (mouse.y - eyeSmooth.y) * Math.min(1, dt * 12);

    const fade = (inspecting || frozen !== null) ? 1
      : 1 - sstep(m.span, m.span + FADE_SPAN * window.innerHeight, m.scrolled);
    if (Math.abs(fade - lastStageOpacity) > 0.001) {
      lastStageOpacity = fade;
      stage.style.opacity = String(fade);
    }
    const hideBtn = !inspecting && fade < 0.25;
    if (inspectBtn && hideBtn !== lastBtnHidden) {
      lastBtnHidden = hideBtn;
      inspectBtn.classList.toggle('is-hidden', hideBtn);
    }

    updateBlink(dt);
    applyKey(progress);

    const darkNow = document.documentElement.classList.contains('hb-dark');
    const themeSwitched = darkNow !== lastDarkState;
    lastDarkState = darkNow;

    markSkyLive();
    renderScene(now * 0.001, dt, darkNow, themeSwitched);
  } else if (renderer && skyMat) {
    if (!loaderLeaving) { scheduleFrame(); return; }
    if (now - lastSky < 33) { scheduleFrame(); return; }
    lastSky = now;
    renderSkyOnly(now);
    markSkyLive();
  }
  scheduleFrame();
}

function renderSkyOnly(now) {
  const darkNow = document.documentElement.classList.contains('hb-dark');
  const mul = darkNow ? DARK_BG : 1;
  bgTop.setHex(KEYS[0].bg).multiplyScalar(mul);
  bgBot.setHex(KEYS[0].bg2).multiplyScalar(mul);
  bgColor.copy(bgBot);
  skyMat.uniforms.uTop.value.copy(bgTop);
  skyMat.uniforms.uBot.value.copy(bgBot);
  skyMat.uniforms.uFlow.value = FLOW_AMOUNT * (darkNow ? DARK_FLOW : 1);
  skyMat.uniforms.uTime.value = now * 0.001;
  scene.background = bgColor;
  renderer.render(scene, camera);
  if (stage && stage.style.backgroundColor !== '#' + bgBot.getHexString()) {
    stage.style.backgroundColor = '#' + bgBot.getHexString();
  }
}

let skyLive = false;
function markSkyLive() {
  if (skyLive) return;
  skyLive = true;
  const el = document.getElementById('hero-loader');
  if (el) el.classList.add('is-sky');
}

const MIN_LOADER_MS = 0;
let loaderAt = 0;
let loaderLeaving = false;
function hideLoader() {
  loaderLeaving = true;
  const el = document.getElementById('hero-loader');
  if (!el || el.classList.contains('is-done')) return;
  const wait = MIN_LOADER_MS - (performance.now() - loaderAt);
  if (wait > 0) { setTimeout(hideLoader, wait); return; }
  el.classList.add('is-done');
  const loaderVideo = el.querySelector('.hero-loader-video');
  if (loaderVideo) {
    setTimeout(() => { try { loaderVideo.pause(); } catch (e) {} }, 900);
  }
  setTimeout(() => el.remove(), 900);
}

function fallbackPoster() {
  renderingStopped = true;
  if (frameRequest) cancelAnimationFrame(frameRequest);
  frameRequest = 0;
  if (lenis) { lenis.destroy(); lenis = null; }
  hideLoader();
  const poster = document.createElement('div');
  poster.className = 'hero-poster';
  poster.style.backgroundImage = 'url(/img/top.webp)';
  poster.style.display = 'block';
  if (canvas) canvas.style.display = 'none';
  stage.insertBefore(poster, canvas.nextSibling);
  panels.forEach((el) => {
    if (el.classList.contains('hero-panel--about')) {
      el.style.opacity = '1';
      el.style.transform = 'none';
    } else {
      el.style.display = 'none';
    }
  });
  const host = document.querySelector('.hero-scroll');
  if (host) host.style.height = '100vh';
  const fadePoster = () => {
    const h = window.innerHeight;
    const y = window.scrollY || window.pageYOffset || 0;
    const o = y <= h * 0.55 ? 1 : Math.max(0, 1 - (y - h * 0.55) / (h * 0.45));
    stage.style.opacity = String(o);
  };
  fadePoster();
  window.addEventListener('scroll', fadePoster, { passive: true });
  window.addEventListener('resize', fadePoster);
  document.documentElement.classList.add('hero-fallback');
}

function initNavSkin() {
  const root = document.documentElement;
  const card = document.querySelector('.hero-tab-card');
  let queued = false;
  const apply = () => {
    queued = false;
    root.classList.toggle('hero-scrolled', window.scrollY > 60);
    if (!card) return;
    const top = card.getBoundingClientRect().top;
    if (top <= 34) root.classList.add('hero-on-card');
    else if (top >= 96) root.classList.remove('hero-on-card');
  };
  const request = () => { if (queued) return; queued = true; requestAnimationFrame(apply); };
  apply();
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request);
}

function initCardReveal() {
  const items = Array.from(document.querySelectorAll('.hero-tab-card .reveal'));
  if (!items.length) return;
  const apply = () => {
    const line = window.innerHeight * 0.72;
    items.forEach((el) => {
      if (el.classList.contains('is-in')) return;
      if (el.getBoundingClientRect().top < line) el.classList.add('is-in');
    });
  };
  apply();
  window.addEventListener('scroll', apply, { passive: true });
  window.addEventListener('resize', apply);
}

function boot() {
  loaderAt = performance.now();
  initNavSkin();
  initCardReveal();
  setTimeout(() => {
    const sub = document.getElementById('hero-loader-sub');
    if (sub) sub.textContent = '这片海有点大，再等一下下…';
  }, 5000);
  setTimeout(hideLoader, 12000);

  const reducedPref = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const smallScreen = window.innerWidth < 760 && (navigator.hardwareConcurrency || 4) <= 4;
  if (reducedPref || smallScreen) { fallbackPoster(); ready = false; return; }

  try { initRenderer(); } catch (e) { fallbackPoster(); return; }
  initSmoothScroll();
  PROG_LERP = lenis ? 22 : 7;
  resize();

  const loader = new GLTFLoader();
  const perf = window.__heroPerf = { t0: Math.round(performance.now()), phases: [] };
  const mark = (label) => perf.phases.push([label, Math.round(performance.now())]);

  const spaReady = pmxMats.preloadSpa().then(() => mark('spa-ready'));
  const jobs = MODEL_DEFS.map((def) => new Promise((resolve, reject) => {
    loader.load(def.url, async (gltf) => {
      mark('glb-parsed');
      await spaReady;
      const actor = {
        model: gltf.scene, boneMap: new Map(), restRot: new Map(), morphMeshes: [],
        box: new THREE.Box3(), size: new THREE.Vector3(), center: new THREE.Vector3(),
      };
      pmxMats.applyToModel(actor.model, actor);
      mark('pmx-materials');
      actor.model.traverse((o) => {
        if (o.isBone) {
          actor.boneMap.set(o.name, o);
          if (!actor.restRot.has(o.name)) {
            actor.restRot.set(o.name, { x: o.rotation.x, y: o.rotation.y, z: o.rotation.z });
          }
        }
      });
      actor.animator = createCharacterAnimator(actor);
      actor.physics = createCharacterPhysics(actor);
      actorList.push(actor);
      mark('bone-physics');
      actor.model.visible = true;
      ACTORS[def.id] = actor;
      scene.add(actor.model);
      resolve();
    }, undefined, reject);
  }));

const LOCK_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const UNLOCK_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 7.6-1.7"/></svg>';

function syncInspectUi(mode) {
  const unlocked = mode === 'unlocked';
  document.documentElement.classList.toggle('hero-inspect', unlocked);
  if (inspectBtn) {
    inspectBtn.classList.toggle('is-active', unlocked);
    inspectBtn.setAttribute('aria-pressed', unlocked ? 'true' : 'false');
    inspectBtn.innerHTML = unlocked
      ? `${LOCK_ICON_SVG}<span>锁定归位</span>`
      : `${UNLOCK_ICON_SVG}<span>解锁视角</span>`;
  }
  if (unlocked) {
    if (lenis) lenis.stop();
    wakeHeroLoop();
  } else if (mode === 'locked') {
    if (lenis) lenis.start();
    wakeHeroLoop();
  }
}

function initInspectUi() {
  if (!stage || inspectBtn) return;
  inspectBtn = document.createElement('button');
  inspectBtn.type = 'button';
  inspectBtn.className = 'hero-inspect-btn';
  inspectBtn.setAttribute('aria-label', '解锁自由视角与光源调节');
  inspectBtn.setAttribute('aria-pressed', 'false');
  inspectBtn.innerHTML = `${UNLOCK_ICON_SVG}<span>解锁视角</span>`;
  inspectBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!inspect) return;
    inspect.toggle(lastBaseShot);
  });

  inspectTip = document.createElement('p');
  inspectTip.className = 'hero-inspect-tip';
  inspectTip.textContent = '拖拽旋转 · 滚轮缩放 · 右键平移 · 拖动光球调光 · 双击光球复位 · Esc 归位';

  stage.appendChild(inspectBtn);
  stage.appendChild(inspectTip);
}

  const breathe = () => new Promise((r) => setTimeout(r, 0));
  Promise.all(jobs).then(() => {
    measure();
    mark('measure');
    return breathe();
  }).then(() => {
    buildEyeRig();
    headBone = ACTORS.stand?.boneMap?.get('頭') || null;
    inspect = createHeroInspect({
      THREE, scene, camera, canvas, box, size, center,
      getModelYaw: () => currentTurn,
      onStateChange: syncInspectUi,
    });
    initInspectUi();
    mark('eye-rig');
    resize();
    return breathe();
  }).then(() => {
    return warmShaders(SHADER_SLICES);
  }).then(() => {
    return warmTextures();
  }).then(() => {
    applyKey(progress);
    for (const actor of actorList) {
      actor.animator.freezeStaticBones();
    }
    ready = true;
    mark('ready');
    requestAnimationFrame(() => requestAnimationFrame(hideLoader));

    const forceRender = (p) => {
      applyKey(p);
      const darkNow = document.documentElement.classList.contains('hb-dark');
      renderScene(performance.now() * 0.001, 0.016, darkNow, true);
    };

    window.__hero = {
      set(p) { frozen = p; progress = p; target = p; forceRender(p); },
      unfreeze() { frozen = null; },
      jump(y) { if (lenis) lenis.scrollTo(y, { immediate: true }); else window.scrollTo(0, y); },
      scrollTo(y, o) { if (lenis) lenis.scrollTo(y, o || {}); else window.scrollTo(0, y); },
      lenis,
      quality() { return quality.snapshot(); },
      setBlink(v) { blinkOverride = v; forceRender(frozen === null ? progress : frozen); },
      unblink() { blinkOverride = null; },
      blink() { blinkT = 0; blinkLen = 0.2; blinkNext = 99; },
      eye(pitchUp, yawLeft) {
        eyeOverride = (pitchUp === null || pitchUp === undefined) ? null : { pitch: pitchUp, yaw: yawLeft || 0 };
        forceRender(frozen === null ? progress : frozen);
      },
      state() {
        return {
          progress, ready, size: size.toArray(),
          bones: actorList.reduce((n, a) => n + a.boneMap.size, 0),
          activePhysicsBones: ACTORS.stand?.physics ? ACTORS.stand.physics.getActiveBoneNames().length : 0,
          parts: Object.keys(ACTORS),
          morphs: ACTORS.stand?.morphMeshes?.[0]?.morphTargetDictionary
            ? Object.keys(ACTORS.stand.morphMeshes[0].morphTargetDictionary)
            : [],
          inspect: inspect ? inspect.state() : null,
        };
      },
      inspect: {
        unlock() { if (inspect) { inspect.unlock(lastBaseShot); forceRender(frozen === null ? progress : frozen); } },
        lock() { if (inspect) inspect.lock(); },
        toggle() { if (inspect) inspect.toggle(lastBaseShot); },
        setLight(azDeg, elDeg, immediate = true) {
          if (!inspect) return null;
          const res = inspect.setLight(azDeg, elDeg, immediate);
          if (immediate) forceRender(frozen === null ? progress : frozen);
          return res;
        },
        resetLight(immediate = true) {
          if (!inspect) return null;
          const res = inspect.resetLight(immediate);
          if (immediate) forceRender(frozen === null ? progress : frozen);
          return res;
        },
        setOrbit(opts) {
          if (!inspect) return;
          inspect.setOrbit(opts);
          if (opts?.immediate) forceRender(frozen === null ? progress : frozen);
        },
        state() { return inspect ? inspect.state() : null; },
      },
      debug() {
        const out = { modelScale: MODEL_SCALE };
        Object.keys(ACTORS).forEach((k) => {
          const a = ACTORS[k];
          out[k] = {
            scale: a.model.scale.x, visible: a.model.visible,
            box: [a.box.min.toArray().map((v) => +v.toFixed(4)), a.box.max.toArray().map((v) => +v.toFixed(4))],
            size: a.size.toArray().map((v) => +v.toFixed(4)),
          };
        });
        return out;
      },
      pose(spec, morphSpec) {
        KEYS.forEach((k) => { k.pose = spec || {}; if (morphSpec) k.morph = morphSpec; });
        forceRender(frozen === null ? progress : frozen);
      },
      smile(amount, rise) {
        const v = pmxMats.setSmile(amount, rise);
        forceRender(frozen === null ? progress : frozen);
        return v;
      },
      dbg: { THREE, KEYS, ACTORS, actor: ACTORS.stand, camera, renderer, scene, pmxMats, inspect },
    };
  }).catch((err) => {
    console.error('[hero] init failed:', err);
    fallbackPoster();
  });

  window.addEventListener('resize', () => { resize(); wakeHeroLoop(); });
  window.addEventListener('scroll', wakeHeroLoop, { passive: true });
  window.addEventListener('wheel', wakeHeroLoop, { passive: true });
  window.addEventListener('touchstart', wakeHeroLoop, { passive: true });
  window.addEventListener('keydown', wakeHeroLoop, { passive: true });
  window.addEventListener('pointermove', (e) => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -((e.clientY / window.innerHeight) * 2 - 1);
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (frameRequest) cancelAnimationFrame(frameRequest);
      frameRequest = 0;
    } else {
      last = performance.now(); lastRendered = 0;
      scheduleFrame();
    }
  });
  const sizeObserver = new ResizeObserver(() => resize());
  sizeObserver.observe(stage);
  window.addEventListener('pagehide', (event) => {
    if (frameRequest) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    if (!event.persisted) {
      renderingStopped = true;
      sizeObserver.disconnect();
      if (lenis) lenis.destroy();
    }
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) { last = performance.now(); lastRendered = 0; resize(); scheduleFrame(); }
  });
  scheduleFrame();
}

boot();

/* 「About Me」首屏打字机（完整保留后台兴趣词配置） */
(function aboutTyper() {
  const el = document.getElementById('hero-about-word');
  if (!el) return;
  let ABOUT_WORDS;
  try { ABOUT_WORDS = JSON.parse(el.dataset.words || '[]'); } catch { ABOUT_WORDS = []; }
  if (!Array.isArray(ABOUT_WORDS) || !ABOUT_WORDS.length) return;

  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = ABOUT_WORDS[0];
    return;
  }

  const HOLD = 1250;
  const GAP = 420;
  let word = '', pos = 0, idx = -1, phase = 'gap';

  function nextWord() {
    idx = (idx + 1) % ABOUT_WORDS.length;
    return ABOUT_WORDS[idx];
  }

  function tick() {
    if (phase === 'type') {
      pos += 1;
      el.textContent = word.slice(0, pos);
      if (pos >= word.length) {
        phase = 'hold';
        setTimeout(tick, HOLD);
      } else {
        setTimeout(tick, 85 + Math.random() * 115);
      }
      return;
    }
    if (phase === 'hold') {
      phase = 'del';
      setTimeout(tick, 70 + Math.random() * 40);
      return;
    }
    if (phase === 'del') {
      pos -= 1;
      el.textContent = word.slice(0, pos);
      if (pos <= 0) {
        phase = 'gap';
        setTimeout(tick, GAP);
      } else {
        setTimeout(tick, 65 + Math.random() * 45);
      }
      return;
    }
    word = nextWord();
    pos = 0;
    phase = 'type';
    setTimeout(tick, 140);
  }

  tick();
})();
