/**
 * Shared pure voting logic (used at build time, in the browser, and in the API).
 *
 * Starting seed values are strictly separated from real votes stored in the backend:
 *   displayed score = voteSeed(id) + realUp - realDown
 */

export const SEED_MIN = 0;
export const SEED_MAX = 50;
export const VALID_ACTIONS = new Set(['up', 'down', 'clear']);

/**
 * Compute a deterministic integer starting score in [0, 50] from a remix ID.
 * Uses FNV-1a 32-bit followed by MurmurHash3 fmix32 avalanching over a domain-separated key.
 * Pure JS with no runtime-specific dependencies so build, API, and tests always agree.
 */
export function voteSeed(id) {
  const input = `remixmuseum:vote-seed:v1:${String(id)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // MurmurHash3 fmix32 finalizer for uniform distribution across short similar IDs.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % (SEED_MAX - SEED_MIN + 1) + SEED_MIN;
}

export function displayScore(id, up = 0, down = 0) {
  return voteSeed(id) + Number(up || 0) - Number(down || 0);
}

export function scoreFromSeed(seed, up = 0, down = 0) {
  return Number(seed || 0) + Number(up || 0) - Number(down || 0);
}

/**
 * Convert an action string ('up' | 'down' | 'clear') to its numeric vote direction (1 | -1 | 0).
 */
export function actionToDirection(action) {
  if (action === 'up') return 1;
  if (action === 'down') return -1;
  if (action === 'clear') return 0;
  return null;
}

/**
 * Given the browser's current vote (-1 | 0 | 1) and the clicked arrow ('up' | 'down'),
 * return the desired next action ('up' | 'down' | 'clear').
 * Clicking the same arrow again undoes the vote; clicking the other switches it.
 */
export function nextVoteAction(currentVote, clickedDirection) {
  if (clickedDirection === 'up') return currentVote === 1 ? 'clear' : 'up';
  if (clickedDirection === 'down') return currentVote === -1 ? 'clear' : 'down';
  throw new Error(`Invalid vote direction: ${clickedDirection}`);
}

/**
 * Apply a desired action ('up' | 'down' | 'clear') to a work's real vote state.
 * Pure function used by both optimistic UI updates and the in-memory store.
 */
export function applyVoteTransition(state, action) {
  const next = actionToDirection(action);
  if (next === null) throw new Error(`Invalid vote action: ${action}`);
  const prev = state.myVote === 1 ? 1 : state.myVote === -1 ? -1 : 0;
  const upDelta = (next === 1 ? 1 : 0) - (prev === 1 ? 1 : 0);
  const downDelta = (next === -1 ? 1 : 0) - (prev === -1 ? 1 : 0);
  return {
    up: Math.max(0, Number(state.up || 0) + upDelta),
    down: Math.max(0, Number(state.down || 0) + downDelta),
    myVote: next,
  };
}
