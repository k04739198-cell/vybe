import { SOCKET_SERVER_URL } from './socket';

const DEVICE_ID_KEY = 'vybe_device_id';
const REF_CODE_KEY = 'vybe_ref_code';
const REF_VISITED_KEY = 'vybe_ref_visited';

let visitDispatchedRef: string | null = null;

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function sanitizeRefCode(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);
  return /^[a-z0-9_-]{1,40}$/.test(cleaned) ? cleaned : '';
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (!existing) {
      existing = generateUuid();
      window.localStorage.setItem(DEVICE_ID_KEY, existing);
    }
    return existing;
  } catch {
    return '';
  }
}

export function getReferralAuth(): { deviceId?: string; refCode?: string } {
  if (typeof window === 'undefined') return {};
  try {
    const deviceId = getOrCreateDeviceId();
    const storedRef = sanitizeRefCode(window.sessionStorage.getItem(REF_CODE_KEY));
    const result: { deviceId?: string; refCode?: string } = {};
    if (deviceId) result.deviceId = deviceId;
    if (storedRef) result.refCode = storedRef;
    return result;
  } catch {
    return {};
  }
}

export function initReferralTracking(): void {
  if (typeof window === 'undefined') return;

  const deviceId = getOrCreateDeviceId();
  let activeRef = '';

  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = sanitizeRefCode(params.get('ref'));
    if (fromQuery) {
      window.sessionStorage.setItem(REF_CODE_KEY, fromQuery);
      activeRef = fromQuery;
    } else {
      activeRef = sanitizeRefCode(window.sessionStorage.getItem(REF_CODE_KEY));
    }
  } catch {
    return;
  }

  if (!deviceId || !activeRef) return;

  try {
    const alreadyVisited = window.sessionStorage.getItem(REF_VISITED_KEY);
    if (alreadyVisited === activeRef || visitDispatchedRef === activeRef) {
      return;
    }
    visitDispatchedRef = activeRef;
    window.sessionStorage.setItem(REF_VISITED_KEY, activeRef);
  } catch {
    // Proceed cleanly even if sessionStorage write fails
  }

  fetch(`${SOCKET_SERVER_URL}/api/ref/visit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, refCode: activeRef }),
  }).catch(() => {
    // Non-blocking attribution ping
  });
}
