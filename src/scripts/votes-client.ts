import { applyVoteTransition, nextVoteAction, scoreFromSeed } from '../lib/votes.mjs';

interface VoteState {
  seed: number;
  up: number;
  down: number;
  myVote: -1 | 0 | 1;
}

const ENDPOINT = '/api/votes/';
const BATCH_SIZE = 100;

export function initVotes() {
  const stateById = new Map<string, VoteState>();
  const confirmedById = new Map<string, VoteState>();
  const requestedIds = new Set<string>();
  const latestSeqById = new Map<string, number>();
  const errorTimers = new WeakMap<HTMLElement, number>();
  let postQueue: Promise<void> = Promise.resolve();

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

  const fetchBatch = async (ids: string[]) => {
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const chunk = ids.slice(i, i + BATCH_SIZE);
      try {
        const query = encodeURIComponent(chunk.join(','));
        const res = await fetch(`${ENDPOINT}?ids=${query}`, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) continue;
        const data = await res.json();
        const votes = data?.votes;
        if (!votes || typeof votes !== 'object') continue;
        for (const id of chunk) {
          const entry = votes[id];
          const existing = confirmedById.get(id);
          if (!entry || !existing) continue;
          const updated: VoteState = {
            seed: existing.seed,
            up: Number(entry.up ?? 0),
            down: Number(entry.down ?? 0),
            myVote: entry.myVote === 1 ? 1 : entry.myVote === -1 ? -1 : 0,
          };
          confirmedById.set(id, updated);
          if (!latestSeqById.has(id)) {
            stateById.set(id, { ...updated });
            renderWork(id);
          }
        }
      } catch {
        // Keep initial deterministic seed scores if the vote API is unreachable.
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
      if (id && !requestedIds.has(id)) {
        requestedIds.add(id);
        toFetch.push(id);
      }
    }
    if (toFetch.length > 0) {
      void fetchBatch(toFetch);
    }
  };

  scanRoot(document);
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

    postQueue = postQueue.then(async () => {
      if (latestSeqById.get(id) !== seq) return;
      try {
        const res = await fetch(ENDPOINT, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ id, action }),
        });
        if (!res.ok) {
          throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        }
        const data = await res.json();
        const confirmed: VoteState = {
          seed: current.seed,
          up: Number(data.up ?? 0),
          down: Number(data.down ?? 0),
          myVote: data.myVote === 1 ? 1 : data.myVote === -1 ? -1 : 0,
        };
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
      }
    });
  });
}
