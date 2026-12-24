import { applyVoteTransition, nextVoteAction, scoreFromSeed } from '../lib/votes.mjs';

interface VoteState {
  seed: number;
  up: number;
  down: number;
  myVote: -1 | 0 | 1;
}

const ENDPOINT = '/api/votes/';
const BATCH_SIZE = 100;
const RECOVERY_KEY = 'rm_pending_voter_id';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function initVotes() {
  const stateById = new Map<string, VoteState>();
  const confirmedById = new Map<string, VoteState>();
  const requestedIds = new Set<string>();
  const hydratedIds = new Set<string>();
  const latestSeqById = new Map<string, number>();
  const versionById = new Map<string, number>();
  const pendingPostsById = new Map<string, number>();
  const errorTimers = new WeakMap<HTMLElement, number>();
  let postQueue: Promise<void> = Promise.resolve();
  let cookieConfirmed = false;
  let memoryRecoveryId: string | null = null;

  const getOrCreateRecoveryId = (): string => {
    try {
      const existing = sessionStorage.getItem(RECOVERY_KEY);
      if (existing && UUID_RE.test(existing)) {
        memoryRecoveryId = existing;
        return existing;
      }
    } catch {
      // sessionStorage unavailable; fall through to in-memory recovery ID.
    }
    if (!memoryRecoveryId || !UUID_RE.test(memoryRecoveryId)) {
      memoryRecoveryId = generateUuidV4();
    }
    try {
      sessionStorage.setItem(RECOVERY_KEY, memoryRecoveryId);
    } catch {
      // keep memoryRecoveryId for the duration of the page session
    }
    return memoryRecoveryId;
  };

  const clearRecoveryId = () => {
    memoryRecoveryId = null;
    try {
      sessionStorage.removeItem(RECOVERY_KEY);
    } catch {
      // ignore
    }
  };

  const bumpVersion = (id: string) => {
    const next = (versionById.get(id) ?? 0) + 1;
    versionById.set(id, next);
    return next;
  };

  const zh = document.documentElement.lang.startsWith('zh');
  const errorCopy = (status?: number) => {
    if (status === 429) {
      return zh ? '操作太快，请稍后再试。' : 'Too many votes at once. Please try again shortly.';
    }
    return zh ? '投票未能保存，已恢复原状。' : 'Could not save vote. Reverted.';
  };

  const escapeAttr = (value: string) =>
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(value)
      : value.replace(/["\\]/g, '\\$&');

  const widgetsFor = (id: string) =>
    [...document.querySelectorAll<HTMLElement>(`[data-vote-work="${escapeAttr(id)}"]`)];

  const renderWidget = (widget: HTMLElement, state: VoteState) => {
    const scoreEl = widget.querySelector<HTMLElement>('[data-vote-score]');
    if (scoreEl) {
      scoreEl.textContent = String(scoreFromSeed(state.seed, state.up, state.down));
    }
    const upBtn = widget.querySelector<HTMLButtonElement>('[data-vote-dir="up"]');
    const downBtn = widget.querySelector<HTMLButtonElement>('[data-vote-dir="down"]');
    if (upBtn) upBtn.setAttribute('aria-pressed', String(state.myVote === 1));
    if (downBtn) downBtn.setAttribute('aria-pressed', String(state.myVote === -1));
    widget.dataset.voteState = state.myVote === 1 ? 'up' : state.myVote === -1 ? 'down' : 'none';
  };

  const renderWork = (id: string) => {
    const state = stateById.get(id);
    if (!state) return;
    widgetsFor(id).forEach(widget => renderWidget(widget, state));
  };

  const clearError = (id: string) => {
    widgetsFor(id).forEach(widget => {
      const el = widget.querySelector<HTMLElement>('[data-vote-error]');
      if (!el) return;
      const timer = errorTimers.get(el);
      if (timer) window.clearTimeout(timer);
      el.hidden = true;
      el.textContent = '';
    });
  };

  const showError = (id: string, message: string) => {
    widgetsFor(id).forEach(widget => {
      const el = widget.querySelector<HTMLElement>('[data-vote-error]');
      if (!el) return;
      const prev = errorTimers.get(el);
      if (prev) window.clearTimeout(prev);
      el.textContent = message;
      el.hidden = false;
      const timer = window.setTimeout(() => {
        el.hidden = true;
        el.textContent = '';
      }, 4000);
      errorTimers.set(el, timer);
    });
  };

  const ensureEntry = (widget: HTMLElement): string | null => {
    const id = widget.dataset.voteWork;
    if (!id) return null;
    const seed = Number(widget.dataset.voteSeed ?? 0);
    if (!stateById.has(id)) {
      const initial: VoteState = { seed, up: 0, down: 0, myVote: 0 };
      stateById.set(id, { ...initial });
      confirmedById.set(id, { ...initial });
    } else {
      renderWidget(widget, stateById.get(id)!);
    }
    return id;
  };

  const releaseRequested = (ids: string[]) => {
    for (const id of ids) requestedIds.delete(id);
  };

  const fetchBatch = async (ids: string[]) => {
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const chunk = ids.slice(i, i + BATCH_SIZE);
      const versionSnapshot = new Map<string, number>();
      for (const id of chunk) {
        versionSnapshot.set(id, versionById.get(id) ?? 0);
      }
      try {
        const query = encodeURIComponent(chunk.join(','));
        const res = await fetch(`${ENDPOINT}?ids=${query}`, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          releaseRequested(chunk);
          continue;
        }
        const data = await res.json();
        const votes = data?.votes;
        if (!votes || typeof votes !== 'object') {
          releaseRequested(chunk);
          continue;
        }
        const retryIds: string[] = [];
        for (const id of chunk) {
          // Guard against both in-flight mutations and any POST confirmed since this GET started.
          if ((pendingPostsById.get(id) ?? 0) > 0 || (versionById.get(id) ?? 0) !== versionSnapshot.get(id)) {
            if (!hydratedIds.has(id)) {
              requestedIds.delete(id);
              if ((pendingPostsById.get(id) ?? 0) === 0) {
                requestedIds.add(id);
                retryIds.push(id);
              }
            }
            continue;
          }
          const entry = votes[id];
          const existing = confirmedById.get(id);
          if (!entry || !existing) continue;
          const updated: VoteState = {
            seed: existing.seed,
            up: Number(entry.up ?? 0),
            down: Number(entry.down ?? 0),
            myVote: entry.myVote === 1 ? 1 : entry.myVote === -1 ? -1 : 0,
          };
          if (updated.myVote !== 0) {
            cookieConfirmed = true;
            clearRecoveryId();
          }
          hydratedIds.add(id);
          confirmedById.set(id, updated);
          stateById.set(id, { ...updated });
          renderWork(id);
        }
        if (retryIds.length > 0) {
          void fetchBatch(retryIds);
        }
      } catch {
        // Release failed chunk so later scans, lightbox opens, or online recovery can re-hydrate.
        releaseRequested(chunk);
      }
    }
  };

  const scanRoot = (root: ParentNode) => {
    const found: HTMLElement[] = [];
    if (root instanceof HTMLElement && root.matches('[data-vote-work]')) {
      found.push(root);
    }
    root.querySelectorAll<HTMLElement>('[data-vote-work]').forEach(el => found.push(el));
    const toFetch: string[] = [];
    for (const widget of found) {
      const id = ensureEntry(widget);
      if (id && !requestedIds.has(id) && (pendingPostsById.get(id) ?? 0) === 0) {
        requestedIds.add(id);
        toFetch.push(id);
      }
    }
    if (toFetch.length > 0) {
      void fetchBatch(toFetch);
    }
  };

  scanRoot(document);
  window.addEventListener('online', () => scanRoot(document));
  new MutationObserver(records => {
    records.forEach(record => {
      record.addedNodes.forEach(node => {
        if (node instanceof HTMLElement) scanRoot(node);
      });
    });
  }).observe(document.body, { childList: true, subtree: true });

  document.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-vote-dir]');
    if (!button) return;
    const widget = button.closest<HTMLElement>('[data-vote-work]');
    if (!widget) return;
    const dir = button.dataset.voteDir;
    if (dir !== 'up' && dir !== 'down') return;

    event.preventDefault();
    event.stopPropagation();

    const id = ensureEntry(widget);
    if (!id) return;
    const current = stateById.get(id)!;
    const action = nextVoteAction(current.myVote, dir);
    const optimistic = applyVoteTransition(current, action);
    stateById.set(id, {
      seed: current.seed,
      up: optimistic.up,
      down: optimistic.down,
      myVote: optimistic.myVote as -1 | 0 | 1,
    });
    clearError(id);
    renderWork(id);

    const seq = (latestSeqById.get(id) ?? 0) + 1;
    latestSeqById.set(id, seq);
    bumpVersion(id);
    pendingPostsById.set(id, (pendingPostsById.get(id) ?? 0) + 1);

    postQueue = postQueue.then(async () => {
      try {
        if (latestSeqById.get(id) !== seq) return;
        const body: Record<string, string> = { id, action };
        if (!cookieConfirmed) {
          body.clientId = getOrCreateRecoveryId();
        }
        const res = await fetch(ENDPOINT, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        }
        const data = await res.json();
        if (data?.sessionConfirmed === true) {
          cookieConfirmed = true;
          clearRecoveryId();
        }
        const confirmed: VoteState = {
          seed: current.seed,
          up: Number(data.up ?? 0),
          down: Number(data.down ?? 0),
          myVote: data.myVote === 1 ? 1 : data.myVote === -1 ? -1 : 0,
        };
        requestedIds.add(id);
        hydratedIds.add(id);
        bumpVersion(id);
        confirmedById.set(id, confirmed);
        if (latestSeqById.get(id) === seq) {
          stateById.set(id, { ...confirmed });
          renderWork(id);
        }
      } catch (err) {
        if (latestSeqById.get(id) === seq) {
          const fallback = confirmedById.get(id);
          if (fallback) {
            stateById.set(id, { ...fallback });
            renderWork(id);
          }
          const status = typeof err === 'object' && err && 'status' in err ? Number(err.status) : undefined;
          showError(id, errorCopy(status));
        }
      } finally {
        const remaining = Math.max(0, (pendingPostsById.get(id) ?? 1) - 1);
        if (remaining === 0) {
          pendingPostsById.delete(id);
          if (!hydratedIds.has(id) && !requestedIds.has(id)) {
            requestedIds.add(id);
            void fetchBatch([id]);
          }
        } else {
          pendingPostsById.set(id, remaining);
        }
      }
    });
  });
}
