import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const cdpSource = readFileSync(new URL('../src/background/cdp-input.js', import.meta.url), 'utf8');
const workerSource = readFileSync(new URL('../src/background/service-worker.js', import.meta.url), 'utf8');
const shimSource = readFileSync(new URL('../src/content/foreground-relative-control.js', import.meta.url), 'utf8');
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));

test('foreground relative bridge is packaged for Chrome 125 and every matching frame', () => {
  assert.equal(manifest.version, '0.1.7');
  assert.equal(manifest.minimum_chrome_version, '125');
  const entry = manifest.content_scripts.find((item) =>
    item.js?.includes('src/content/foreground-relative-control.js'));
  assert.ok(entry);
  assert.equal(entry.world, 'MAIN');
  assert.equal(entry.run_at, 'document_start');
  assert.equal(entry.all_frames, true);
});

test('relative dispatch does not send undocumented movement fields', () => {
  const relativeBlock = cdpSource.slice(
    cdpSource.indexOf('async handleMouseMoveRelative'),
    cdpSource.indexOf('async uninstallForegroundRelativeBridges'),
  );
  assert.doesNotMatch(relativeBlock, /movementX\s*:/);
  assert.doesNotMatch(relativeBlock, /movementY\s*:/);
  assert.match(relativeBlock, /trusted_cdp_foreground_shim/);
  assert.match(relativeBlock, /relative_event_not_observed/);
});

test('minimal shim contains no background focus or lifecycle emulation', () => {
  const combined = `${cdpSource}\n${workerSource}\n${shimSource}`;
  assert.doesNotMatch(combined, /Page\.bringToFront|Target\.activateTarget/);
  assert.doesNotMatch(combined, /Emulation\.setFocusEmulationEnabled/);
  assert.doesNotMatch(shimSource, /visibilityState\s*[,)]\s*function|hasFocus\s*[,)]\s*function/);
  assert.doesNotMatch(shimSource, /visibilitychange.*dispatchEvent|pageshow.*dispatchEvent|requestPointerLock/);
  assert.match(shimSource, /nativeX/);
  assert.match(shimSource, /uninstall\(\)/);
});
