import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leaseActive, permitMatches } from '../src/common/exclusive-control.js';

const exclusiveSource = readFileSync(new URL('../src/content/exclusive-control.js', import.meta.url), 'utf8');

test('exclusive control is disabled by default and lease expires after three seconds', () => {
  assert.equal(leaseActive(0, false, 3000), false);
  assert.equal(leaseActive(2999, true, 3000), true);
  assert.equal(leaseActive(3000, true, 3000), false);
});

test('permit is bound to type, key and expiry', () => {
  const permit = { types: ['keydown'], code: 'KeyW', expiresAt: 250 };
  assert.equal(permitMatches({ type: 'keydown', code: 'KeyW' }, permit, 249), true);
  assert.equal(permitMatches({ type: 'keydown', code: 'KeyA' }, permit, 249), false);
  assert.equal(permitMatches({ type: 'keyup', code: 'KeyW' }, permit, 249), false);
  assert.equal(permitMatches({ type: 'keydown', code: 'KeyW' }, permit, 250), false);
});

test('coordinate and wheel permits cannot be borrowed by nearby unrelated input', () => {
  const pointer = { types: ['mousedown'], button: 0, positions: [{ x: 960, y: 540 }], expiresAt: 100 };
  assert.equal(permitMatches({ type: 'mousedown', button: 0, clientX: 960, clientY: 540 }, pointer, 1), true);
  assert.equal(permitMatches({ type: 'mousedown', button: 0, clientX: 970, clientY: 540 }, pointer, 1), false);
  const wheel = { types: ['wheel'], deltaY: 120, expiresAt: 100 };
  assert.equal(permitMatches({ type: 'wheel', deltaY: -120 }, wheel, 1), false);
});

test('exclusive control does not emulate background focus or pointer lock', () => {
  assert.doesNotMatch(exclusiveSource, /setFocusEmulationEnabled|setWebLifecycleState|setIdleOverride/);
  assert.doesNotMatch(exclusiveSource, /Document\.prototype|MouseEvent\.prototype|pointerLockElement/);
  assert.doesNotMatch(exclusiveSource, /backgroundEnabled|virtualPointerLock|visibilityState/);
});
