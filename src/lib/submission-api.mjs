import { createHash, randomUUID } from 'node:crypto';
import { HONEYPOT_FIELD, postKey, validateSubmission } from './submission-rules.mjs';
import { extractClientIp, hashIdentifier, isSameOrigin } from './vote-api.mjs';

const MAX_BODY_BYTES = 16 * 1024;
const TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const tooLarge = () => Object.assign(new Error('Body too large'), { statusCode: 413 });

async function readJsonBody(req) {
  if (Number(req.headers?.['content-length']) > MAX_BODY_BYTES) throw tooLarge();
  if (req.body !== undefined && !Buffer.isBuffer(req.body)) {
    return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw tooLarge();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(res, status, payload, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(JSON.stringify(payload));
}

/**
 * Node (req, res) handler for POST /api/submissions/. Write-only by design:
 * no request returns stored submissions. Submitted links are never fetched.
 */
export function createSubmissionHandler({
  store,
  limiter,
  collection,
  secret,
  rateLimit = { ipMax: 5, windowSeconds: 600, globalMax: 60, globalWindowSeconds: 3600 },
}) {
  const allow = (keyHash, limit, windowSeconds) =>
    limiter.checkRateLimit({ keyHash, limit, windowSeconds, ttlSeconds: windowSeconds });

  return async function submissionHandler(req, res) {
    try {
      if (!store || !limiter || !secret) return sendJson(res, 503, { error: 'storage_unavailable' });

      const headers = req.headers || {};
      if ((req.method || '').toUpperCase() !== 'POST') return sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });
      if (!isSameOrigin(headers)) return sendJson(res, 403, { error: 'invalid_origin' });
      // Cross-site HTML forms cannot send JSON.
      if (!/^application\/json\b/i.test(headers['content-type'] || '')) return sendJson(res, 415, { error: 'unsupported_media_type' });

      let payload;
      try {
        payload = await readJsonBody(req);
      } catch (err) {
        return err?.statusCode === 413
          ? sendJson(res, 413, { error: 'payload_too_large' })
          : sendJson(res, 400, { error: 'invalid_json' });
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return sendJson(res, 400, { error: 'invalid_json' });

      // Bots that fill the hidden field are told it worked.
      if (payload[HONEYPOT_FIELD]) return sendJson(res, 201, { status: 'received' });

      const { value, errors } = validateSubmission(payload, collection);
      if (Object.keys(errors).length) return sendJson(res, 400, { error: 'invalid', fields: errors });

      const ipHash = hashIdentifier(secret, 'submission-ip', extractClientIp(headers) ?? 'unknown');
      let check = await allow(`submit-ip:${ipHash}`, rateLimit.ipMax, rateLimit.windowSeconds);
      if (check.allowed) check = await allow('submit-all', rateLimit.globalMax, rateLimit.globalWindowSeconds);
      if (!check.allowed) {
        return sendJson(res, 429, { error: 'rate_limited' }, { 'Retry-After': String(check.retryAfterSeconds) });
      }

      const key = postKey(value.url);
      const work = collection.posts.get(key);
      if (work) return sendJson(res, 409, { error: 'in_collection', work });

      const token = typeof payload.token === 'string' && TOKEN_RE.test(payload.token) ? payload.token : randomUUID();
      const urlKey = createHash('sha256').update(key).digest('hex');
      const result = await store.add({ ...value, urlKey }, { token });
      if (result === 'duplicate') return sendJson(res, 409, { error: 'duplicate' });
      return sendJson(res, 201, { status: 'received' });
    } catch {
      return sendJson(res, 500, { error: 'internal_error' });
    }
  };
}
