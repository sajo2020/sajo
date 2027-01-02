// LINE Login 前端輔助：state / nonce / PKCE。Channel secret 永遠不在前端。
const UNRESERVED = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';

export function randomToken(length = 43) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => UNRESERVED[byte % UNRESERVED.length]).join('');
}

export function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function pkceChallenge(codeVerifier) {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(codeVerifier),
  );
  return base64Url(new Uint8Array(digest));
}

// LINE 授權常經 LINE App 後以新分頁回跳，sessionStorage 不跨分頁共享，
// pending 必須存同源跨分頁的 localStorage；10 分鐘過期、回跳處理完即清除。
export const LINE_AUTH_STORAGE_KEY = 'sajo-line-auth';
export const LINE_AUTH_PENDING_TTL_MS = 10 * 60 * 1000;

function storageGet(storage) {
  try { return storage?.getItem(LINE_AUTH_STORAGE_KEY) ?? null; } catch { return null; }
}

function storageRemove(storage) {
  try { storage?.removeItem(LINE_AUTH_STORAGE_KEY); } catch { /* 忽略 */ }
}

export function clearLineAuthPending({ localStorage, sessionStorage } = {}) {
  storageRemove(localStorage);
  storageRemove(sessionStorage);
}

// 存 localStorage（跨分頁）；不可用時退回 sessionStorage（同分頁回跳仍可用）。
// 兩者都失敗回傳 false，呼叫端應中止登錄而非送出無法驗證的授權。
export function saveLineAuthPending({ localStorage, sessionStorage } = {}, pending, now = Date.now()) {
  const value = JSON.stringify({ ...pending, createdAt: now });
  for (const storage of [localStorage, sessionStorage]) {
    try {
      storage?.setItem(LINE_AUTH_STORAGE_KEY, value);
      if (storage?.getItem(LINE_AUTH_STORAGE_KEY) === value) return true;
    } catch { /* 試下一個 */ }
  }
  return false;
}

function parsePending(raw) {
  try {
    const pending = JSON.parse(raw);
    if (!pending || typeof pending !== 'object') return null;
    for (const field of ['state', 'nonce', 'codeVerifier', 'redirectUri']) {
      if (typeof pending[field] !== 'string' || !pending[field]) return null;
    }
    return pending;
  } catch {
    return null;
  }
}

// 讀 pending：先 localStorage；沒有才相容讀舊版 sessionStorage 一次
// （舊格式無 createdAt，接受本次回跳，處理完由呼叫端清除）。
// 過期或格式不正確一律清除並回傳 null，不放寬 state 比對（呼叫端嚴格比對）。
export function loadLineAuthPending({ localStorage, sessionStorage } = {}, now = Date.now()) {
  const localRaw = storageGet(localStorage);
  if (localRaw !== null) {
    const pending = parsePending(localRaw);
    const age = pending ? now - pending.createdAt : NaN;
    if (!pending || !Number.isFinite(age) || age < -60_000 || age > LINE_AUTH_PENDING_TTL_MS) {
      clearLineAuthPending({ localStorage, sessionStorage });
      return null;
    }
    return pending;
  }
  const sessionRaw = storageGet(sessionStorage);
  if (sessionRaw === null) return null;
  const pending = parsePending(sessionRaw);
  if (!pending) {
    storageRemove(sessionStorage);
    return null;
  }
  if (pending.createdAt !== undefined) {
    const age = now - pending.createdAt;
    if (!Number.isFinite(age) || age < -60_000 || age > LINE_AUTH_PENDING_TTL_MS) {
      clearLineAuthPending({ localStorage, sessionStorage });
      return null;
    }
  }
  return pending;
}

export function buildLineAuthorizeUrl({ channelId, redirectUri, state, nonce, codeChallenge }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: channelId,
    redirect_uri: redirectUri,
    scope: 'openid profile',
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  return `https://access.line.me/oauth2/v2.1/authorize?${params}`;
}
