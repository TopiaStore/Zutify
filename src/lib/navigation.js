// Keep old installed-PWA links useful without retaining the old menu.
export const SECTIONS = ['home', 'search', 'library', 'profile'];
// History epochs retire only the menu history preceding an explicit layout
// reset. Legacy entries keep an empty epoch until a reset is requested.
export function navigationEntry(state) {
  const entry = state?.rikimusicfyScreen;
  return {
    index: Number.isSafeInteger(entry?.index) && entry.index >= 0 ? entry.index : 0,
    epoch: typeof entry?.epoch === 'string' && entry.epoch.length <= 80 ? entry.epoch : '',
  };
}
export function normalizeSection(section) {
  if (section === 'new') return 'search';
  if (section === 'charts' || section === 'radio') return 'profile';
  return SECTIONS.includes(section) ? section : 'home';
}
export function sectionFromSearch(search = '') {
  return normalizeSection(new URLSearchParams(search).get('section'));
}
export function sectionUrl(section, href, anchor = '') {
  const url = new URL(href);
  const next = normalizeSection(section);
  if (next === 'home') url.searchParams.delete('section');
  else url.searchParams.set('section', next);
  url.hash = anchor;
  // Preserve /play/:id and share metadata; never replace a song deep link.
  return `${url.pathname}${url.search}${url.hash}`;
}
