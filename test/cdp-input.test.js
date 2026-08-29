import assert from 'node:assert/strict';
import test from 'node:test';
import { CdpInput } from '../src/background/cdp-input.js';
import { buildInputStatus } from '../src/common/input-status.js';

const viewport = {
  logicalWidth: 1920,
  logicalHeight: 1080,
  cssLeft: 0,
  cssTop: 0,
  cssWidth: 1920,
  cssHeight: 1080,
};

function createInput() {
  const events = [];
  const logger = { info() {}, warn() {}, error() {} };
  const input = new CdpInput(1, logger);
  input.attached = true;
  input._send = async (method, params) => {
    events.push({ method, params });
  };
  return { input, events };
}

function createRelativeInput(overrides = {}) {
  const created = createInput();
  const { input } = created;
  input._foregroundStatus = async () => ({ tabActive: true, windowFocused: true, foreground: true });
  input._selectRelativeTarget = async () => ({
    sessionId: null,
    contextId: 7,
    frameId: 'top',
    inputScore: 6,
    area: 1920 * 1080,
    targetSource: 'pointer_lock',
    documentFocused: true,
    visibilityState: 'visible',
    pointerLocked: true,
  });
  input._eval = async (expression) => {
    if (expression.includes('.arm(')) {
      return {
        anchorX: 960,
        anchorY: 540,
        targetWidth: 1920,
        targetHeight: 1080,
        targetSource: 'pointer_lock',
        targetTag: 'CANVAS',
      };
    }
    if (expression.includes('.begin(')) return true;
    if (expression.includes('.finish(')) {
      const sequenceMatch = expression.match(/finish\((\d+)\)/);
      const sequence = Number(sequenceMatch?.[1] || 0);
      const requested = overrides.deltaForSequence?.(sequence) || overrides.delta || { x: -642, y: 17 };
      return overrides.observed || {
        observed: true,
        targetObserved: true,
        observedTrusted: true,
        observedDeltaX: requested.x,
        observedDeltaY: requested.y,
        documentFocused: true,
        visibilityState: 'visible',
        pointerLocked: true,
      };
    }
    return true;
  };
  return created;
}

test('atomic drag dispatches move, press, path and release in order', async () => {
  const { input, events } = createInput();
  const result = await input.handleMouseDrag({
    from: { x: 100, y: 200 },
    to: { x: 400, y: 500 },
    points: [{ x: 250, y: 300 }, { x: 400, y: 500 }],
    steps: 2,
    durationMs: 0,
  }, viewport, () => false);

  assert.equal(result.status, 'completed');
  assert.deepEqual([result.finalX, result.finalY], [400, 500]);
  assert.deepEqual(events.map((event) => event.params.type), [
    'mouseMoved', 'mousePressed', 'mouseMoved', 'mouseMoved', 'mouseReleased',
  ]);
  assert.deepEqual(
    [events.at(-1).params.x, events.at(-1).params.y],
    [400, 500],
  );
  assert.equal(input.dragging, false);
  assert.equal(input.pressedButtons.size, 0);
});

test('cancelled drag releases at the last reached point', async () => {
  const { input, events } = createInput();
  let cancellationChecks = 0;
  const result = await input.handleMouseDrag({
    from: { x: 100, y: 100 },
    to: { x: 500, y: 500 },
    points: [{ x: 200, y: 220 }, { x: 350, y: 360 }, { x: 500, y: 500 }],
    steps: 3,
    durationMs: 0,
  }, viewport, () => ++cancellationChecks > 1);

  assert.equal(result.status, 'cancelled');
  assert.deepEqual([result.finalX, result.finalY], [200, 220]);
  const release = events.at(-1).params;
  assert.equal(release.type, 'mouseReleased');
  assert.deepEqual([release.x, release.y], [200, 220]);
  assert.equal(input.dragging, false);
  assert.equal(input.pressedButtons.size, 0);
});

test('linear fallback reaches exact endpoint', async () => {
  const { input } = createInput();
  const result = await input.handleMouseDrag({
    from: { x: 10, y: 20 },
    to: { x: 310, y: 420 },
    steps: 5,
    durationMs: 0,
  }, viewport, () => false);

  assert.deepEqual(result, { status: 'completed', finalX: 310, finalY: 420 });
});

test('invalid drag paths are rejected before pressing the mouse', async () => {
  const { input, events } = createInput();
  const points = Array.from({ length: 61 }, (_, index) => ({ x: index, y: index }));
  await assert.rejects(
    input.handleMouseDrag({
      from: { x: 0, y: 0 },
      to: { x: 100, y: 100 },
      points,
      steps: 60,
      durationMs: 100,
    }, viewport, () => false),
    /1-60/,
  );
  assert.equal(events.length, 0);
});

test('input acknowledgements preserve sequence and execution result', () => {
  assert.deepEqual(
    buildInputStatus(
      { type: 'mouse_drag', sequence: 37 },
      'session-a',
      12,
      'cancelled',
      'viewport_changed',
      { finalX: 123.5, finalY: 456.25 },
    ),
    {
      type: 'input_status',
      sessionId: 'session-a',
      ackSequence: 37,
      status: 'cancelled',
      inputType: 'mouse_drag',
      viewportRevision: 12,
      finalX: 123.5,
      finalY: 456.25,
      error: 'viewport_changed',
    },
  );
});

test('relative input uses a bounded alternating anchor and verified shim delta', async () => {
  const { input, events } = createRelativeInput();
  for (let sequence = 1; sequence <= 100; sequence++) {
    const result = await input.handleMouseMoveRelative(
      { sequence, dx: -642, dy: 17 }, viewport, 1, 1,
    );
    assert.deepEqual([result.observedDeltaX, result.observedDeltaY], [-642, 17]);
  }
  const moves = events.filter((event) => event.method === 'Input.dispatchMouseEvent');
  assert.equal(moves.length, 100);
  assert.ok(moves.every((event) => !('movementX' in event.params) && !('movementY' in event.params)));
  assert.deepEqual(new Set(moves.map((event) => event.params.x)).size, 2);
  assert.ok(moves.every((event) => event.params.x >= 952 && event.params.x <= 968));
  assert.ok(moves.every((event) => event.params.y >= 536 && event.params.y <= 544));
  assert.equal(input.virtualCursor, null);
});

test('relative input fails when foreground or target observation is missing', async () => {
  const foreground = createRelativeInput().input;
  foreground._foregroundStatus = async () => ({ tabActive: false, windowFocused: true, foreground: false });
  await assert.rejects(
    foreground.handleMouseMoveRelative({ sequence: 1, dx: 10, dy: 0 }, viewport, 1, 1),
    /foreground_required/,
  );

  const missing = createRelativeInput({
    delta: { x: 10, y: 0 },
    observed: { observed: false, targetObserved: false, observedTrusted: false },
  }).input;
  await assert.rejects(
    missing.handleMouseMoveRelative({ sequence: 2, dx: 10, dy: 0 }, viewport, 1, 1),
    /relative_event_not_observed/,
  );
});

test('relative anchors are normalized for top, same-process and OOPIF frames', async () => {
  const { input } = createInput();
  assert.deepEqual(
    await input._dispatchAnchor({ sessionId: null, frameId: 'top' }, { anchorX: 30, anchorY: 40 }),
    { x: 30, y: 40 },
  );
  assert.deepEqual(
    await input._dispatchAnchor(
      { sessionId: null, frameId: 'same-process' },
      { anchorX: 30, anchorY: 40, topOffsetX: 100, topOffsetY: 200 },
    ),
    { x: 130, y: 240 },
  );
  assert.deepEqual(
    await input._dispatchAnchor({ sessionId: 'oopif-session', frameId: 'oopif' }, { anchorX: 30, anchorY: 40 }),
    { x: 30, y: 40 },
  );
});

test('duplicate key down is ignored until key up', async () => {
  const { input, events } = createInput();
  const message = { type: 'key_event', sequence: 41, action: 'down', physicalCode: 'KeyW', virtualKey: 87 };
  await input.handleKeyEvent(message);
  const dispatchedAfterFirst = events.filter((event) => event.method === 'Input.dispatchKeyEvent').length;
  await input.handleKeyEvent({ ...message, sequence: 42 });
  const dispatchedAfterDuplicate = events.filter((event) => event.method === 'Input.dispatchKeyEvent').length;
  await input.handleKeyEvent({ ...message, sequence: 43, action: 'up' });

  assert.equal(dispatchedAfterFirst, 1);
  assert.equal(dispatchedAfterDuplicate, 1);
  assert.equal(events.filter((event) => event.method === 'Input.dispatchKeyEvent').length, 2);
  assert.equal(input.pressedKeys.has('KeyW'), false);
});
