/**
 * Submission rules shared by the browser form, the API and the maintainer command.
 * Pure JavaScript with no runtime-specific dependencies.
 */

export const LIMITS = { url: 1000, creator: 120, artworkOther: 120, permissionUrl: 1000, notes: 1000, contact: 200 };
export const KINDS = ['ai-generated', 'human-made', 'unknown'];
export const PERMISSIONS = ['', 'granted', 'not-stated'];
/** A field people never see. Named so that browser autofill leaves it alone. */
export const HONEYPOT_FIELD = 'hp_leave_blank';

// C0/C1 controls (keeping tab and newline) and characters that reorder text on screen.
const UNSAFE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g;

const wellFormed = value => value.toWellFormed?.() ?? value;

/** Multi-line text with control characters removed. */
export function cleanText(value) {
  return wellFormed(String(value ?? '')).replace(/\r\n?/g, '\n').replace(UNSAFE, '').trim();
}

/** Single-line text with control characters removed. */
export function cleanLine(value) {
  return cleanText(value).replace(/[\t\n]+/g, ' ');
}

/** Return the normalised address of an ordinary http(s) web page, or null. */
export function parseHttpUrl(value) {
  if (!/^https?:\/\/[^\s\u0000-\u001F\u007F]+$/i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || !url.hostname.includes('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

const TRACKING = /^(utm_.+|fbclid|gclid|igsh|igshid|ref|ref_src|ref_url|share_id|si|spm)$/i;

/** One identity per post, so different spellings of the same link count as duplicates. */
export function postKey(value) {
  const url = new URL(value);
  const host = url.hostname.toLowerCase().replace(/\.$/, '').replace(/^(www|m|mobile)\./, '');
  const path = url.pathname.replace(/\/+$/, '');
  let match;
  if (['x.com', 'twitter.com'].includes(host) && (match = path.match(/\/status\/(\d+)/))) return `x:${match[1]}`;
  if (/^((old|new|np)\.)?reddit\.com$/.test(host) && (match = path.match(/\/(?:comments|gallery)\/([a-z0-9]+)/i))) return `reddit:${match[1].toLowerCase()}`;
  if (host === 'redd.it' && (match = path.match(/^\/([a-z0-9]+)$/i))) return `reddit:${match[1].toLowerCase()}`;
  if (host === 'instagram.com' && (match = path.match(/\/(?:p|reel|tv)\/([\w-]+)/))) return `instagram:${match[1]}`;
  if (host === 'youtu.be' && path) return `youtube:${path.slice(1)}`;
  if (host === 'youtube.com') {
    const id = url.searchParams.get('v') ?? path.match(/^\/shorts\/([\w-]+)/)?.[1];
    if (id) return `youtube:${id}`;
  }
  const query = [...url.searchParams].filter(([name]) => !TRACKING.test(name)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const search = query.length ? `?${new URLSearchParams(query)}` : '';
  const hash = url.hash.startsWith('#:~:') ? '' : url.hash;
  return `${host}${host === 'deviantart.com' ? path.toLowerCase() : path}${search}${hash}`;
}

/**
 * Check every field of a submission.
 * Returns the cleaned values and, per field, an error code:
 * required | invalid_url | too_long | invalid_choice | permission_required.
 */
export function validateSubmission(input, { artworkIds }) {
  const source = input && typeof input === 'object' ? input : {};
  const value = {};
  const errors = {};

  const read = (name, clean) => {
    const raw = source[name] ?? '';
    if (typeof raw !== 'string') {
      errors[name] = 'invalid_choice';
      return '';
    }
    const result = clean(raw);
    if (name in LIMITS && result.length > LIMITS[name]) errors[name] = 'too_long';
    return result;
  };
  const readUrl = name => {
    const raw = read(name, text => text.trim());
    if (!raw || errors[name]) return raw;
    const href = parseHttpUrl(raw);
    if (!href) errors[name] = 'invalid_url';
    return href ?? raw;
  };

  value.url = readUrl('url');
  value.kind = read('kind', cleanLine);
  value.artwork = read('artwork', cleanLine);
  value.artworkOther = value.artwork === 'other' ? read('artworkOther', cleanLine) : '';
  value.creator = read('creator', cleanLine);
  value.permission = read('permission', cleanLine);
  value.permissionUrl = readUrl('permissionUrl');
  value.notes = read('notes', cleanText);
  value.contact = read('contact', cleanLine);
  value.lang = source.lang === 'zh' ? 'zh' : 'en';

  if (!errors.url && !value.url) errors.url = 'required';
  if (!errors.kind) {
    if (!value.kind) errors.kind = 'required';
    else if (!KINDS.includes(value.kind)) errors.kind = 'invalid_choice';
  }
  if (!errors.artwork && value.artwork && value.artwork !== 'other' && !artworkIds.has(value.artwork)) errors.artwork = 'invalid_choice';
  if (!errors.permission && !PERMISSIONS.includes(value.permission)) errors.permission = 'invalid_choice';
  if (value.kind === 'human-made') {
    if (value.permission !== 'granted') errors.permission ??= 'permission_required';
    if (!value.permissionUrl) errors.permissionUrl ??= 'required';
  }
  return { value, errors };
}
