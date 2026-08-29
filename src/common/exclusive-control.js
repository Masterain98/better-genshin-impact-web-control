export const EXCLUSIVE_PERMIT_MAX_MS = 250;
export const EXCLUSIVE_LEASE_MAX_MS = 3000;

export function leaseActive(now, enabled, leaseUntil) {
  return !!enabled && Number.isFinite(leaseUntil) && now < leaseUntil;
}

export function permitMatches(event, permit, now) {
  if (!permit || now >= permit.expiresAt || !permit.types?.includes(event.type)) return false;
  if (permit.code && event.code != null && permit.code !== event.code) return false;
  if (permit.button != null && event.button != null && permit.button !== event.button) return false;
  if (permit.positions?.length && event.clientX != null && !permit.positions.some((point) =>
    Math.abs(point.x - event.clientX) <= 2 && Math.abs(point.y - event.clientY) <= 2)) return false;
  if (permit.deltaX != null && event.deltaX != null && Math.abs(permit.deltaX - event.deltaX) > 1) return false;
  if (permit.deltaY != null && event.deltaY != null && Math.abs(permit.deltaY - event.deltaY) > 1) return false;
  return true;
}
