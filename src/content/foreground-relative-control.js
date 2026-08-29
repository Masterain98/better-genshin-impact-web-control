// Foreground-only relative mouse bridge.
// It never changes focus, visibility, lifecycle or Pointer Lock state. The bridge
// only exposes one requested movement delta while a trusted CDP mouse event is
// being dispatched, then reports what the target frame observed.
(() => {
  'use strict';

  const API_NAME = '__betterGIForegroundRelativeBridge';
  if (globalThis[API_NAME]?.version === 1) return;

  const mouseProto = globalThis.MouseEvent?.prototype;
  if (!mouseProto) return;
  const nativeX = Object.getOwnPropertyDescriptor(mouseProto, 'movementX');
  const nativeY = Object.getOwnPropertyDescriptor(mouseProto, 'movementY');
  const nativeValue = (descriptor, receiver) => {
    try { return descriptor?.get ? descriptor.get.call(receiver) : 0; } catch { return 0; }
  };

  const state = {
    relative: null,
    lastTrustedTarget: null,
    installed: false,
  };

  function connectedElement(value) {
    return value instanceof Element && value.isConnected;
  }

  function largestGameElement() {
    let best = null;
    let area = 0;
    for (const element of document.querySelectorAll('canvas,video')) {
      const rect = element.getBoundingClientRect();
      const nextArea = rect.width * rect.height;
      if (nextArea > area && rect.width >= 100 && rect.height >= 100) {
        best = element;
        area = nextArea;
      }
    }
    return best;
  }

  function selectTarget() {
    if (connectedElement(document.pointerLockElement)) {
      return { target: document.pointerLockElement, source: 'pointer_lock', score: 6 };
    }
    if (connectedElement(state.lastTrustedTarget)) {
      return { target: state.lastTrustedTarget, source: 'last_trusted_target', score: 5 };
    }
    const media = largestGameElement();
    if (media) {
      const rect = media.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      if (connectedElement(hit)) return { target: hit, source: 'media_center_hit', score: 4 };
      return { target: media, source: media.tagName === 'CANVAS' ? 'largest_canvas' : 'largest_video', score: 3 };
    }
    const center = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    if (connectedElement(center)) return { target: center, source: 'viewport_center_hit', score: 1 };
    return { target: document.documentElement, source: 'document_element', score: 0 };
  }

  function topOffset() {
    let current = window;
    let x = 0;
    let y = 0;
    try {
      while (current !== current.top) {
        const owner = current.frameElement;
        if (!owner) return null;
        const rect = owner.getBoundingClientRect();
        x += rect.left;
        y += rect.top;
        current = current.parent;
      }
      return { x, y };
    } catch {
      return null;
    }
  }

  function describe(selected = selectTarget()) {
    const rect = selected.target.getBoundingClientRect?.() || {
      left: 0, top: 0, width: innerWidth, height: innerHeight,
    };
    const offset = topOffset();
    return {
      ready: true,
      area: Math.max(0, rect.width * rect.height),
      inputScore: selected.score,
      targetSource: selected.source,
      targetTag: selected.target.tagName || 'UNKNOWN',
      anchorX: rect.left + rect.width / 2,
      anchorY: rect.top + rect.height / 2,
      targetWidth: rect.width,
      targetHeight: rect.height,
      topOffsetX: offset?.x,
      topOffsetY: offset?.y,
      documentFocused: document.hasFocus(),
      visibilityState: document.visibilityState,
      pointerLocked: !!document.pointerLockElement,
    };
  }

  function matchesTarget(event, target) {
    const eventTarget = event.target;
    return eventTarget === target ||
      (eventTarget instanceof Node && target.contains?.(eventTarget)) ||
      (target instanceof Node && eventTarget?.contains?.(target));
  }

  function capture(event) {
    if (event.isTrusted && connectedElement(event.target)) state.lastTrustedTarget = event.target;
    const relative = state.relative;
    if (!relative?.dispatching || (event.type !== 'mousemove' && event.type !== 'pointermove')) return;
    relative.eventTypes.push(event.type);
    if (matchesTarget(event, relative.target)) {
      relative.targetObserved = true;
      relative.observedDeltaX = event.movementX;
      relative.observedDeltaY = event.movementY;
      relative.observedTrusted = event.isTrusted;
      relative.observedTargetTag = event.target?.tagName || 'UNKNOWN';
    }
  }

  function install() {
    if (state.installed) return;
    Object.defineProperty(mouseProto, 'movementX', {
      configurable: true,
      enumerable: nativeX?.enumerable ?? true,
      get() {
        return state.relative?.dispatching ? state.relative.dx : nativeValue(nativeX, this);
      },
    });
    Object.defineProperty(mouseProto, 'movementY', {
      configurable: true,
      enumerable: nativeY?.enumerable ?? true,
      get() {
        return state.relative?.dispatching ? state.relative.dy : nativeValue(nativeY, this);
      },
    });
    window.addEventListener('pointermove', capture, { capture: true, passive: true });
    window.addEventListener('mousemove', capture, { capture: true, passive: true });
    state.installed = true;
  }

  const api = {
    version: 1,
    status() {
      return describe();
    },
    arm(sequence, dx, dy) {
      if (!Number.isInteger(sequence) || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
      const selected = selectTarget();
      state.relative = {
        sequence, dx, dy, target: selected.target, targetSource: selected.source,
        dispatching: false, targetObserved: false, observedTrusted: false,
        observedDeltaX: null, observedDeltaY: null, observedTargetTag: null, eventTypes: [],
      };
      return describe(selected);
    },
    begin(sequence) {
      if (state.relative?.sequence !== sequence) return false;
      state.relative.dispatching = true;
      return true;
    },
    end(sequence) {
      if (state.relative?.sequence !== sequence) return false;
      state.relative.dispatching = false;
      return true;
    },
    finish(sequence) {
      const relative = state.relative?.sequence === sequence ? state.relative : null;
      const result = relative ? {
        observed: relative.targetObserved && relative.observedTrusted,
        targetObserved: relative.targetObserved,
        observedTrusted: relative.observedTrusted,
        observedDeltaX: relative.observedDeltaX,
        observedDeltaY: relative.observedDeltaY,
        targetSource: relative.targetSource,
        targetTag: relative.observedTargetTag || relative.target?.tagName || 'UNKNOWN',
        eventTypes: [...relative.eventTypes],
        documentFocused: document.hasFocus(),
        visibilityState: document.visibilityState,
        pointerLocked: !!document.pointerLockElement,
      } : { observed: false, targetObserved: false, observedTrusted: false };
      state.relative = null;
      return result;
    },
    clear() {
      state.relative = null;
      return true;
    },
    uninstall() {
      state.relative = null;
      window.removeEventListener('pointermove', capture, true);
      window.removeEventListener('mousemove', capture, true);
      if (nativeX) Object.defineProperty(mouseProto, 'movementX', nativeX);
      else delete mouseProto.movementX;
      if (nativeY) Object.defineProperty(mouseProto, 'movementY', nativeY);
      else delete mouseProto.movementY;
      state.installed = false;
      try { delete globalThis[API_NAME]; } catch { /* non-critical */ }
      return true;
    },
  };

  install();
  Object.defineProperty(globalThis, API_NAME, { value: api, configurable: true });
})();
