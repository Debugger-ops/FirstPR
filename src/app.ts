(() => {
  'use strict';

  /* ---------- types ---------- */
  type Difficulty = 'Easy' | 'Medium' | 'Hard';
  type Status = 'saved' | 'working' | 'pr' | 'merged';
  type SortMode = 'match' | 'created' | 'updated' | 'comments';

  interface Filters {
    lang: string;
    label: string;
    keyword: string;
    diff: string;
    sort: string;
  }

  interface GhLabel { name: string; color: string }

  interface GhIssue {
    id: number;
    number: number;
    title: string;
    body: string | null;
    comments: number;
    created_at: string;
    updated_at: string;
    html_url: string;
    repository_url: string;
    labels: GhLabel[];
    pull_request?: unknown;
  }

  interface GhSearchResponse { total_count: number; items: GhIssue[] }

  interface Analysis { score: number; difficulty: Difficulty; flags: string[] }

  interface Issue extends Analysis {
    id: number;
    repo: string;
    number: number;
    title: string;
    url: string;
    excerpt: string;
    comments: number;
    created_at: string;
    updated_at: string;
    labels: GhLabel[];
  }

  interface TrackedIssue {
    id: number;
    repo: string;
    number: number;
    title: string;
    url: string;
    status: Status;
    note: string;
    savedAt: string;
    mergedAt: string | null;
  }

  type Tracker = Record<number, TrackedIssue>;

  interface AppState {
    items: Issue[];
    page: number;
    total: number;
    loading: boolean;
    lastQuery: Filters | null;
  }

  type Child = Node | string | null | undefined | Child[];
  type Props = Record<string, unknown>;

  /* ---------- config ---------- */
  const LANGS: readonly string[] = ['JavaScript', 'TypeScript', 'Python', 'Java', 'Go', 'Rust', 'C++', 'C#', 'C', 'PHP', 'Ruby', 'Kotlin', 'Swift', 'Dart', 'Shell', 'HTML', 'CSS'];
  const STATUSES: ReadonlyArray<readonly [Status, string]> = [['saved', 'Saved'], ['working', 'Working on it'], ['pr', 'PR opened'], ['merged', 'Merged']];
  const KEYS = { tracker: 'firstpr.tracker', filters: 'firstpr.filters', token: 'firstpr.token', theme: 'firstpr.theme' } as const;
  const FILTER_FIELDS: ReadonlyArray<readonly [string, keyof Filters]> = [['f-lang', 'lang'], ['f-label', 'label'], ['f-keyword', 'keyword'], ['f-diff', 'diff'], ['f-sort', 'sort']];
  const PER_PAGE = 30;
  const API = 'https://api.github.com/search/issues';

  /* ---------- helpers ---------- */
  function $<T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T {
    const found = root.querySelector<T>(sel);
    if (!found) throw new Error('Missing element: ' + sel);
    return found;
  }

  function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = String(v);
      else if (k === 'text') n.textContent = String(v);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v as EventListener);
      else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity as 1) as Exclude<Child, Child[]>[]) {
      if (kid != null) n.append(kid);
    }
    return n;
  }

  const store = {
    get<T>(key: string, fallback: T): T {
      try {
        const raw = localStorage.getItem(key);
        return raw == null ? fallback : (JSON.parse(raw) as T);
      } catch { return fallback; }
    },
    set(key: string, value: unknown): void {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
    },
    remove(key: string): void {
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    }
  };

  const daysSince = (iso: string): number => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));

  function ago(iso: string): string {
    const d = daysSince(iso);
    if (d === 0) return 'today';
    if (d === 1) return 'yesterday';
    if (d < 30) return d + 'd ago';
    if (d < 365) return Math.floor(d / 30) + 'mo ago';
    return Math.floor(d / 365) + 'y ago';
  }

  const safeGithubUrl = (u: unknown): string => (typeof u === 'string' && u.startsWith('https://github.com/')) ? u : '#';

  /* ---------- scoring ---------- */
  // Higher = friendlier to a newcomer. Max raw = 80, scaled to 0-100.
  function analyse(issue: GhIssue): Analysis {
    const body = issue.body || '';
    const names = issue.labels.map((l) => l.name.toLowerCase());
    const hasLabel = (re: RegExp): boolean => names.some((n) => re.test(n));
    let raw = 0;
    const flags: string[] = [];

    // competition: fewer comments = less likely someone already claimed it
    const c = issue.comments;
    raw += c === 0 ? 30 : c <= 2 ? 20 : c <= 5 ? 8 : 0;
    if (c >= 4) flags.push('Busy thread: check nobody is already on it');

    // freshness
    const age = daysSince(issue.updated_at);
    raw += age <= 7 ? 25 : age <= 30 ? 18 : age <= 90 ? 8 : 0;
    if (age > 180) flags.push('Possibly stale: no activity for ' + Math.floor(age / 30) + ' months');

    // clarity
    if (body.length >= 200 && body.length <= 3000) raw += 15;
    else if (body.length < 80) flags.push('Very short description');

    if (hasLabel(/help wanted/)) raw += 10;

    let difficulty: Difficulty = 'Medium';
    if (hasLabel(/hard|complex|advanced|difficult/)) difficulty = 'Hard';
    else if (hasLabel(/easy|beginner|starter|trivial|docs|documentation|typo|first-timers/) || (body.length < 700 && c <= 2)) difficulty = 'Easy';
    else if (body.length > 2000 || c > 5) difficulty = 'Hard';

    return { score: Math.round((raw / 80) * 100), difficulty, flags };
  }

  function normalize(i: GhIssue): Issue {
    const repo = i.repository_url.replace('https://api.github.com/repos/', '');
    const info = analyse(i);
    return {
      id: i.id,
      repo,
      number: i.number,
      title: i.title,
      url: safeGithubUrl(i.html_url),
      excerpt: (i.body || '').replace(/[#>*`\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220),
      comments: i.comments,
      created_at: i.created_at,
      updated_at: i.updated_at,
      labels: i.labels.map((l) => ({ name: l.name, color: /^[0-9a-f]{6}$/i.test(l.color) ? l.color : '888888' })),
      ...info
    };
  }

  /* ---------- state ---------- */
  const state: AppState = { items: [], page: 0, total: 0, loading: false, lastQuery: null };
  let tracker: Tracker = store.get<Tracker>(KEYS.tracker, {});

  /* ---------- search ---------- */
  function buildQuery(f: Filters): string {
    const parts = ['is:issue', 'is:open', 'no:assignee', 'archived:false', `label:"${f.label}"`];
    if (f.lang) parts.push(`language:"${f.lang}"`);
    const kw = f.keyword.replace(/["\\]/g, ' ').trim();
    if (kw) parts.push(kw);
    return parts.join(' ');
  }

  /* ---------- shareable URL ---------- */
  function filtersToParams(f: Filters): URLSearchParams {
    const p = new URLSearchParams();
    for (const [, k] of FILTER_FIELDS) if (f[k]) p.set(k, f[k]);
    return p;
  }

  function syncUrl(f: Filters): void {
    try { history.replaceState(null, '', '?' + filtersToParams(f).toString()); } catch { /* file:// or sandboxed */ }
  }

  function applyUrlFilters(): boolean {
    const p = new URLSearchParams(location.search);
    let found = false;
    for (const [id, k] of FILTER_FIELDS) {
      const wanted = p.get(k);
      if (wanted == null) continue;
      const input = $<HTMLInputElement | HTMLSelectElement>('#' + id);
      input.value = wanted;
      // ignore values that are not valid options (select falls back to empty)
      if (input.tagName === 'SELECT' && input.value !== wanted) continue;
      found = true;
    }
    return found;
  }

  async function copyLink(): Promise<void> {
    const url = location.origin === 'null' ? location.href : location.origin + location.pathname + '?' + filtersToParams(readFilters()).toString();
    try { await navigator.clipboard.writeText(url); setStatus('Link copied. Anyone opening it gets this search.'); }
    catch { setStatus('Copy failed. Copy the address bar instead.'); }
  }

  /* ---------- theme ---------- */
  function applyTheme(t: string | null): void {
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  }

  function toggleTheme(): void {
    const current = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    const next = current === 'light' ? 'dark' : 'light';
    applyTheme(next);
    store.set(KEYS.theme, next);
  }

  function readFilters(): Filters {
    return {
      lang: $<HTMLSelectElement>('#f-lang').value,
      label: $<HTMLSelectElement>('#f-label').value,
      keyword: $<HTMLInputElement>('#f-keyword').value,
      diff: $<HTMLSelectElement>('#f-diff').value,
      sort: $<HTMLSelectElement>('#f-sort').value
    };
  }

  async function runSearch(reset: boolean): Promise<void> {
    if (state.loading) return;
    const f = readFilters();
    store.set(KEYS.filters, f);
    syncUrl(f);
    if (reset) { state.items = []; state.page = 0; state.total = 0; }

    state.loading = true;
    const results = $('#results');
    results.setAttribute('aria-busy', 'true');
    $<HTMLButtonElement>('#more').hidden = true;
    if (reset) {
      results.replaceChildren(...Array.from({ length: 4 }, () => el('li', { class: 'skeleton' })));
      setStatus('Searching GitHub…');
    }

    const sort = f.sort as SortMode;
    const apiSort = sort === 'match' ? 'created' : sort;
    const order = sort === 'comments' ? 'asc' : 'desc';
    const url = new URL(API);
    url.searchParams.set('q', buildQuery(f));
    url.searchParams.set('sort', apiSort);
    url.searchParams.set('order', order);
    url.searchParams.set('per_page', String(PER_PAGE));
    url.searchParams.set('page', String(state.page + 1));

    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    const token = store.get<string>(KEYS.token, '');
    if (token) headers.Authorization = 'Bearer ' + token;

    try {
      const res = await fetch(url, { headers });
      showRate(res);
      if (!res.ok) throw await apiError(res);
      const data = (await res.json()) as GhSearchResponse;
      state.page += 1;
      state.total = data.total_count;
      state.items.push(...data.items.filter((i) => !i.pull_request).map(normalize));
      state.lastQuery = f;
      render();
    } catch (err) {
      results.replaceChildren();
      setStatus(err instanceof Error && err.message ? err.message : 'Something went wrong. Check your connection and try again.');
    } finally {
      state.loading = false;
      results.setAttribute('aria-busy', 'false');
    }
  }

  async function apiError(res: Response): Promise<Error> {
    if (res.status === 403 || res.status === 429) {
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
      const when = reset ? ' Try again around ' + new Date(reset).toLocaleTimeString() + '.' : '';
      return new Error('GitHub rate limit reached.' + when + ' Adding a token (top right) raises the limit.');
    }
    if (res.status === 401) return new Error('GitHub rejected your token. Remove it or paste a new one.');
    if (res.status === 422) return new Error('GitHub could not understand that search. Try a simpler keyword.');
    return new Error('GitHub returned an error (' + res.status + ').');
  }

  function showRate(res: Response): void {
    const left = res.headers.get('x-ratelimit-remaining');
    const limit = res.headers.get('x-ratelimit-limit');
    const pill = $('#rate');
    if (left == null) { pill.hidden = true; return; }
    pill.hidden = false;
    pill.textContent = `API calls left: ${left}/${limit}`;
  }

  function setStatus(text: string): void { $('#status-text').textContent = text; }

  /* ---------- render: discover ---------- */
  function visibleItems(): Issue[] {
    const f = state.lastQuery || readFilters();
    let items = state.items.filter((i) => !f.diff || i.difficulty === f.diff);
    if (f.sort === 'match') items = [...items].sort((a, b) => b.score - a.score);
    return items;
  }

  function render(): void {
    const items = visibleItems();
    const results = $('#results');
    results.replaceChildren();
    if (!items.length) {
      results.append(el('li', { class: 'empty', text: state.items.length ? 'No loaded issues match that difficulty. Load more or change the filter.' : 'No open, unassigned issues matched. Try another language, label or keyword.' }));
    } else {
      items.forEach((i) => results.append(card(i)));
    }
    const shown = state.items.length;
    setStatus(state.total ? `Showing ${shown} of ${state.total.toLocaleString()} matching issues` + (state.lastQuery && state.lastQuery.diff ? ` (${items.length} ${state.lastQuery.diff.toLowerCase()})` : '') : 'No results.');
    $<HTMLButtonElement>('#more').hidden = !(shown < Math.min(state.total, 1000));
  }

  function card(i: Issue): HTMLLIElement {
    const saved = !!tracker[i.id];
    const btn = el('button', {
      class: 'ghost save', type: 'button', 'aria-pressed': String(saved),
      onclick: () => { toggleSave(i); btn.setAttribute('aria-pressed', String(!!tracker[i.id])); btn.textContent = tracker[i.id] ? 'Saved ✓' : 'Save'; }
    }, saved ? 'Saved ✓' : 'Save');

    return el('li', { class: 'card' },
      el('div', {},
        el('div', { class: 'repo' }, i.repo, ' · #' + i.number),
        el('h3', {}, el('a', { href: i.url, target: '_blank', rel: 'noopener noreferrer', text: i.title })),
        i.excerpt ? el('p', { class: 'excerpt', text: i.excerpt }) : null,
        el('div', { class: 'meta' },
          el('span', { class: 'chip diff-' + i.difficulty, text: i.difficulty }),
          el('span', { text: `${i.comments} comment${i.comments === 1 ? '' : 's'}` }),
          el('span', { text: '· updated ' + ago(i.updated_at) }),
          el('span', { text: '· opened ' + ago(i.created_at) }),
          i.labels.slice(0, 4).map((l) => el('span', { class: 'chip' }, el('span', { class: 'dot', style: `background:#${l.color}` }), l.name))
        ),
        i.flags.length ? el('div', { class: 'meta' }, i.flags.map((t) => el('span', { class: 'flag', text: '⚠ ' + t }))) : null
      ),
      el('div', { class: 'side' },
        el('div', { class: 'score', title: 'FirstPR score: quiet thread, recent activity, clear description' }, el('b', { text: String(i.score) }), el('span', { text: 'score' })),
        btn
      )
    );
  }

  /* ---------- tracker ---------- */
  function toggleSave(i: Issue): void {
    if (tracker[i.id]) delete tracker[i.id];
    else tracker[i.id] = { id: i.id, repo: i.repo, number: i.number, title: i.title, url: i.url, status: 'saved', note: '', savedAt: new Date().toISOString(), mergedAt: null };
    store.set(KEYS.tracker, tracker);
    renderTracker();
  }

  function renderTracker(): void {
    const all = Object.values(tracker);
    $('#tracker-count').textContent = String(all.length);
    const merged = all.filter((t) => t.status === 'merged').length;
    $('#tracker-summary').textContent = all.length
      ? `${all.length} tracked · ${merged} merged. Your notes stay in this browser.`
      : 'Save issues from Discover and move them across as you work.';

    renderStats(all);

    const board = $('#board');
    board.replaceChildren();
    for (const [key, label] of STATUSES) {
      const items = all.filter((t) => t.status === key).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      const col = el('div', { class: 'col' }, el('h2', {}, label, el('span', { class: 'pill', text: String(items.length) })));
      if (!items.length) col.append(el('div', { class: 'empty', text: 'Nothing here yet' }));
      items.forEach((t) => col.append(trackerCard(t)));
      board.append(col);
    }
  }

  function renderStats(all: TrackedIssue[]): void {
    const ul = $('#tracker-stats');
    ul.replaceChildren();
    if (!all.length) return;
    const count = (k: Status): number => all.filter((t) => t.status === k).length;
    const merged = count('merged');
    const opened = count('pr') + merged; // reached at least "PR opened"
    const days = all
      .filter((t) => t.mergedAt && t.savedAt)
      .map((t) => (Date.parse(t.mergedAt as string) - Date.parse(t.savedAt)) / 86400000)
      .filter((d) => d >= 0);
    const avg = days.length ? (days.reduce((a, b) => a + b, 0) / days.length) : null;
    const stat = (value: string | number, label: string): HTMLLIElement => el('li', {}, el('b', { text: String(value) }), label);
    ul.append(
      stat(all.length, 'tracked'),
      stat(count('working'), 'in progress'),
      stat(opened, 'PRs opened'),
      stat(merged, 'merged'),
      stat(opened ? Math.round((merged / opened) * 100) + '%' : '-', 'merge rate'),
      stat(avg == null ? '-' : (avg < 1 ? '<1' : avg.toFixed(1)) + 'd', 'avg save → merge')
    );
  }

  function trackerCard(t: TrackedIssue): HTMLDivElement {
    const select = el('select', {
      'aria-label': 'Status for ' + t.title,
      onchange: (e: Event) => {
        const value = (e.target as HTMLSelectElement).value as Status;
        tracker[t.id].status = value;
        tracker[t.id].mergedAt = value === 'merged' ? new Date().toISOString() : null;
        store.set(KEYS.tracker, tracker);
        renderTracker();
      }
    }, STATUSES.map(([k, l]) => el('option', { value: k, text: l, selected: k === t.status })));

    const note = el('textarea', {
      placeholder: 'Notes: plan, PR link, maintainer replies…', 'aria-label': 'Notes for ' + t.title,
      onchange: (e: Event) => { tracker[t.id].note = (e.target as HTMLTextAreaElement).value; store.set(KEYS.tracker, tracker); }
    });
    note.value = t.note || '';

    return el('div', { class: 'tcard' },
      el('div', { class: 'repo', text: `${t.repo} · #${t.number}` }),
      el('a', { href: safeGithubUrl(t.url), target: '_blank', rel: 'noopener noreferrer', text: t.title }),
      select, note,
      el('div', { class: 'row' },
        el('span', { class: 'hint', text: 'saved ' + ago(t.savedAt) }),
        el('button', { class: 'ghost', type: 'button', text: 'Remove', onclick: () => { delete tracker[t.id]; store.set(KEYS.tracker, tracker); renderTracker(); render(); } })
      )
    );
  }

  function exportTracker(): void {
    const blob = new Blob([JSON.stringify(Object.values(tracker), null, 2)], { type: 'application/json' });
    const href = URL.createObjectURL(blob);
    const a = el('a', { href, download: 'firstpr-tracker.json' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  function isStatus(s: unknown): s is Status {
    return STATUSES.some(([k]) => k === s);
  }

  function importTracker(file: File): void {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        if (typeof reader.result !== 'string') throw new Error('bad');
        const list: unknown = JSON.parse(reader.result);
        if (!Array.isArray(list)) throw new Error('bad');
        for (const t of list as Array<Partial<TrackedIssue> | null>) {
          if (t && typeof t.id === 'number' && Number.isFinite(t.id) && typeof t.title === 'string' && typeof t.repo === 'string' && isStatus(t.status)) {
            tracker[t.id] = {
              id: t.id,
              repo: t.repo,
              number: Number(t.number) || 0,
              title: t.title,
              url: safeGithubUrl(t.url),
              status: t.status,
              note: String(t.note || ''),
              savedAt: t.savedAt || new Date().toISOString(),
              mergedAt: t.status === 'merged' ? (t.mergedAt || null) : null
            };
          }
        }
        store.set(KEYS.tracker, tracker);
        renderTracker();
      } catch { alert('That file is not a valid FirstPR export.'); }
    };
    reader.readAsText(file);
  }

  /* ---------- tabs, settings, init ---------- */
  function showTab(name: 'discover' | 'tracker'): void {
    for (const t of ['discover', 'tracker'] as const) {
      $('#' + t).hidden = t !== name;
      $('#tab-' + t).setAttribute('aria-selected', String(t === name));
    }
    if (name === 'tracker') renderTracker();
  }

  function init(): void {
    const langSel = $<HTMLSelectElement>('#f-lang');
    langSel.append(el('option', { value: '', text: 'Any language' }), ...LANGS.map((l) => el('option', { value: l, text: l })));

    applyTheme(store.get<string | null>(KEYS.theme, null));
    const saved = store.get<Partial<Filters> | null>(KEYS.filters, null);
    if (saved) {
      for (const [id, key] of FILTER_FIELDS) {
        const v = saved[key];
        if (v != null) $<HTMLInputElement | HTMLSelectElement>('#' + id).value = v;
      }
    } else {
      langSel.value = 'JavaScript';
    }
    applyUrlFilters(); // a shared link wins over saved filters

    $('#filters').addEventListener('submit', (e) => { e.preventDefault(); void runSearch(true); });
    $('#f-diff').addEventListener('change', () => {
      if (state.items.length) {
        state.lastQuery = { ...(state.lastQuery || readFilters()), diff: $<HTMLSelectElement>('#f-diff').value };
        render();
      }
    });
    $('#more').addEventListener('click', () => { void runSearch(false); });
    $('#share').addEventListener('click', () => { void copyLink(); });
    $('#theme-toggle').addEventListener('click', toggleTheme);
    $('#tab-discover').addEventListener('click', () => showTab('discover'));
    $('#tab-tracker').addEventListener('click', () => showTab('tracker'));
    $('#export').addEventListener('click', exportTracker);
    $('#import').addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (file) importTracker(file);
      input.value = '';
    });

    const dlg = $<HTMLDialogElement>('#settings');
    const tokenInput = $<HTMLInputElement>('#token');
    $('#open-settings').addEventListener('click', () => { tokenInput.value = store.get<string>(KEYS.token, ''); dlg.showModal(); });
    $('#token-save').addEventListener('click', () => {
      const v = tokenInput.value.trim();
      if (v) store.set(KEYS.token, v); else store.remove(KEYS.token);
    });
    $('#token-clear').addEventListener('click', () => { store.remove(KEYS.token); tokenInput.value = ''; dlg.close(); });

    renderTracker();
    void runSearch(true);
  }

  init();
})();
