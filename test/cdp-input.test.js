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

test('relative input uses native CDP movement fields without a page shim', async () => {
  const { input, events } = createInput();
  await input.handleMouseMoveRelative({ sequence: 1, dx: -642, dy: 17 }, viewport, 1, 1);
  const firstMove = events.find((event) => event.method === 'Input.dispatchMouseEvent').params;
  events.length = 0;
  await input.handleMouseMoveRelative({ sequence: 2, dx: -642, dy: 17 }, viewport, 1, 1);
  const secondMove = events.find((event) => event.method === 'Input.dispatchMouseEvent').params;

  assert.deepEqual([firstMove.movementX, firstMove.movementY], [-642, 17]);
  assert.deepEqual([secondMove.movementX, secondMove.movementY], [-642, 17]);
  assert.notDeepEqual([firstMove.x, firstMove.y], [secondMove.x, secondMove.y]);
  assert.ok(firstMove.x >= 0 && firstMove.x <= 1920 && secondMove.x >= 0 && secondMove.x <= 1920);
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
