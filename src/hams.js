'use strict';

// Shared by the website, portable clock and the two WebKit apps.
class HamsPanel {
  constructor(catalog, home, preview) {
    this.catalog = catalog;
    this.home = home;
    this.preview = preview;
    this.schedule = new Activations.Schedule();
    this.cacheKey = 'geoline.hams.v1';
    this.attempt = 0;
    try {
      const saved = JSON.parse(localStorage.getItem(this.cacheKey));
      if (saved) this.schedule.ingest(saved);
    } catch { /* Expired, invalid or unavailable local storage. */ }
    this.tab = document.getElementById('hamsTab');
    this.tracking = document.getElementById('trackingTab');
    this.filter = document.getElementById('hamsLocal');
    this.tab.onclick = () => this.choose(true);
    this.tracking.onclick = () => this.choose(false);
    this.filter.onchange = () => this.render();
  }

  choose(show) {
    this.tab.setAttribute('aria-pressed', String(show));
    this.tracking.setAttribute('aria-pressed', String(!show));
    document.getElementById('trackingPanel').hidden = show;
    document.getElementById('hamsPanel').hidden = !show;
    document.getElementById('satPanel').scrollTop = 0;
    this.render();
  }

  async refresh() {
    const now = Date.now();
    if (this.loading || document.hidden || now - this.attempt < 60000 ||
        now - this.schedule.saved.checked < Activations.interval) return;
    this.loading = true;
    this.attempt = now;
    this.render();
    try {
      const handler = window.webkit?.messageHandlers?.hamsat;
      let payload;
      if (handler) {
        payload = JSON.parse(await handler.postMessage('alerts'));
      } else {
        const url = location.protocol === 'file:' ? 'https://geoline.app/api/alerts.json' : '/api/alerts.json';
        const response = await fetch(url, {
          credentials: 'omit', cache: 'no-cache', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error('Hams.at snapshot unavailable');
        payload = await response.json();
        if (!payload.checked) throw Error('Missing Hams.at timestamp');
      }
      const saved = this.schedule.ingest(payload);
      this.failed = false;
      try { localStorage.setItem(this.cacheKey, JSON.stringify(saved)); } catch { /* Memory only. */ }
    } catch {
      this.failed = true;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  render() {
    const el = (id) => document.getElementById(id);
    const now = Date.now();
    const home = this.home();
    const checked = this.schedule.saved.checked;
    const available = checked && now - checked <= Activations.maxAge;
    const alerts = this.schedule.upcoming(this.catalog, home, now);
    el('hamsCount').textContent = available ? String(alerts.length) : '';
    const counts = new Map();
    for (const a of alerts) counts.set(a.number, (counts.get(a.number) || 0) + 1);
    for (const bird of Orbits.list) {
      const count = counts.get(bird.id);
      const mode = el('inspect-' + bird.id).querySelector('em');
      mode.textContent = bird.mode + (count ? ' · ' + count + (count === 1 ? ' alert' : ' alerts') : '');
      mode.classList.toggle('announced', !!count);
    }
    if (el('hamsPanel').hidden) return;
    el('hamsHome').textContent = GeoLine.grid(home);
    const cached = this.failed || now - checked > 2 * Activations.interval;
    el('hamsStatus').textContent = this.loading ? 'Checking…' : !available ? 'Offline' :
      (cached ? 'Saved ' : 'Updated ') + GeoLine.iso(checked).slice(11, 16) + ' UTC';
    const shown = alerts.filter((a) => !this.filter.checked || (a.overlap && a.overlap.set > now));
    el('hamsEmpty').hidden = shown.length > 0;
    el('hamsEmpty').textContent = !available ? this.loading ? 'Checking Hams.at…' : 'No recent schedule available.'
      : !alerts.length ? 'No upcoming activations announced.' : 'No predicted overlaps. Turn off the filter to see all alerts.';
    const list = el('hamsList');
    const previous = document.activeElement;
    const focused = list.contains(previous) ? previous.closest('article')?.dataset.alert : null;
    list.replaceChildren(...shown.map((a) => this.card(a, now)));
    if (focused) {
      const card = Array.from(list.children).find((item) => item.dataset.alert === focused);
      (card?.querySelector(previous.tagName) ?? this.filter).focus({ preventScroll: true });
    }
  }

  card(a, now) {
    const item = document.createElement('article');
    item.className = 'activation';
    item.dataset.alert = a.id;
    const add = (tag, value, parent = item) => {
      const el = document.createElement(tag);
      el.textContent = value;
      parent.append(el);
      return el;
    };
    const name = add('strong', a.call);
    add('b', a.satellite, name);
    add('span', a.grids + (a.radio ? ' · ' + a.radio : ''));
    add('span', (a.start <= now ? 'Scheduled now · ' : '') + a.schedule);
    const visible = a.overlap && a.overlap.set > now;
    add('small', visible ? 'In range ' + a.visibility : a.overlap ? 'Local window ended' : a.visibility)
      .classList.toggle('above', !!visible);
    if (a.comment) add('p', a.comment);
    const actions = add('div', '');
    if (a.preview !== null) {
      const button = add('button', 'Preview ' + a.previewTime, actions);
      button.setAttribute('aria-label', 'Preview ' + a.call + ' on ' + a.satellite + ' · ' + a.schedule);
      button.onclick = () => this.preview(a);
    }
    const link = add('a', 'Hams.at ↗', actions);
    link.href = a.url;
    link.className = 'hamsLink';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return item;
  }
}
