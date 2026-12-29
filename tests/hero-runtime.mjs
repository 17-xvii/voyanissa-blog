import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHeroQuality } from '../source/js/hero/quality.js';
import { createCharacterAnimator } from '../source/js/hero/character.js';
import { createCharacterPhysics } from '../source/js/hero/physics.js';

test('pixel budget and adaptive reductions do not alter viewport framing', () => {
  const desktop = createHeroQuality({ devicePixelRatio: 2 });
  assert.equal(desktop.resize(1280, 800), 1.5);
  assert.equal(desktop.bloom, true);
  assert.equal(desktop.outline, true);
  assert.equal(desktop.fullPhysics, true);
  const phone = createHeroQuality({ devicePixelRatio: 3, compact: true });
  assert.equal(phone.resize(390, 844), 1.25);
  assert.equal(phone.bloom, false);
  assert.equal(phone.fullPhysics, false);
  for (let i = 0; i < 100; i++) assert.equal(desktop.sample(33, false), false);
  assert.equal(desktop.pixelRatio, 1.5, 'idle 30fps must not trigger a quality reduction');
  for (let i = 0; i < 90; i++) desktop.sample(33, true);
  assert.equal(desktop.pixelRatio, 1.275);
  assert.equal(desktop.fullPhysics, false, 'first reduction dials back full skirt physics');
  for (let i = 0; i < 180; i++) desktop.sample(33, true);
  assert.equal(desktop.snapshot().reductions, 2, 'adaptation must be bounded');
  assert.equal(desktop.bloom, false, 'second reduction disables bloom for sustained framerate');
  const standard = createHeroQuality({ devicePixelRatio: 1 });
  assert.equal(standard.resize(1280, 800), 1, 'standard density screens retain their native resolution');
});

test('static pose is applied once; interpolation, blink and dynamic bone whitelist work', () => {
  let writes = 0;
  const bone = { name: 'hand', rotation: { x: 0, y: 0, z: 0, set(...v) { this.value = v; writes++; } }, updateMatrix() {}, matrixAutoUpdate: true };
  const hairRoot = { name: '左f_1', rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, updateMatrix() {}, matrixAutoUpdate: true };
  const hairBone = { name: '左f_2', rotation: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, updateMatrix() {}, matrixAutoUpdate: true };
  const values = [0, 0];
  const actor = {
    boneMap: new Map([['hand', bone], ['左f_1', hairRoot], ['左f_2', hairBone]]),
    restRot: new Map([['hand', { x: .1, y: 0, z: 0 }], ['左f_1', { x: 0, y: 0, z: 0 }], ['左f_2', { x: 0, y: 0, z: 0 }]]),
    morphMeshes: [{ morphTargetDictionary: { 'まばたき': 0, SmileSoft: 1 }, morphTargetInfluences: values }],
  };
  const animator = createCharacterAnimator(actor), pose = { hand: [10, 20, 30] };
  animator.pose(pose, pose, 0);
  for (let i = 0; i < 100; i++) animator.pose(pose, pose, i / 100);
  assert.equal(writes, 1);
  const next = { hand: [20, 40, 60] };
  animator.pose(pose, next, .5);
  assert.equal(writes, 2);
  assert.ok(Math.abs(bone.rotation.value[0] - (.1 + 15 * Math.PI / 180)) < 1e-12);
  animator.morph({ SmileSoft: .2 }, { SmileSoft: .8 }, .5, .7);
  assert.ok(Math.abs(values[1] - .5) < 1e-12);
  assert.equal(values[0], .7);
  animator.morph(undefined, undefined, 0, 0);
  assert.deepEqual(values, [0, 0], 'removed custom morph channels must reset');
  animator.freezeStaticBones(['左f_2']);
  assert.equal(bone.matrixAutoUpdate, false);
  assert.equal(hairBone.matrixAutoUpdate, true, 'whitelisted physics bones remain live');
  animator.pose(next, next, 0);
  assert.equal(writes, 3, 'debug pose changes must still work after local matrices are frozen');

  const physics = createCharacterPhysics(actor);
  assert.ok(physics.getActiveBoneNames().includes('左f_2'));
  physics.update({ dt: 0.016, time: 1.5, turn: 0.5, pointerX: 0.2, pointerY: -0.1, fullPhysics: true });
  assert.ok(Math.abs(hairBone.rotation.z) > 0, 'hair physics bone updates smoothly over time');
});
