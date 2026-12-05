export const repo = 'https://github.com/Leeuwenhook/awesome-classical-art-remixes';
export const liveSite = 'https://leeuwenhook.github.io/awesome-classical-art-remixes';

/** GitHub issue form link; each field id in `fields` is prefilled with its value. */
export function issueUrl(template, fields = {}) {
  const query = Object.entries({ template, ...fields }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `${repo}/issues/new?${query}`;
}

export const submitRemixUrl = artwork => issueUrl('submit-remix.yml', {
  title: `[Submission] ${artwork.title.en}`,
  original: `${artwork.title.en} — ${artwork.title.zh}`,
});

export const takedownUrl = (lang, artworkId, remixId) => issueUrl('takedown.yml', {
  title: `[Correction or removal] ${remixId}`,
  entry: `${liveSite}/${lang}/hall/${artworkId}/compare/${remixId}/`,
});
