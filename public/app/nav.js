// Screen history for the one-page app (Dec 17 call: "the back button
// exits the whole site").
//
// The homepage shows every screen (Market, Services, a profile...) as a
// panel over the same page, so before this file the browser had one history
// entry for the whole visit and Back left SOVR1N. Now:
//
//   - each screen is a history entry with a #/ address, so browser Back and
//     Forward step one screen, and a refresh or a shared link reopens it;
//   - an open listing, sign-in box, messages panel or menu is an entry too,
//     so Back closes it before it leaves the screen under it;
//   - the in-site back arrows do the same as browser Back, and on a screen
//     opened straight from a link they go to the screen above it (a form goes
//     to its list) by replacing the entry, so normal history is never trapped.
//
// Code that opens a screen just calls App.openModule as before; this file
// records it. Overlays report themselves with Nav.overlayOpened(kind), and
// user-initiated closes go through Nav.dismiss(kind, close).

const Nav = {
  restoring: false,   // true while we redraw a screen for Back/Forward
  depthSeen: 0,       // depth of the newest entry we know about
  replaceNext: false, // next commit replaces the entry instead of adding one

  // The screen above each screen, for in-site Back on a direct link.
  PARENTS: {
    'create-market': 'services-buyer',
    'create-service': 'service-providers',
    'post-load': 'load-board',
    'add-equipment': 'transportation',
    'transportation-class': 'transportation',
  },

  // Screens that need an account.
  SIGNED_IN: new Set(['create', 'create-market', 'create-service', 'post-load', 'add-equipment', 'my-profile']),

  OVERLAYS: ['detail', 'auth', 'chat', 'drawer'],

  state() {
    const s = history.state;
    return s && s.sov ? s : null;
  },

  url(module, id) {
    const base = location.pathname + location.search;
    if (!module) return base;
    return base + '#/' + module + (id ? '/' + encodeURIComponent(id) : '');
  },

  parse(hash) {
    const match = /^#\/([a-z-]+)(?:\/([^/?#]+))?$/.exec((hash || '').split('?overlay=')[0]);
    if (!match) return null;
    let id = null;
    try { id = match[2] ? decodeURIComponent(match[2]) : null; } catch (_) { id = null; }
    return { module: match[1], id };
  },

  // Record that App.openModule just showed a screen (or Home, module null).
  commit(module, id) {
    if (this.restoring) return;
    const cur = this.state();
    const next = { sov: 1, module: module || null, id: id || null, overlay: null };
    const same = cur && cur.module === next.module && (cur.id || null) === next.id;
    // An overlay entry on top (an open listing, the sign-in box) gives way to
    // the new screen, so Back from the new screen returns to the list, not
    // to an overlay that is no longer showing.
    const replace = this.replaceNext || !cur || same || !!cur.overlay;
    this.replaceNext = false;
    if (replace) {
      next.depth = cur ? cur.depth : 0;
      history.replaceState(next, '', this.url(next.module, next.id));
    } else {
      next.depth = cur.depth + 1;
      history.pushState(next, '', this.url(next.module, next.id));
    }
    this.depthSeen = next.depth;
  },

  // An overlay opened over the current screen.
  overlayOpened(kind, detail = null) {
    if (this.restoring) return;
    const cur = this.state();
    if (!cur) return;
    if (cur.overlay === kind && (!detail || (cur.detail?.type === detail.type && cur.detail?.id === detail.id))) return;
    const next = Object.assign({}, cur, { overlay: kind, detail });
    const screenUrl = this.url(cur.module, cur.id);
    const overlayUrl = screenUrl + (screenUrl.includes('#') ? '' : '#') + '?overlay=' + encodeURIComponent(kind);
    if (cur.overlay) {
      // One overlay swapped for another (a listing's Message button opens
      // the messages panel): keep a single entry.
      history.replaceState(next, '', overlayUrl);
    } else {
      next.depth = cur.depth + 1;
      history.pushState(next, '', overlayUrl);
    }
    this.depthSeen = next.depth;
  },

  // The visitor closed an overlay (its X, the backdrop, Escape). If the
  // overlay owns the top entry, step back so Back is not needed twice.
  dismiss(kind, close) {
    const cur = this.state();
    if (cur && cur.overlay === kind) {
      if (kind === 'detail') close();
      history.back();
      return;
    }
    close();
  },

  isOpen(kind) {
    switch (kind) {
      case 'detail': return !!document.querySelector('#detail-panel.active');
      case 'auth': return !!document.querySelector('.auth-modal.open');
      case 'chat': return !!document.querySelector('#chat-panel.open');
      case 'drawer': return !!document.querySelector('#hamburger-drawer.open');
      default: return false;
    }
  },

  closeOverlay(kind) {
    switch (kind) {
      case 'detail': App.closeDetailView(); break;
      case 'auth': Auth.closeAllModals(); break;
      case 'chat': if (typeof Messages !== 'undefined') Messages.close(); break;
      case 'drawer': if (App.closeHamburgerDrawer) App.closeHamburgerDrawer(); break;
    }
  },

  // Show the screen for a route without adding history.
  show(route) {
    let module = route && route.module;
    if (module && !document.getElementById('mod-' + module)) module = null;
    if (module && this.SIGNED_IN.has(module) && !Auth.isLoggedIn()) {
      // Signed out on a members-only screen (an old link, or Back after
      // signing out): show the list above it and fix the address.
      module = this.PARENTS[module] || null;
      history.replaceState(Object.assign({}, this.state() || { sov: 1, depth: 0 }, { module, id: null, overlay: null }), '', this.url(module, null));
    }
    const id = route && route.id;
    this.restoring = true;
    try {
      if (!module) { App.closeAllModules(); return; }
      switch (module) {
        case 'transportation':
          Marketplace.openTransportation();
          break;
        case 'transportation-class':
          if (Marketplace.classes[id] && Marketplace.classes[id].open) {
            Marketplace.openTransportation();
            Marketplace.openClass(id);
          } else {
            Marketplace.openTransportation();
          }
          break;
        case 'public-profile':
          if (id) People.openProfile(id); else App.closeAllModules();
          break;
        case 'my-profile':
          Marketplace.openProfile();
          break;
        default:
          App.openModule(module);
      }
    } finally {
      this.restoring = false;
    }
  },

  onPopState() {
    const cur = this.state();
    if (cur) this.depthSeen = cur.depth;
    const keep = cur ? cur.overlay : null;
    this.restoring = true;
    try {
      this.OVERLAYS.forEach(kind => { if (kind !== keep && this.isOpen(kind)) this.closeOverlay(kind); });
      if (App.closeRoleModal) App.closeRoleModal();
    } finally {
      this.restoring = false;
    }
    const route = this.parse(location.hash);
    const module = route ? route.module : null;
    const id = route ? route.id : null;
    const sameScreen = module === App.activeModule && (id || null) === (App.activeParam || null);
    if (!cur && !sameScreen) {
      // An entry we did not make (an in-page #anchor). Give it a state so
      // the depth count stays right.
      history.replaceState({ sov: 1, module, id, overlay: null, depth: this.depthSeen + 1 }, '', location.href);
    }
    if (!sameScreen) this.show(route);
    if (keep === 'detail' && cur.detail && !this.isOpen('detail')) {
      const { type, id: detailId } = cur.detail;
      if (type === 'listing') App.openDetailView(detailId);
      if (type === 'load') App.openLoadDetail(detailId, () => {
        const now = this.state();
        return now?.overlay === 'detail' && now.depth === cur.depth && now.detail?.type === type && now.detail?.id === detailId;
      });
    }
  },

  // In-site back arrow on a screen.
  back() {
    const cur = this.state();
    if (cur && cur.depth > 0) {
      history.back();
      return;
    }
    // Opened straight from a link: go to the screen above it, in place.
    const parent = this.PARENTS[App.activeModule] || null;
    this.replaceNext = true;
    if (parent === 'transportation') {
      Marketplace.openTransportation();
    } else if (parent) {
      App.openModule(parent);
    } else {
      App.goHome();
    }
    this.replaceNext = false;
  },

  // Escape closes the top layer, the same as Back.
  onEscape() {
    for (const kind of ['auth', 'detail', 'drawer', 'chat']) {
      if (this.isOpen(kind)) {
        this.dismiss(kind, () => this.closeOverlay(kind));
        return;
      }
    }
    if (document.getElementById('role-modal')?.classList.contains('open')) {
      App.closeRoleModal();
      return;
    }
    if (App.activeModule) this.back();
  },

  async init() {
    const cur = this.state();
    const route = this.parse(location.hash);
    if (cur) {
      // A refresh keeps its history entry; drop any overlay it was showing.
      history.replaceState(Object.assign({}, cur, { overlay: null, detail: null }), '', this.url(cur.module, cur.id));
      this.depthSeen = cur.depth;
    } else {
      history.replaceState({ sov: 1, module: route ? route.module : null, id: route ? route.id : null, overlay: null, depth: 0 }, '', location.href);
    }
    if (!route) return;
    // Members-only screens wait for the saved sign-in to load.
    if (this.SIGNED_IN.has(route.module) && Auth.ready) {
      try { await Auth.ready; } catch (_) { /* show() falls back to the list */ }
    }
    this.show(route);
  },
};

window.addEventListener('popstate', () => Nav.onPopState());

App.back = () => Nav.back();

// Home from a breadcrumb, the bottom bar or the header.
App.goHome = function (options = {}) {
  Nav.OVERLAYS.forEach(kind => { if (Nav.isOpen(kind)) Nav.closeOverlay(kind); });
  App.closeAllModules();
  if (options.replace) Nav.replaceNext = true;
  Nav.commit(null, null);
  window.scrollTo(0, 0);
};

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  Nav.onEscape();
});

document.addEventListener('DOMContentLoaded', () => { Nav.init(); });
