// Runs in the page MAIN world at document_start. It implements only the
// optional BetterGI exclusive-input lease; it does not alter page focus,
// visibility, lifecycle, Pointer Lock, or mouse movement semantics.
(() => {
  if (globalThis.__betterGIInputBridge) return;

  const BLOCKED_TYPES = new Set([
    'pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'pointerover', 'pointerout',
    'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'auxclick', 'wheel', 'contextmenu',
    'keydown', 'keyup', 'keypress', 'beforeinput',
    'touchstart', 'touchmove', 'touchend', 'touchcancel',
    'dragstart', 'drag', 'dragend', 'dragenter', 'dragleave', 'dragover', 'drop',
  ]);
  const state = {
    exclusiveEnabled: false,
    leaseUntil: 0,
    permit: null,
    blocked: Object.create(null),
    overlay: null,
  };

  const activeLease = () => state.exclusiveEnabled && performance.now() < state.leaseUntil;

  function eventMatchesPermit(event, permit) {
    if (!permit || performance.now() >= permit.expiresAt || !permit.types.includes(event.type)) return false;
    if (permit.code && 'code' in event && event.code !== permit.code) return false;
    if (permit.button != null && 'button' in event && event.button !== permit.button) return false;
    if (permit.positions?.length && 'clientX' in event && !permit.positions.some((point) =>
      Math.abs(event.clientX - point.x) <= 2 && Math.abs(event.clientY - point.y) <= 2)) return false;
    if (permit.deltaX != null && 'deltaX' in event && Math.abs(event.deltaX - permit.deltaX) > 1) return false;
    if (permit.deltaY != null && 'deltaY' in event && Math.abs(event.deltaY - permit.deltaY) > 1) return false;
    return true;
  }

  function capture(event) {
    if (!activeLease() || eventMatchesPermit(event, state.permit)) return;
    state.blocked[event.type] = (state.blocked[event.type] || 0) + 1;
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
  }

  for (const type of BLOCKED_TYPES) {
    window.addEventListener(type, capture, { capture: true, passive: false });
  }

  function showOverlay(show) {
    if (!show) {
      state.overlay?.remove();
      state.overlay = null;
      return;
    }
    if (state.overlay?.isConnected || !document.documentElement) return;
    const el = document.createElement('div');
    el.textContent = 'BetterGI 独占控制中，可从扩展 Popup 解除';
    el.dataset.betterGiExclusive = 'true';
    Object.assign(el.style, {
      position: 'fixed', zIndex: '2147483647', top: '12px', left: '50%', transform: 'translateX(-50%)',
      padding: '7px 12px', borderRadius: '7px', background: 'rgba(15,23,42,.88)', color: '#e2e8f0',
      font: '12px/1.4 system-ui,sans-serif', pointerEvents: 'none', userSelect: 'none',
    });
    document.documentElement.appendChild(el);
    state.overlay = el;
  }

  const api = {
    configure({ exclusiveEnabled = false } = {}) {
      state.exclusiveEnabled = !!exclusiveEnabled;
      if (!state.exclusiveEnabled) {
        state.leaseUntil = 0;
        state.permit = null;
      }
      showOverlay(activeLease());
      return api.status();
    },
    renewLease(durationMs = 3000) {
      if (!state.exclusiveEnabled) return api.status();
      state.leaseUntil = performance.now() + Math.max(1, Math.min(3000, durationMs));
      showOverlay(true);
      return api.status();
    },
    clear() {
      state.exclusiveEnabled = false;
      state.leaseUntil = 0;
      state.permit = null;
      showOverlay(false);
      return api.status();
    },
    permit(value) {
      state.permit = {
        ...value,
        expiresAt: performance.now() + Math.min(250, Math.max(1, value.ttlMs || 250)),
      };
      return true;
    },
    revoke(sequence) {
      if (state.permit?.sequence === sequence) state.permit = null;
    },
    status() {
      return {
        ready: true,
        exclusiveControlEnabled: activeLease(),
        exclusiveLeaseRemainingMs: Math.max(0, state.leaseUntil - performance.now()),
        blockedInputCount: Object.values(state.blocked).reduce((sum, count) => sum + count, 0),
        blockedByType: { ...state.blocked },
      };
    },
  };

  Object.defineProperty(globalThis, '__betterGIInputBridge', { value: api, configurable: true });
  setInterval(() => showOverlay(activeLease()), 250);
})();
