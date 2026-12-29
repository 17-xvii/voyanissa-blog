// 首页自由观察轨道 + 角色前 180°×180° 半球可拖拽 3D 点光源球（零第三方依赖，支持鼠标/触屏/键盘 Esc）

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const DEFAULT_LIGHT_AZ = -38 * DEG;
export const DEFAULT_LIGHT_EL = 24 * DEG;
const LIGHT_AZ_MAX = Math.PI / 2;   // 水平 [-90°, +90°] = 180°
const LIGHT_EL_MAX = 85 * DEG;      // 垂直 [-85°, +85°]，避开极点万向节翻转
const ORBIT_PITCH_MIN = -38 * DEG;
const ORBIT_PITCH_MAX = 58 * DEG;
const RETURN_DURATION = 0.78;

export function clampLightAngles(az, el) {
  return {
    az: clamp(az, -LIGHT_AZ_MAX, LIGHT_AZ_MAX),
    el: clamp(el, -LIGHT_EL_MAX, LIGHT_EL_MAX),
  };
}

export function lightAnglesToWorldDir(az, el, modelYaw = 0, out) {
  const clamped = clampLightAngles(az, el);
  const cosEl = Math.cos(clamped.el);
  const lx = cosEl * Math.sin(clamped.az);
  const ly = Math.sin(clamped.el);
  const lz = cosEl * Math.cos(clamped.az);
  const s = Math.sin(modelYaw);
  const c = Math.cos(modelYaw);
  const wx = lx * c + lz * s;
  const wz = -lx * s + lz * c;
  const len = Math.hypot(wx, ly, wz) || 1;
  const target = out || { x: 0, y: 0, z: 1 };
  if (typeof target.set === 'function') {
    target.set(wx / len, ly / len, wz / len);
  } else {
    target.x = wx / len;
    target.y = ly / len;
    target.z = wz / len;
  }
  return target;
}

function makeGlowTexture(THREE) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0.0, 'rgba(255, 253, 244, 1.0)');
  g.addColorStop(0.24, 'rgba(255, 244, 214, 0.82)');
  g.addColorStop(0.55, 'rgba(196, 232, 255, 0.30)');
  g.addColorStop(1.0, 'rgba(160, 220, 255, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeOrbArcGeometry(THREE, radius = 1, segs = 40) {
  const pts = [];
  for (let i = 0; i <= segs; i++) {
    const a = -Math.PI / 2 + (Math.PI * i) / segs;
    pts.push(new THREE.Vector3(Math.sin(a) * radius, 0, Math.cos(a) * radius));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

export function createHeroInspect({
  THREE, scene, camera, canvas, box, size, center, getModelYaw, onStateChange,
}) {
  let mode = 'locked'; // 'locked' | 'unlocked' | 'returning'
  let curAz = DEFAULT_LIGHT_AZ, curEl = DEFAULT_LIGHT_EL;
  let targetAz = DEFAULT_LIGHT_AZ, targetEl = DEFAULT_LIGHT_EL;

  let curYaw = 0, curPitch = 0, curDist = 1, curFov = camera.fov;
  let targetYaw = 0, targetPitch = 0, targetDist = 1, targetFov = camera.fov;
  const curLook = new THREE.Vector3();
  const targetLook = new THREE.Vector3();

  // 回归起点缓存
  let returnT = 0;
  const retFromPos = new THREE.Vector3();
  const retFromLook = new THREE.Vector3();
  let retFromFov = camera.fov;

  // 输出方向向量
  const worldLightDir = new THREE.Vector3();
  const viewLightDir = new THREE.Vector3();
  const _invViewMat = new THREE.Matrix3();
  const _anchor = new THREE.Vector3();
  const _proj = new THREE.Vector3();
  const _camRight = new THREE.Vector3();
  const _camUp = new THREE.Vector3();
  const _camDir = new THREE.Vector3();
  const _tangentAz = new THREE.Vector3();
  const _tmpOffset = new THREE.Vector3();
  const _tmpPos = new THREE.Vector3();
  const _tmpLook = new THREE.Vector3();

  lightAnglesToWorldDir(curAz, curEl, getModelYaw ? getModelYaw() : 0, worldLightDir);

  // 3D 悬浮发光点光源球（锁定态隐藏，解锁态淡入；拖动/悬停时显示极细辅助弧环）
  const lightGroup = new THREE.Group();
  lightGroup.renderOrder = 10;
  lightGroup.visible = false;

  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xfff8e6,
    transparent: true,
    opacity: 0,
    depthTest: true,
    depthWrite: false,
  });
  const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), coreMat);
  coreMesh.renderOrder = 11;
  lightGroup.add(coreMesh);

  const glowTex = makeGlowTexture(THREE);
  const glowMat = new THREE.SpriteMaterial({
    map: glowTex,
    color: 0xfff6dc,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
  const glowSprite = new THREE.Sprite(glowMat);
  glowSprite.renderOrder = 12;
  lightGroup.add(glowSprite);
  scene.add(lightGroup);

  // 半球辅助轨迹弧（仅在 hover 或 drag 光球时淡入提示可拖动范围）
  const arcGroup = new THREE.Group();
  arcGroup.visible = false;
  const arcMat = new THREE.LineBasicMaterial({
    color: 0xdff5ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: false,
  });
  const hArc = new THREE.Line(makeOrbArcGeometry(THREE, 1, 44), arcMat);
  const vArc = new THREE.Line(makeOrbArcGeometry(THREE, 1, 44), arcMat);
  vArc.rotation.z = Math.PI / 2;
  arcGroup.add(hArc);
  arcGroup.add(vArc);
  arcGroup.renderOrder = 9;
  scene.add(arcGroup);

  let orbAlpha = 0;
  let arcAlpha = 0;
  let hoveringOrb = false;
  let dragMode = null; // null | 'orbit' | 'pan' | 'light' | 'pinch'
  let lastOrbDownMs = 0;
  let lastX = 0, lastY = 0;
  let pinchDist0 = 0, pinchTarget0 = 1;
  const activePointers = new Map();

  function setHoverOrb(flag) {
    if (hoveringOrb === flag) return;
    hoveringOrb = flag;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('hero-inspect-hover-orb', flag && mode === 'unlocked');
    }
  }

  function setDraggingClass(flag) {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('hero-inspect-dragging', flag);
    }
  }

  function emitState() {
    if (typeof onStateChange === 'function') onStateChange(mode);
  }

  function getDistBounds() {
    const h = Math.max(0.5, size.y || 2.1);
    return { min: h * 0.22, max: h * 2.15 };
  }

  function clampLookTarget() {
    const h = Math.max(0.5, size.y || 2.1);
    const w = Math.max(0.4, size.x || 1.0);
    targetLook.x = clamp(targetLook.x, center.x - w * 0.65, center.x + w * 0.65);
    targetLook.y = clamp(targetLook.y, box.min.y + h * 0.14, box.min.y + h * 0.98);
    targetLook.z = clamp(targetLook.z, center.z - w * 0.65, center.z + w * 0.65);
  }

  function updateAnchorAndOrb(nowSec) {
    const h = Math.max(0.5, size.y || 2.1);
    const modelYaw = getModelYaw ? getModelYaw() : 0;
    lightAnglesToWorldDir(curAz, curEl, modelYaw, worldLightDir);

    camera.updateMatrixWorld();
    _invViewMat.setFromMatrix4(camera.matrixWorldInverse);
    viewLightDir.copy(worldLightDir).applyMatrix3(_invViewMat).normalize();

    _anchor.set(center.x, box.min.y + h * 0.78, center.z);
    const refDist = mode === 'unlocked' ? curDist : camera.position.distanceTo(_anchor);
    const orbDist = clamp(refDist * 0.34, h * 0.19, h * 0.38);
    lightGroup.position.copy(_anchor).addScaledVector(worldLightDir, orbDist);

    const baseScale = clamp(refDist * 0.014, 0.009, 0.022);
    const pulse = 1 + Math.sin(nowSec * 3.1) * 0.05;
    const hoverBoost = dragMode === 'light' ? 1.32 : (hoveringOrb ? 1.18 : 1.0);
    coreMesh.scale.setScalar(baseScale * hoverBoost);
    glowSprite.scale.setScalar(baseScale * 5.2 * pulse * hoverBoost);

    arcGroup.position.copy(_anchor);
    arcGroup.rotation.y = modelYaw;
    arcGroup.scale.setScalar(orbDist);
    // 水平弧跟随当前仰角缩放半径，视觉上贴合光球纬度线
    hArc.scale.setScalar(Math.max(0.05, Math.cos(curEl)));
    hArc.position.y = Math.sin(curEl);
    // 经线弧跟随当前方位角旋转
    vArc.rotation.y = curAz;
  }

  function hitTestOrb(clientX, clientY, isTouch) {
    if (mode !== 'unlocked' || !lightGroup.visible) return false;
    const rect = canvas.getBoundingClientRect();
    _proj.copy(lightGroup.position).project(camera);
    if (_proj.z < -1 || _proj.z > 1) return false;
    const sx = rect.left + (_proj.x * 0.5 + 0.5) * rect.width;
    const sy = rect.top + (-_proj.y * 0.5 + 0.5) * rect.height;
    const radius = isTouch ? 48 : 36;
    return Math.hypot(clientX - sx, clientY - sy) <= radius;
  }

  function unlock(currentCam) {
    if (mode === 'unlocked') return;
    const pos = currentCam?.pos ? _tmpPos.copy(currentCam.pos) : _tmpPos.copy(camera.position);
    const look = currentCam?.look ? _tmpLook.copy(currentCam.look) : _tmpLook.copy(curLook);
    const fov = currentCam?.fov ?? camera.fov;

    if (mode === 'returning') {
      // 从当前实时回归位置无缝接管，避免闪跳
      pos.copy(camera.position);
      look.copy(curLook);
      targetFov = curFov = camera.fov;
    } else {
      targetFov = curFov = fov;
    }

    _tmpOffset.copy(pos).sub(look);
    const dist = Math.max(getDistBounds().min, _tmpOffset.length());
    const pitch = clamp(Math.asin(clamp(_tmpOffset.y / dist, -1, 1)), ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
    const yaw = Math.atan2(_tmpOffset.x, _tmpOffset.z);

    curYaw = targetYaw = yaw;
    curPitch = targetPitch = pitch;
    curDist = targetDist = dist;
    curLook.copy(look);
    targetLook.copy(look);

    mode = 'unlocked';
    emitState();
  }

  function lock() {
    if (mode !== 'unlocked') return;
    retFromPos.copy(camera.position);
    retFromLook.copy(curLook);
    retFromFov = camera.fov;
    returnT = 0;
    dragMode = null;
    activePointers.clear();
    setHoverOrb(false);
    setDraggingClass(false);
    mode = 'returning';
    emitState();
  }

  function toggle(currentCam) {
    if (mode === 'unlocked') lock();
    else unlock(currentCam);
  }

  function update(dt, baseShot, nowSec) {
    const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
    const lightLerp = 1 - Math.exp(-safeDt * 13);
    curAz += (targetAz - curAz) * lightLerp;
    curEl += (targetEl - curEl) * lightLerp;

    if (mode === 'unlocked') {
      const k = 1 - Math.exp(-safeDt * 11);
      curYaw += (targetYaw - curYaw) * k;
      curPitch += (targetPitch - curPitch) * k;
      curDist += (targetDist - curDist) * k;
      curFov += (targetFov - curFov) * k;
      curLook.lerp(targetLook, k);

      const cosP = Math.cos(curPitch);
      camera.position.set(
        curLook.x + Math.sin(curYaw) * cosP * curDist,
        curLook.y + Math.sin(curPitch) * curDist,
        curLook.z + Math.cos(curYaw) * cosP * curDist
      );
      camera.lookAt(curLook);
      if (Math.abs(camera.fov - curFov) > 1e-4) {
        camera.fov = curFov;
        camera.updateProjectionMatrix();
      }
    } else if (mode === 'returning' && baseShot) {
      returnT = Math.min(1, returnT + safeDt / RETURN_DURATION);
      const ease = 1 - Math.pow(1 - returnT, 3);
      camera.position.lerpVectors(retFromPos, baseShot.pos, ease);
      curLook.lerpVectors(retFromLook, baseShot.look, ease);
      camera.lookAt(curLook);
      const nextFov = retFromFov + (baseShot.fov - retFromFov) * ease;
      if (Math.abs(camera.fov - nextFov) > 1e-4) {
        camera.fov = nextFov;
        camera.updateProjectionMatrix();
      }
      if (returnT >= 1) {
        mode = 'locked';
        emitState();
      }
    }

    // 淡入/淡出 3D 光球和辅助弧环
    const wantOrb = mode === 'unlocked' ? 1 : 0;
    const wantArc = (mode === 'unlocked' && (hoveringOrb || dragMode === 'light')) ? 1 : 0;
    orbAlpha += (wantOrb - orbAlpha) * (1 - Math.exp(-safeDt * (wantOrb ? 10 : 12)));
    arcAlpha += (wantArc - arcAlpha) * (1 - Math.exp(-safeDt * 12));

    updateAnchorAndOrb(nowSec || 0);

    if (orbAlpha > 0.01) {
      lightGroup.visible = true;
      coreMat.opacity = Math.min(1, orbAlpha * 0.94);
      glowMat.opacity = Math.min(1, orbAlpha * (dragMode === 'light' ? 0.85 : 0.62));
    } else {
      lightGroup.visible = false;
    }

    if (arcAlpha > 0.01) {
      arcGroup.visible = true;
      arcMat.opacity = arcAlpha * 0.36;
    } else {
      arcGroup.visible = false;
    }
  }

  function applyLightDrag(dx, dy) {
    const modelYaw = getModelYaw ? getModelYaw() : 0;
    const cosAz = Math.cos(targetAz + modelYaw);
    const sinAz = Math.sin(targetAz + modelYaw);
    // 计算角色前半球当前经度方向的切向量，确保从任意视角拖动光球都跟手不反向
    _tangentAz.set(cosAz, 0, -sinAz);
    _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const sign = _camRight.dot(_tangentAz) >= 0 ? 1 : -1;
    const sens = 0.0095;
    const next = clampLightAngles(targetAz + dx * sens * sign, targetEl - dy * sens);
    targetAz = next.az;
    targetEl = next.el;
  }

  function onPointerDown(e) {
    if (mode !== 'unlocked') return;
    const isTouch = e.pointerType === 'touch';
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch {}

    if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      pinchDist0 = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      pinchTarget0 = targetDist;
      dragMode = 'pinch';
      setDraggingClass(true);
      e.preventDefault();
      return;
    }

    lastX = e.clientX;
    lastY = e.clientY;

    if (e.button === 2) {
      dragMode = 'pan';
      setDraggingClass(true);
      e.preventDefault();
      return;
    }

    if (hitTestOrb(e.clientX, e.clientY, isTouch)) {
      const now = performance.now();
      if (now - lastOrbDownMs < 320) {
        resetLight(false);
        lastOrbDownMs = 0;
        dragMode = null;
        e.preventDefault();
        return;
      }
      lastOrbDownMs = now;
      dragMode = 'light';
      setHoverOrb(true);
      setDraggingClass(true);
      e.preventDefault();
      return;
    }

    dragMode = 'orbit';
    setDraggingClass(true);
    e.preventDefault();
  }

  function onPointerMove(e) {
    if (mode !== 'unlocked') return;
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (!dragMode) {
      setHoverOrb(hitTestOrb(e.clientX, e.clientY, e.pointerType === 'touch'));
      return;
    }

    if (dragMode === 'pinch' && activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const distNow = Math.max(10, Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y));
      const b = getDistBounds();
      targetDist = clamp(pinchTarget0 * (pinchDist0 / distNow), b.min, b.max);
      return;
    }

    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    if (dragMode === 'light') {
      applyLightDrag(dx, dy);
    } else if (dragMode === 'orbit') {
      targetYaw -= dx * 0.0082;
      targetPitch = clamp(targetPitch + dy * 0.0068, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
    } else if (dragMode === 'pan') {
      _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      const scale = targetDist * 0.0011;
      targetLook.addScaledVector(_camRight, -dx * scale);
      targetLook.addScaledVector(_camUp, dy * scale);
      clampLookTarget();
    }
  }

  function onPointerUp(e) {
    activePointers.delete(e.pointerId);
    try { canvas.releasePointerCapture(e.pointerId); } catch {}
    if (activePointers.size < 2 && dragMode === 'pinch') dragMode = null;
    if (activePointers.size === 0) {
      dragMode = null;
      setDraggingClass(false);
    }
  }

  function onWheel(e) {
    if (mode !== 'unlocked') return;
    e.preventDefault();
    e.stopPropagation();
    const b = getDistBounds();
    targetDist = clamp(targetDist * Math.exp(e.deltaY * 0.0011), b.min, b.max);
  }

  function onContextMenu(e) {
    if (mode === 'unlocked') e.preventDefault();
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && mode === 'unlocked') lock();
  }

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);

  function setLight(azDeg, elDeg, immediate = false) {
    const next = clampLightAngles(azDeg * DEG, elDeg * DEG);
    targetAz = next.az;
    targetEl = next.el;
    if (immediate) {
      curAz = targetAz;
      curEl = targetEl;
      updateAnchorAndOrb(performance.now() * 0.001);
    }
    return { azDeg: +(targetAz * RAD).toFixed(2), elDeg: +(targetEl * RAD).toFixed(2) };
  }

  function resetLight(immediate = false) {
    return setLight(DEFAULT_LIGHT_AZ * RAD, DEFAULT_LIGHT_EL * RAD, immediate);
  }

  function setOrbit({ yawDeg, pitchDeg, dist, lookY, immediate = false } = {}) {
    const b = getDistBounds();
    if (yawDeg != null) targetYaw = yawDeg * DEG;
    if (pitchDeg != null) targetPitch = clamp(pitchDeg * DEG, ORBIT_PITCH_MIN, ORBIT_PITCH_MAX);
    if (dist != null) targetDist = clamp(dist, b.min, b.max);
    if (lookY != null) {
      targetLook.y = lookY;
      clampLookTarget();
    }
    if (immediate) {
      curYaw = targetYaw;
      curPitch = targetPitch;
      curDist = targetDist;
      curLook.copy(targetLook);
      if (mode === 'unlocked') update(0.016, null, performance.now() * 0.001);
    }
  }

  function isMoving() {
    if (mode !== 'locked') return true;
    return Math.abs(targetAz - curAz) > 1e-4 || Math.abs(targetEl - curEl) > 1e-4 || orbAlpha > 0.01;
  }

  function getLightDirs() {
    return { worldDir: worldLightDir, viewDir: viewLightDir };
  }

  function state() {
    return {
      mode,
      azDeg: +(curAz * RAD).toFixed(2),
      elDeg: +(curEl * RAD).toFixed(2),
      targetAzDeg: +(targetAz * RAD).toFixed(2),
      targetElDeg: +(targetEl * RAD).toFixed(2),
      yawDeg: +(curYaw * RAD).toFixed(2),
      pitchDeg: +(curPitch * RAD).toFixed(2),
      dist: +curDist.toFixed(4),
      orbVisible: lightGroup.visible,
      lightDir: worldLightDir.toArray().map((v) => +v.toFixed(4)),
      cameraPos: camera.position.toArray().map((v) => +v.toFixed(4)),
    };
  }

  function dispose() {
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
    scene.remove(lightGroup);
    scene.remove(arcGroup);
    coreMesh.geometry.dispose();
    coreMat.dispose();
    glowTex.dispose();
    glowMat.dispose();
    hArc.geometry.dispose();
    vArc.geometry.dispose();
    arcMat.dispose();
  }

  return {
    unlock, lock, toggle, update, setLight, resetLight, setOrbit,
    isActive: () => mode !== 'locked',
    isUnlocked: () => mode === 'unlocked',
    isMoving, getLightDirs, state, dispose,
    orbPosition: () => lightGroup.position.clone(),
    getCameraDirToHead: () => _camDir.copy(camera.position).sub(_anchor).normalize(),
  };
}
