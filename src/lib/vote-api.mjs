import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { VALID_ACTIONS } from './votes.mjs';

export const VOTER_COOKIE_NAME = 'rm_voter';
const VOTER_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year
const MAX_BATCH_IDS = 100;
const MAX_BODY_BYTES = 1024;
const VOTER_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function hashIdentifier(secret, prefix, raw) {
  return createHmac('sha256', secret).update(`${prefix}:${raw}`).digest('hex');
}

export function signVoterId(voterId, secret) {
  const sig = createHmac('sha256', secret).update(`cookie:${voterId}`).digest('base64url');
  return `${voterId}.${sig}`;
}

export function verifyVoterCookie(value, secret) {
  if (typeof value !== 'string') return null;
  const dot = value.indexOf('.');
  if (dot <= 0) return null;
  const voterId = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!VOTER_ID_RE.test(voterId) || !sig) return null;
  const expected = createHmac('sha256', secret).update(`cookie:${voterId}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  return timingSafeEqual(a, b) ? voterId : null;
}

export function parseCookies(header) {
  const result = {};
  if (typeof header !== 'string' || !header) return result;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const rawVal = part.slice(eq + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(rawVal);
    } catch {
      result[name] = rawVal;
    }
  }
  return result;
}

export function extractClientIp(headers = {}) {
  const vercelFwd = headers['x-vercel-forwarded-for'];
  const realIp = headers['x-real-ip'];
  const forwarded = headers['x-forwarded-for'];
  const candidate = (typeof vercelFwd === 'string' && vercelFwd)
    || (typeof realIp === 'string' && realIp)
    || (typeof forwarded === 'string' && forwarded)
    || '';
  const first = candidate.split(',')[0]?.trim();
  return first || null;
}

export function isSameOrigin(headers = {}) {
  const origin = headers.origin;
  if (!origin) return true;
  const host = headers['x-forwarded-host'] || headers.host;
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === String(host).toLowerCase();
  } catch {
    return false;
  }
}

function isSecureRequest(headers = {}, explicitSecure) {
  if (typeof explicitSecure === 'boolean') return explicitSecure;
  const proto = headers['x-forwarded-proto'];
  if (typeof proto === 'string') return proto.split(',')[0].trim() === 'https';
  const host = String(headers.host || '');
  return !host.startsWith('localhost') && !host.startsWith('127.0.0.1');
}

function buildVoterCookieHeader(voterId, secret, secure) {
  const parts = [
    `${VOTER_COOKIE_NAME}=${encodeURIComponent(signVoterId(voterId, secret))}`,
    'Path=/',
    `Max-Age=${VOTER_COOKIE_MAX_AGE}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Cookie');
  for (const [key, value] of Object.entries(extraHeaders)) {
    res.setHeader(key, value);
  }
  res.end(body);
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Body too large'), { statusCode: 413 });
    }
    return JSON.parse(req.body);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Body too large'), { statusCode: 413 });
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) throw Object.assign(new Error('Empty body'), { statusCode: 400 });
  return JSON.parse(raw);
}

function parseQueryIds(req) {
  const url = new URL(req.url || '/', 'http://localhost');
  const raw = url.searchParams.get('ids');
  if (!raw) return [];
  const seen = new Set();
  const ids = [];
  for (const part of raw.split(',')) {
    const id = part.trim();
    if (!id) continue;
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

/**
 * Create a Node.js (req, res) handler for GET and POST /api/votes/.
 */
export function createVoteHandler({
  store,
  validIds,
  secret,
  rateLimit = { ipMax: 30, voterMax: 20, windowSeconds: 60, ttlSeconds: 600 },
  isSecure,
}) {
  return async function voteHandler(req, res) {
    try {
      if (!store || !secret) {
        return sendJson(res, 503, { error: 'storage_unavailable' });
      }

      const method = (req.method || 'GET').toUpperCase();
      const headers = req.headers || {};

      if (method === 'GET') {
        const ids = parseQueryIds(req);
        if (ids.length === 0 || ids.length > MAX_BATCH_IDS) {
          return sendJson(res, 400, { error: 'invalid_ids' });
        }
        for (const id of ids) {
          if (!validIds.has(id)) {
            return sendJson(res, 400, { error: 'unknown_work', id });
          }
        }
        const cookies = parseCookies(headers.cookie);
        const voterId = verifyVoterCookie(cookies[VOTER_COOKIE_NAME], secret);
        const voterHash = voterId ? hashIdentifier(secret, 'voter', voterId) : null;
        const { counts, myVotes } = await store.getVotes({ ids, voterHash });
        const votes = {};
        for (const id of ids) {
          votes[id] = {
            up: counts[id]?.up ?? 0,
            down: counts[id]?.down ?? 0,
            myVote: myVotes[id] ?? 0,
          };
        }
        return sendJson(res, 200, { votes });
      }

      if (method === 'POST') {
        if (!isSameOrigin(headers)) {
          return sendJson(res, 403, { error: 'invalid_origin' });
        }

        let payload;
        try {
          payload = await readJsonBody(req);
        } catch (err) {
          const code = err?.statusCode === 413 ? 413 : 400;
          return sendJson(res, code, { error: code === 413 ? 'payload_too_large' : 'invalid_json' });
        }

        const id = typeof payload?.id === 'string' ? payload.id.trim() : '';
        const action = typeof payload?.action === 'string' ? payload.action.trim() : '';
        if (!id || !validIds.has(id)) {
          return sendJson(res, 400, { error: 'unknown_work' });
        }
        if (!VALID_ACTIONS.has(action)) {
          return sendJson(res, 400, { error: 'invalid_action' });
        }

        const cookies = parseCookies(headers.cookie);
        let voterId = verifyVoterCookie(cookies[VOTER_COOKIE_NAME], secret);
        let issuedCookie = false;
        if (!voterId) {
          const clientId = typeof payload?.clientId === 'string' ? payload.clientId.trim() : '';
          voterId = VOTER_ID_RE.test(clientId) ? clientId.toLowerCase() : randomUUID();
          issuedCookie = true;
        }
        const voterHash = hashIdentifier(secret, 'voter', voterId);

        const clientIp = extractClientIp(headers);
        if (clientIp && rateLimit.ipMax > 0) {
          const ipHash = hashIdentifier(secret, 'ip', clientIp);
          const ipCheck = await store.checkRateLimit({
            keyHash: `ip:${ipHash}`,
            limit: rateLimit.ipMax,
            windowSeconds: rateLimit.windowSeconds,
            ttlSeconds: rateLimit.ttlSeconds,
          });
          if (!ipCheck.allowed) {
            return sendJson(
              res,
              429,
              { error: 'rate_limited' },
              { 'Retry-After': String(ipCheck.retryAfterSeconds) },
            );
          }
        }

        if (rateLimit.voterMax > 0) {
          const voterCheck = await store.checkRateLimit({
            keyHash: `voter:${voterHash}`,
            limit: rateLimit.voterMax,
            windowSeconds: rateLimit.windowSeconds,
            ttlSeconds: rateLimit.ttlSeconds,
          });
          if (!voterCheck.allowed) {
            return sendJson(
              res,
              429,
              { error: 'rate_limited' },
              { 'Retry-After': String(voterCheck.retryAfterSeconds) },
            );
          }
        }

        const result = await store.castVote({ id, voterHash, action });
        const extraHeaders = {};
        if (issuedCookie) {
          extraHeaders['Set-Cookie'] = buildVoterCookieHeader(
            voterId,
            secret,
            isSecureRequest(headers, isSecure),
          );
        }
        return sendJson(res, 200, { ...result, sessionConfirmed: !issuedCookie }, extraHeaders);
      }

      return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET, POST' });
    } catch {
      return sendJson(res, 500, { error: 'internal_error' });
    }
  };
}
