import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createCharacterAnimator } from './hero/character.js';
import { createHeroQuality } from './hero/quality.js';
import { createCameraTrack } from './hero/camera.js';
import { createNprSystem } from './hero/materials.js';
import { createCharacterPhysics } from './hero/physics.js';
import { createWaterAtmosphere, createAnimePostFX } from './hero/atmosphere.js';
import { IDLE, KEYS } from './hero/config.js';

const stage = document.querySelector('.hero-sticky');
const canvas = document.querySelector('.hero-canvas');
const scroller = document.querySelector('.hero-scroll');
const panels = Array.from(document.querySelectorAll('.hero-panel'));
const hint = document.querySelector('.hero-hint');
const fxBlur = document.querySelector('.hero-fx-blur');

/* 浅海流光参数：保持与 .hero-flow 的亮度阶梯，滚出淡出时接缝自然 */
const FLOW_GLOW = 0x9ceaff;
const FLOW_AMOUNT = 1.15;
const DARK_BG = 0.28;
const DARK_FLOW = 0.72;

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

const MODEL_DEFS = [{ id: 'stand', url: '/assets/model.glb?v=sharp2' }];
const ACTORS = {};
const actorList = [];
const compactDevice = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
const quality = createHeroQuality({ devicePixelRatio: window.devicePixelRatio || 1, compact: compactDevice });
const nextBg = new THREE.Color();
let frameRequest = 0, renderingStopped = false, lastRendered = 0;
let scrollTop = 0, scrollSpan = 1;

let renderer, scene, camera, shadowPlane, skyMat;
let npr = null, postFX = null, atmosphere = null;
let box = new THREE.Box3(), size = new THREE.Vector3(), center = new THREE.Vector3();
const cameraTrack = createCameraTrack({ THREE, box, size, center });
let bgColor = new THREE.Color(KEYS[0].bg), targetBg = new THREE.Color(KEYS[0].bg);
let bgTop = new THREE.Color(KEYS[0].bg), bgBot = new THREE.Color(KEYS[0].bg2);
let targetBgTop = new THREE.Color(KEYS[0].bg), targetBgBot = new THREE.Color(KEYS[0].bg2);
let progress = 0, target = 0, ready = false, frozen = null;
let mouse = { x: 0, y: 0 }, mouseSmooth = { x: 0, y: 0 };
let eyeSmooth = { x: 0, y: 0 };
let lastShade = -1;
let currentTurn = 0, currentCloseup = 0;
const currentHeadBias = { x: 0, y: 0, z: 0 };
const camBase = new THREE.Vector3();

// 手动样式覆盖（调试与对比验收用）
const styleOverride = { outline: null, bloom: null, physics: null, atmosphere: null };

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

  // 彻底关闭毁画质的整屏 CSS 糊屏滤镜层
  if (fxBlur) fxBlur.style.display = 'none';

  scene = new THREE.Scene();
  scene.background = bgColor;
  camera = new THREE.PerspectiveCamera(KEYS[0].cam.fov, 16 / 9, 0.05, 200);

  /* 清透浅海背景球：支持线性 HDR（走后处理合成）与 sRGB（直通回退）无缝一致 */
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: {
      uTop: { value: new THREE.Color(KEYS[0].bg) },
      uBot: { value: new THREE.Color(KEYS[0].bg2) },
      uGlow: { value: new THREE.Color(FLOW_GLOW) },
      uTime: { value: 0 },
      uFlow: { value: FLOW_AMOUNT },
      uAspect: { value: 16 / 9 },
      uLinearOut: { value: 0.0 },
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
      uniform float uLinearOut;
      varying float vX; varying float vY;

      vec3 lin2srgb(vec3 c) {
        vec3 lo = c * 12.92;
        vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
        return mix(hi, lo, step(c, vec3(0.0031308)));
      }

      float caustic(vec2 p, float t) {
        float v = sin(p.x * 1.70 + t * 0.62);
        v += sin(p.y * 2.35 - t * 0.47);
        v += sin((p.x + p.y) * 1.30 + t * 0.34);
        v += sin((p.x - p.y * 1.40) * 2.05 - t * 0.26);
        return v * 0.25;
      }

      void main() {
        float h = clamp(vY * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(uBot, uTop, pow(h, 0.85));
        float t = uTime;
        vec2 sp = vec2((vX * 0.5 + 0.5) * uAspect, h);

        float ca = caustic(sp * vec2(2.6, 2.2), t * 0.85);
        float glow = smoothstep(0.12, 0.95, ca);

        float y1 = 0.58 + 0.28 * sin(t * 0.050);
        float y2 = 0.26 + 0.24 * sin(t * 0.037 + 2.1);
        float d1 = (h - y1) * 7.2;
        float d2 = (h - y2) * 9.5;
        float b1 = exp(-d1 * d1);
        float b2 = exp(-d2 * d2);

        float rays = 0.0;
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          float x = fract(sp.x * 0.55 + h * 0.30 + fi * 0.37 + t * 0.012);
          float c = 0.18 + fi * 0.30 + 0.05 * sin(t * 0.11 + fi * 2.3);
          float dr = (x - c) * 12.5;
          rays += exp(-dr * dr);
        }

        // 中心角色身后微微提亮一抹清透浅海光晕，托出剪影层次
        float centerHalo = exp(-dot(vec2(vX * 0.72, (vY - 0.06) * 0.85), vec2(vX * 0.72, (vY - 0.06) * 0.85)) * 1.9);
        col += uGlow * ((glow * 0.14) + (b1 + b2) * 0.17 + rays * 0.065 + centerHalo * 0.085) * uFlow;

        vec3 outCol = mix(lin2srgb(col), col, uLinearOut);
        gl_FragColor = vec4(outCol, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 24, 16), skyMat);
  sky.renderOrder = -2;
  sky.frustumCulled = false;
  scene.add(sky);

  npr = createNprSystem(THREE, renderer.capabilities.getMaxAnisotropy());
  postFX = createAnimePostFX(THREE, renderer);
  postFX.enabled = false;
}

function makeShadow() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(128, 128, 0, 128, 128, 126);
  rg.addColorStop(0, 'rgba(18,52,78,0.22)');
  rg.addColorStop(0.55, 'rgba(18,52,78,0.08)');
  rg.addColorStop(1, 'rgba(18,52,78,0)');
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
    new THREE.PlaneGeometry(s.size.x * 1.45, s.size.z * 3.0),
    new THREE.MeshBasicMaterial({ map: makeShadow(), transparent: true, depthWrite: false, toneMapped: false })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(s.center.x, s.box.min.y + 0.001, s.center.z);
  scene.add(shadowPlane);

  box.copy(s.box);
  size.copy(s.size);
  center.copy(s.center);

  // 初始化立体水下氛围（微光气泡、飘落小白花瓣、深处丁达尔光束）
  atmosphere = createWaterAtmosphere(THREE, scene, center, size);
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

  const hbA = a.headBias || { x: 0, y: 0, z: 0 };
  const hbB = b.headBias || { x: 0, y: 0, z: 0 };
  currentHeadBias.x = hbA.x + (hbB.x - hbA.x) * t;
  currentHeadBias.y = hbA.y + (hbB.y - hbA.y) * t;
  currentHeadBias.z = hbA.z + (hbB.z - hbA.z) * t;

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
  camera.position.copy(c.pos);
  camBase.copy(c.base);
  camera.lookAt(c.look);
  if (Math.abs(camera.fov - cam.fov) > 1e-4) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }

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

/* 眼球精准跟随鼠标指针（在头部微跟随更新完毕后执行，始终精准对齐） */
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
  eyeRig.eyes.forEach((e) => { e.bone.quaternion.copy(e.rest); });
  if (eyeOverride) {
    _eul.set(-eyeOverride.pitch * Math.PI / 180, eyeOverride.yaw * Math.PI / 180, 0, 'XYZ');
    _qE.setFromEuler(_eul);
    eyeRig.eyes.forEach((e) => { e.bone.quaternion.premultiply(_qE); });
    return;
  }
  for (const parent of eyeRig.parents) parent.updateWorldMatrix(false, false, true);
  camera.updateMatrixWorld();
  eyeRig.eyes.forEach((e) => {
    e.bone.updateWorldMatrix(false, false, true);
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
    e.bone.parent.matrixWorld.decompose(_parentPosition, _qP, _matrixScale);
    _qP.invert().multiply(_qT.multiply(_qW));
    e.bone.quaternion.copy(_qP);
  });
}

function resize() {
  if (!renderer) return;
  const w = stage.clientWidth, h = stage.clientHeight;
  const dpr = quality.resize(w, h);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  if (postFX) postFX.resize(w, h, dpr);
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

function heroMetrics() {
  return { scrolled: window.scrollY - scrollTop, span: scrollSpan };
}
function scrollProgress(m) {
  if (frozen !== null) return frozen;
  return clamp(m.scrolled / m.span, 0, 1);
}

function renderScene(nowSec, dt, darkNow, snapBg = false) {
  const useBloom = styleOverride.bloom !== null ? styleOverride.bloom : quality.bloom;
  const useOutline = styleOverride.outline !== null ? styleOverride.outline : quality.outline;
  const useFullPhys = styleOverride.physics !== null ? styleOverride.physics : quality.fullPhysics;
  const useAtmos = styleOverride.atmosphere !== null ? styleOverride.atmosphere : quality.atmosphere;

  // 1) 骨骼弹簧物理与自然呼吸微动态
  for (const actor of actorList) {
    if (actor.physics) {
      actor.physics.update({
        dt,
        time: nowSec,
        turn: currentTurn,
        pointerX: mouseSmooth.x,
        pointerY: mouseSmooth.y,
        poseHeadBias: currentHeadBias,
        fullPhysics: useFullPhys,
      });
    }
    // 极其克制的水下浮力微漂（幅度比旧版减半，主要靠骨骼呼吸表现生命力）
    actor.model.position.y = Math.sin(nowSec * 1.1) * 0.0022;
  }

  // 2) 眼球跟随（在头部骨骼更新完毕后计算，保证视线丝毫不错位）
  updateEyeLook();

  // 3) 背景水色同步
  const k = snapBg ? 1 : Math.min(1, dt * 4);
  bgColor.lerp(targetBg, k);
  bgTop.lerp(targetBgTop, k);
  bgBot.lerp(targetBgBot, k);
  scene.background = bgColor;

  const fxActive = Boolean(postFX && useBloom);
  if (skyMat) {
    skyMat.uniforms.uTop.value.copy(bgTop);
    skyMat.uniforms.uBot.value.copy(bgBot);
    skyMat.uniforms.uFlow.value = FLOW_AMOUNT * (darkNow ? DARK_FLOW : 1);
    skyMat.uniforms.uTime.value = nowSec;
    skyMat.uniforms.uLinearOut.value = fxActive ? 1.0 : 0.0;
  }
  if (stage && stage.style.backgroundColor !== '#' + bgBot.getHexString()) {
    stage.style.backgroundColor = '#' + bgBot.getHexString();
  }

  // 4) 更新原神 NPR 材质、外描边与水下氛围层
  if (npr) {
    npr.update({
      time: nowSec,
      dark: darkNow,
      outlineEnabled: useOutline,
      outlineScale: 1.0,
      closeup: currentCloseup,
    });
  }
  if (atmosphere) {
    atmosphere.update({
      time: nowSec,
      dark: darkNow,
      pixelRatio: quality.pixelRatio,
      visible: useAtmos,
      linearOut: fxActive,
    });
  }

  // 5) 后处理渲染（克制原神实机 Bloom + Soft-Filmic ToneMap）
  if (postFX) {
    postFX.setParams({
      enable: fxActive,
      bloomStrength: darkNow ? 0.34 : 0.25,
      threshold: darkNow ? 0.92 : 1.02,
      dark: darkNow,
    });
    postFX.render(scene, camera);
  } else {
    renderer.render(scene, camera);
  }
}

let last = performance.now();
let lastSky = 0;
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
    blinkT >= 0;
  const interval = moving ? 1000 / 60 : 1000 / 30;
  if (now - lastRendered < interval - 1) { scheduleFrame(); return; }
  if (ready && quality.sample(now - lastRendered, moving)) resize();
  lastRendered = now;
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;

  if (ready) {
    const m = heroMetrics();
    if (frozen === null && m.scrolled >= m.span + FADE_SPAN * window.innerHeight) {
      if (lastStageOpacity !== 0) { lastStageOpacity = 0; stage.style.opacity = '0'; }
      scheduleFrame();
      return;
    }
    target = scrollProgress(m);
    progress += (target - progress) * Math.min(1, dt * PROG_LERP);
    mouseSmooth.x += (mouse.x - mouseSmooth.x) * Math.min(1, dt * 4);
    mouseSmooth.y += (mouse.y - mouseSmooth.y) * Math.min(1, dt * 4);
    eyeSmooth.x += (mouse.x - eyeSmooth.x) * Math.min(1, dt * 12);
    eyeSmooth.y += (mouse.y - eyeSmooth.y) * Math.min(1, dt * 12);

    const fade = frozen !== null ? 1
      : 1 - sstep(m.span, m.span + FADE_SPAN * window.innerHeight, m.scrolled);
    if (Math.abs(fade - lastStageOpacity) > 0.001) {
      lastStageOpacity = fade;
      stage.style.opacity = String(fade);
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
  skyMat.uniforms.uLinearOut.value = 0.0;
  scene.background = bgColor;
  renderer.setRenderTarget(null);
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

const MIN_LOADER_MS = 1400;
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

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const perf = window.__heroPerf = { t0: Math.round(performance.now()), phases: [] };
  const mark = (label) => perf.phases.push([label, Math.round(performance.now())]);
  const jobs = MODEL_DEFS.map((def) => new Promise((resolve, reject) => {
    loader.load(def.url, (gltf) => {
      mark('glb-parsed');
      const actor = {
        model: gltf.scene, boneMap: new Map(), restRot: new Map(), morphMeshes: [],
        box: new THREE.Box3(), size: new THREE.Vector3(), center: new THREE.Vector3(),
      };
      npr.applyToModel(actor.model, actor);
      mark('npr-materials');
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

  const breathe = () => new Promise((r) => setTimeout(r, 0));
  Promise.all(jobs).then(() => {
    measure();
    mark('measure');
    return breathe();
  }).then(() => {
    buildEyeRig();
    mark('eye-rig');
    resize();
    return breathe();
  }).then(() => {
    return warmShaders(SHADER_SLICES);
  }).then(() => {
    applyKey(progress);
    for (const actor of actorList) {
      const dynamicNames = [...EYE_BONES, ...(actor.physics ? actor.physics.getActiveBoneNames() : [])];
      actor.animator.freezeStaticBones(dynamicNames);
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
      setStyle(opts = {}) {
        Object.assign(styleOverride, opts);
        forceRender(frozen === null ? progress : frozen);
      },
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
          outlines: npr ? npr.outlineMeshes.length : 0,
        };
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
      dbg: { THREE, KEYS, ACTORS, actor: ACTORS.stand, camera, renderer, scene, npr, postFX, atmosphere },
    };
  }).catch(() => fallbackPoster());

  window.addEventListener('resize', resize);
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
      if (postFX) postFX.dispose();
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
