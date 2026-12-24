import { validateSubmission } from '../lib/submission-rules.mjs';

const MESSAGES = {
  en: {
    required: 'This field is required.',
    invalid_url: 'Enter a full web address starting with http:// or https://.',
    too_long: 'This is too long. Please shorten it.',
    invalid_choice: 'Choose one of the listed options.',
    permission_required: 'A human-made work needs the creator’s public permission to repost.',
    sending: 'Sending…',
    duplicate: 'This link has already been submitted. There is no need to send it again.',
    in_collection: 'This work is already in the museum.',
    view: 'See it',
    rate_limited: (minutes: number) => `Too many submissions. Please try again in about ${minutes} min. What you typed is still here.`,
    network: 'Could not reach the server. What you typed is still here: check your connection and try again.',
    server: 'Submissions are unavailable right now. What you typed is still here: please try again later.',
  },
  zh: {
    required: '这一项必填。',
    invalid_url: '请填写以 http:// 或 https:// 开头的完整网址。',
    too_long: '内容太长，请缩短。',
    invalid_choice: '请从列出的选项中选择。',
    permission_required: '人类作品需要作者公开允许转载。',
    sending: '提交中…',
    duplicate: '这个链接已经有人投过了，无需重复投递。',
    in_collection: '这件作品已经在馆里了。',
    view: '去看看',
    rate_limited: (minutes: number) => `提交太频繁，请约 ${minutes} 分钟后再试。已填内容已保留。`,
    network: '无法连接服务器。已填内容已保留，请检查网络后重试。',
    server: '投稿服务暂时不可用。已填内容已保留，请稍后重试。',
  },
};

// randomUUID is missing outside secure contexts; the server then makes its own token.
const newToken = () => globalThis.crypto?.randomUUID?.();

export function initSubmitForm() {
  const form = document.querySelector<HTMLFormElement>('#submit-form');
  if (!form) return;
  const m = MESSAGES[document.documentElement.lang.startsWith('zh') ? 'zh' : 'en'];
  const lang = document.documentElement.lang.startsWith('zh') ? 'zh' : 'en';
  const done = document.querySelector<HTMLElement>('#submit-done')!;
  const summary = form.querySelector<HTMLElement>('#form-errors')!;
  const alert = form.querySelector<HTMLElement>('#form-alert')!;
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const label = button.textContent!;
  const artwork = form.querySelector<HTMLSelectElement>('#f-artwork')!;
  const artworkIds = new Set([...artwork.options].map(option => option.value).filter(value => value && value !== 'other'));
  let token = newToken();
  let sending = false;

  const syncConditional = () => {
    form.querySelector<HTMLElement>('[data-other]')!.hidden = artwork.value !== 'other';
    const human = new FormData(form).get('kind') === 'human-made';
    form.querySelectorAll<HTMLElement>('[data-human]').forEach(el => { el.hidden = !human; });
    for (const id of ['f-permission', 'f-permissionUrl']) form.querySelector(`#${id}`)!.setAttribute('aria-required', String(human));
  };

  // The control to mark and focus for a field; for the radio group, its first option.
  const control = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`);

  const clearErrors = () => {
    summary.hidden = true;
    summary.querySelector('ul')!.replaceChildren();
    form.querySelectorAll('.field-error').forEach(el => { el.textContent = ''; });
    form.querySelectorAll('[aria-invalid]').forEach(el => el.removeAttribute('aria-invalid'));
    alert.textContent = '';
  };

  const showErrors = (errors: Record<string, keyof typeof m>) => {
    const items: HTMLLIElement[] = [];
    // Follow the order of the form, not the order of the checks.
    const names = [...new Set([...form.querySelectorAll<HTMLInputElement>('input, select, textarea')].map(el => el.name))];
    for (const name of names.filter(name => errors[name])) {
      const message = m[errors[name]] as string;
      form.querySelector(`#f-${name}-error`)!.textContent = message;
      form.querySelectorAll(`[name="${name}"]`).forEach(el => el.setAttribute('aria-invalid', 'true'));
      const title = (name === 'kind' ? form.querySelector('#f-kind legend') : form.querySelector(`label[for="f-${name}"]`))!;
      const link = document.createElement('a');
      link.href = `#f-${name}`;
      link.textContent = `${[...title.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim()}: ${message}`;
      link.addEventListener('click', event => { event.preventDefault(); control(name)?.focus(); });
      const item = document.createElement('li');
      item.append(link);
      items.push(item);
    }
    summary.querySelector('ul')!.replaceChildren(...items);
    summary.hidden = false;
    summary.focus();
  };

  const showAlert = (message: string, linkHref?: string) => {
    alert.textContent = message;
    if (linkHref) {
      const link = document.createElement('a');
      link.href = linkHref;
      link.textContent = m.view;
      alert.append(' ', link);
    }
    alert.scrollIntoView({ block: 'nearest' });
  };

  form.addEventListener('change', syncConditional);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    clearErrors();
    const payload: Record<string, unknown> = { ...Object.fromEntries(new FormData(form)), lang, token };
    const { errors } = validateSubmission(payload, { artworkIds });
    if (Object.keys(errors).length) return showErrors(errors);

    sending = true;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = m.sending;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch('/api/submissions/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (res.status === 201 && data?.status === 'received') {
        form.hidden = true;
        done.hidden = false;
        done.focus();
      } else if (res.status === 400 && data?.fields) {
        showErrors(data.fields);
      } else if (data?.error === 'duplicate') {
        showAlert(m.duplicate);
      } else if (data?.error === 'in_collection') {
        showAlert(m.in_collection, `${form.dataset.home}hall/${encodeURIComponent(data.work.artwork)}/work/${encodeURIComponent(data.work.id)}/`);
      } else if (res.status === 429) {
        showAlert(m.rate_limited(Math.max(1, Math.ceil(Number(res.headers.get('retry-after') || 60) / 60))));
      } else {
        showAlert(m.server);
      }
    } catch {
      showAlert(m.network);
    } finally {
      clearTimeout(timer);
      sending = false;
      button.removeAttribute('aria-disabled');
      button.textContent = label;
    }
  });

  document.querySelector('#submit-again')!.addEventListener('click', () => {
    form.reset();
    clearErrors();
    syncConditional();
    token = newToken();
    done.hidden = true;
    form.hidden = false;
    control('url')!.focus();
  });

  // Hall pages link here with their painting preselected.
  const wanted = new URLSearchParams(location.search).get('artwork');
  if (wanted && artworkIds.has(wanted) && !artwork.value) artwork.value = wanted;
  syncConditional();
  button.disabled = false;
}
