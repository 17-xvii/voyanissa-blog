import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeroQuality } from '../source/js/hero/quality.js';
import { createCharacterAnimator } from '../source/js/hero/character.js';
import { createCharacterPhysics } from '../source/js/hero/physics.js';
import { createPmxMaterials } from '../source/js/hero/materials.js';
import { clampLightAngles, lightAnglesToWorldDir } from '../source/js/hero/inspect.js';

test('pixel budget preserves native 2K sharpness within 4.8M cap and adapts cleanly', () => {
  const desktop = createHeroQuality({ devicePixelRatio: 2 });
  assert.equal(desktop.resize(1280, 800), 2, 'standard HiDPI stays sharp at 2x (4.10M px)');
  assert.equal(desktop.motionBlurMax, 0, 'scroll motion blur must stay disabled');
  assert.equal(desktop.fullPhysics, true);
  assert.equal(desktop.snapshot().activeFpsCap, 120);
  assert.equal(desktop.snapshot().idleFpsCap, 60);
  const qhd = createHeroQuality({ devicePixelRatio: 1 });
  assert.equal(qhd.resize(2560, 1440), 1, '2K screen must never downscale below native 1.0x');
  const qhdHi = createHeroQuality({ devicePixelRatio: 1.5 });
  assert.equal(qhdHi.resize(1920, 1040), 1.5, '1920x1040 @ DPR 1.5 stays full 2880x1560 (4.49M px)');
  const phone = createHeroQuality({ devicePixelRatio: 3, compact: true });
  assert.equal(phone.resize(390, 844), 1.5);
  assert.equal(phone.fullPhysics, false);
  for (let i = 0; i < 100; i++) assert.equal(desktop.sample(33, false), false);
  assert.equal(desktop.pixelRatio, 2, 'idle frames must not trigger a quality reduction');
  for (let i = 0; i < 90; i++) desktop.sample(33, true);
  assert.equal(desktop.pixelRatio, 1.7);
  assert.equal(desktop.fullPhysics, false, 'first reduction dials back extra physics');
  for (let i = 0; i < 180; i++) desktop.sample(33, true);
  assert.equal(desktop.snapshot().reductions, 2, 'adaptation must be bounded');
});

test('static pose is cached, all bone matrices stay frozen for manual update, and physics skips q_* skirt bones', () => {
  let writes = 0, hairUpdates = 0;
  const bone = { name: 'hand', rotation: { x: 0, y: 0, z: 0, set(...v) { this.value = v; writes++; } }, updateMatrix() {}, matrixAutoUpdate: true };
  const hairRoot = { name: '左f_1', rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, updateMatrix() {}, matrixAutoUpdate: true };
  const hairBone = { name: '左f_2', rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, updateMatrix() { hairUpdates++; }, matrixAutoUpdate: true };
  const hairSkip = { name: '左f_3', rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, updateMatrix() {}, matrixAutoUpdate: true };
  const skirtBone = { name: 'q_2_4', rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, updateMatrix() {}, matrixAutoUpdate: true };
  const values = [0, 0, 0];
  const actor = {
    boneMap: new Map([['hand', bone], ['左f_1', hairRoot], ['左f_2', hairBone], ['左f_3', hairSkip], ['q_2_4', skirtBone]]),
    restRot: new Map([['hand', { x: .1, y: 0, z: 0 }], ['左f_1', { x: 0, y: 0, z: 0 }], ['左f_2', { x: 0, y: 0, z: 0 }], ['左f_3', { x: 0, y: 0, z: 0 }], ['q_2_4', { x: 0, y: 0, z: 0 }]]),
    morphMeshes: [{ morphTargetDictionary: { 'まばたき': 0, '口角上げ': 1, '笑い': 2 }, morphTargetInfluences: values }],
  };
  const animator = createCharacterAnimator(actor), pose = { hand: [10, 20, 30] };
  animator.pose(pose, pose, 0);
  for (let i = 0; i < 100; i++) animator.pose(pose, pose, i / 100);
  assert.equal(writes, 1);
  const next = { hand: [20, 40, 60] };
  animator.pose(pose, next, .5);
  assert.equal(writes, 2);
  assert.ok(Math.abs(bone.rotation.value[0] - (.1 + 15 * Math.PI / 180)) < 1e-12);
  animator.morph({ '口角上げ': .4, '笑い': .1 }, { '口角上げ': .6, '笑い': .2 }, .5, .7);
  assert.ok(Math.abs(values[1] - .5) < 1e-12);
  assert.ok(Math.abs(values[2] - .15) < 1e-12);
  assert.equal(values[0], .7);
  animator.morph(undefined, undefined, 0, 0);
  assert.deepEqual(values, [0, 0, 0], 'removed custom morph channels must reset');

  const physics = createCharacterPhysics(actor);
  const active = physics.getActiveBoneNames();
  assert.ok(active.includes('左f_2'), 'step=2 chain drives even-indexed hair bones');
  assert.ok(!active.includes('左f_3'), 'step=2 chain skips odd-indexed hair bones');
  assert.ok(!active.includes('q_2_4'), 'inner fitted skirt grid bones must stay untouched');
  animator.freezeStaticBones();
  assert.equal(bone.matrixAutoUpdate, false);
  assert.equal(skirtBone.matrixAutoUpdate, false);
  assert.equal(hairBone.matrixAutoUpdate, false, 'manual updateMatrix() avoids redundant compose()');
  const before = hairUpdates;
  physics.update({ dt: 0.016, time: 1.5, turn: 0.5, pointerX: 0.2, fullPhysics: true });
  assert.equal(hairUpdates, before + 1, 'physics explicitly calls updateMatrix() on driven bones');
  assert.ok(Math.abs(hairBone.rotation.z) > 0, 'hair physics bone updates smoothly over time');
  animator.pose(next, next, 0);
  assert.equal(writes, 3, 'debug pose changes must still work after local matrices are frozen');
});

test('createPmxMaterials exports volumetric uniforms, setLightDir, and setSmile', () => {
  const mats = createPmxMaterials({}, {});
  assert.equal(typeof mats.setSmile, 'function');
  assert.equal(typeof mats.setLightDir, 'function');
  assert.equal(mats.setSmile(0.8, 28), 0.8);
  assert.equal(mats.setSmile(1, 30), 1);
  assert.ok(mats.shared.uTime, 'shared time uniform must exist');
  assert.ok(mats.shared.uKeyDir, 'shared key light uniform must exist');
  assert.ok(mats.shared.uKeyViewDir, 'shared view key light uniform must exist');
  assert.ok(mats.shared.uFaceCenter, 'shared face center uniform must exist');
  assert.ok(mats.shared.uFaceForward, 'shared face forward uniform must exist');
  mats.setLightDir({ x: 3, y: 4, z: 0 }, { x: 0, y: 0, z: 2 });
  assert.ok(Math.abs(mats.shared.uKeyDir.value.x - 0.6) < 1e-12);
  assert.ok(Math.abs(mats.shared.uKeyDir.value.y - 0.8) < 1e-12);
  assert.ok(Math.abs(mats.shared.uKeyViewDir.value.z - 1) < 1e-12);
});

test('inspect hemisphere math clamps to front 180x180 and rotates with modelYaw', () => {
  const deg = Math.PI / 180;
  const minBound = clampLightAngles(-180 * deg, -100 * deg);
  assert.ok(Math.abs(minBound.az + 90 * deg) < 1e-12);
  assert.ok(Math.abs(minBound.el + 85 * deg) < 1e-12);
  const maxBound = clampLightAngles(140 * deg, 95 * deg);
  assert.ok(Math.abs(maxBound.az - 90 * deg) < 1e-12);
  assert.ok(Math.abs(maxBound.el - 85 * deg) < 1e-12);

  const front = lightAnglesToWorldDir(0, 0, 0);
  assert.ok(Math.abs(front.x) < 1e-12 && Math.abs(front.y) < 1e-12 && Math.abs(front.z - 1) < 1e-12);

  const turned = lightAnglesToWorldDir(0, 0, Math.PI / 2);
  assert.ok(Math.abs(turned.x - 1) < 1e-12 && Math.abs(turned.z) < 1e-12);

  const diag = lightAnglesToWorldDir(45 * deg, 30 * deg, -30 * deg);
  const len = Math.hypot(diag.x, diag.y, diag.z);
  assert.ok(Math.abs(len - 1) < 1e-12, 'world light direction must stay unit length');
});
