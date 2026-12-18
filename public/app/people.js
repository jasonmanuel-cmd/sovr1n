// Public profiles and member-to-member messages (Dec 12 meeting).
// Poster names on listings and loads open People.openProfile(id);
// "Message" and "Contact" buttons open Messages.openWith(id).

const People = {
  request: 0,

  el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  },

  // Same-origin API paths and https URLs only.
  safeImage(url) {
    return /^(https:\/\/|\/api\/)/i.test(url || '') ? url : '';
  },

  avatar(person, size = 32) {
    const wrap = this.el('span', 'person-avatar');
    wrap.style.setProperty('--avatar-size', size + 'px');
    const src = this.safeImage(person?.avatarUrl);
    if (src) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = src;
      img.loading = 'lazy';
      wrap.append(img);
    } else {
      wrap.textContent = Utils.initials(person?.name || '');
    }
    return wrap;
  },

  // HTML for a clickable poster name inside template-string cards.
  linkHtml(person, userId) {
    if (!person || !userId) return '';
    const id = Utils.escapeHtml(String(userId));
    const src = this.safeImage(person.avatarUrl);
    const face = src
      ? `<img src="${Utils.escapeHtml(src)}" alt="" loading="lazy">`
      : Utils.escapeHtml(Utils.initials(person.name));
    return `<button type="button" class="poster-link" onclick="event.stopPropagation();People.openProfile('${id}')" onkeydown="event.stopPropagation()" aria-label="View ${Utils.escapeHtml(person.name)}'s profile"><span class="person-avatar" style="--avatar-size:22px">${face}</span>${Utils.escapeHtml(person.name)}</button>`;
  },

  async openProfile(userId) {
    if (!userId) return;
    App.closeDetailView();
    const request = ++this.request;
    App.openModule('public-profile', { id: userId });
    const body = document.getElementById('public-profile-body');
    const status = document.getElementById('public-profile-status');
    body.replaceChildren();
    status.textContent = 'Loading profile…';
    try {
      const data = await Utils.api('GET', '/users/' + encodeURIComponent(userId));
      if (request !== this.request) return;
      status.textContent = '';
      this.renderProfile(data, body);
    } catch (error) {
      if (request === this.request) status.textContent = error.message;
    }
  },

  // Website, social pages, email and phone a member chose to show
  // (Dec 17 call). The API only sends them when the member ticked "show".
  contactList(contact) {
    if (!contact) return null;
    const links = [];
    const web = url => {
      if (!/^https?:\/\//i.test(url || '')) return null;
      const a = this.el('a', 'contact-link');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer nofollow ugc';
      let label = url;
      try { const u = new URL(url); label = (u.hostname.replace(/^www\./, '') + u.pathname).replace(/\/$/, ''); } catch (_) { /* keep url */ }
      a.textContent = label;
      return a;
    };
    if (contact.website) { const a = web(contact.website); if (a) links.push(['Website', a, 'website']); }
    (contact.social || []).forEach(url => { const a = web(url); if (a) links.push(['Social', a, 'social']); });
    if (contact.email && /^[^\s@]+@[^\s@]+$/.test(contact.email)) {
      const a = this.el('a', 'contact-link', contact.email);
      a.href = 'mailto:' + contact.email;
      links.push(['Email', a, 'email']);
    }
    if (contact.phone) {
      const a = this.el('a', 'contact-link', contact.phone);
      a.href = 'tel:' + contact.phone.replace(/[^\d+]/g, '');
      links.push(['Phone', a, 'phone']);
    }
    const labels = { message: 'SOVR1N messages', email: 'email', phone: 'phone', website: 'their website', social: 'their social page' };
    if (!links.length && contact.preferred === 'message') return null;
    const box = this.el('div', 'public-profile-contact');
    if (contact.preferred) box.append(this.el('p', 'public-profile-prefers', 'Prefers ' + (labels[contact.preferred] || 'SOVR1N messages')));
    if (links.length) {
      const list = this.el('dl', 'contact-list');
      links.forEach(([label, link]) => {
        const row = this.el('div');
        row.append(this.el('dt', null, label));
        const dd = this.el('dd');
        dd.append(link);
        row.append(dd);
        list.append(row);
      });
      box.append(list);
    }
    return box;
  },

  renderProfile(data, body) {
    const { profile, listings = [], equipment = [], events = [] } = data;
    const isMe = Auth.currentUser?.id === profile.id;
    const card = this.el('section', 'public-profile-card');
    card.append(this.avatar(profile, 88));
    card.append(this.el('h1', 'public-profile-name', profile.name));
    if (profile.businessName) card.append(this.el('p', 'public-profile-sub', profile.businessName));
    const since = new Date(profile.memberSince || '');
    const meta = [
      profile.city,
      Number.isNaN(since.getTime()) ? null : 'Member since ' + since.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      profile.rating ? profile.rating.average.toFixed(1) + ' / 5 (' + profile.rating.count + ')' : 'No ratings yet',
    ].filter(Boolean).join(' · ');
    card.append(this.el('p', 'public-profile-meta', meta));
    if (profile.bio) card.append(this.el('p', 'public-profile-bio', profile.bio));
    const contact = this.contactList(profile.contact);
    if (contact) card.append(contact);
    const actions = this.el('div', 'public-profile-actions');
    if (isMe) {
      actions.append(Marketplace.action('Edit my profile', () => Marketplace.openProfile({ edit: true })));
    } else {
      const message = this.el('button', 'btn-primary btn-sm', 'Message ' + profile.name);
      message.type = 'button';
      message.addEventListener('click', () => Messages.openWith(profile.id, profile));
      actions.append(message);
    }
    card.append(actions);
    body.append(card);

    for (const [type, title] of [['market', 'For sale'], ['service', 'Services offered']]) {
      const items = listings.filter(item => item.type === type);
      if (!items.length) continue;
      body.append(this.el('h2', 'module-subhead', title));
      const grid = this.el('div', 'listing-grid');
      items.forEach(item => { App._listingsCache[item.id] = { ...item, user_id: profile.id, poster: profile }; });
      grid.innerHTML = items.map(item => Utils.renderListingCard({ ...item, user_id: profile.id })).join('');
      body.append(grid);
    }

    if (equipment.length) {
      body.append(this.el('h2', 'module-subhead', 'Fleet'));
      const list = this.el('ul', 'fleet-list');
      equipment.forEach(item => list.append(Marketplace.equipmentRow(item)));
      body.append(list);
    }

    if (events.length) {
      body.append(this.el('h2', 'module-subhead', 'Upcoming events'));
      const list = this.el('ul', 'calendar-list');
      Calendar.render(list, events.map(event => ({ ...event, poster: null })));
      body.append(list);
    }

    if (!listings.length && !equipment.length && !events.length) {
      body.append(this.el('p', 'marketplace-note', 'No active listings yet.'));
    }
  },
};

const Messages = {
  active: null, // { id, name, avatarUrl } of the member in the open thread
  request: 0,

  panel() { return document.getElementById('chat-panel'); },

  open() {
    const panel = this.panel();
    if (!panel.classList.contains('open')) panel.classList.add('open');
    if (typeof Nav !== 'undefined') Nav.overlayOpened('chat');
  },

  close() { this.panel().classList.remove('open'); },

  // The visitor closed the panel: Back closes it too.
  dismiss() {
    if (typeof Nav === 'undefined') { this.close(); return; }
    Nav.dismiss('chat', () => this.close());
  },

  toggle() {
    const panel = this.panel();
    if (panel.classList.contains('open')) { this.dismiss(); return; }
    this.open();
    this.active ? this.loadThread() : this.loadList();
  },

  setComposer(enabled, placeholder) {
    const input = document.getElementById('chat-input');
    const send = document.getElementById('chat-send');
    input.disabled = !enabled;
    input.setAttribute('aria-disabled', String(!enabled));
    input.placeholder = placeholder;
    send.disabled = !enabled;
  },

  setHeader(title, subtitle, canGoBack) {
    document.getElementById('chat-title').textContent = title;
    document.getElementById('chat-subtitle').textContent = subtitle;
    document.getElementById('chat-back').hidden = !canGoBack;
  },

  notice(title, text, action) {
    const box = People.el('div', 'empty-state');
    box.style.cssText = 'margin:auto;padding:32px 24px;';
    box.append(People.el('p', 'chat-notice-title', title), People.el('p', null, text));
    if (action) box.append(action);
    document.getElementById('chat-messages').replaceChildren(box);
  },

  requireLogin() {
    if (Auth.isLoggedIn()) return true;
    this.setHeader('Messages', 'Local conversations', false);
    this.setComposer(false, 'Sign in to send messages');
    const signIn = People.el('button', 'btn-primary btn-sm', 'Sign in');
    signIn.type = 'button';
    signIn.addEventListener('click', () => { this.close(); Auth.openModal('login-modal'); });
    this.notice('Sign in to message', 'Messages are between SOVR1N members. Sign in or create a free account.', signIn);
    return false;
  },

  async loadList() {
    this.active = null;
    this.setHeader('Messages', 'Local conversations', false);
    this.setComposer(false, 'Open a conversation to reply');
    if (!this.requireLogin()) return;
    const request = ++this.request;
    try {
      const data = await Utils.api('GET', '/messages');
      if (request !== this.request) return;
      this.updateBadge(data.unread);
      if (!data.conversations.length) {
        this.notice('No messages yet', 'Tap a seller or driver name on any listing, then choose Message.');
        return;
      }
      const list = People.el('ul', 'chat-list');
      data.conversations.forEach(conversation => {
        const item = document.createElement('li');
        const button = People.el('button', 'chat-list-item');
        button.type = 'button';
        const text = People.el('span', 'chat-list-text');
        text.append(People.el('strong', null, conversation.with?.name || 'Member'), People.el('span', null, Utils.truncate(conversation.lastMessage, 60)));
        button.append(People.avatar(conversation.with, 36), text);
        if (conversation.unread) button.append(People.el('span', 'chat-unread', String(conversation.unread)));
        button.addEventListener('click', () => this.openWith(conversation.with.id, conversation.with));
        item.append(button);
        list.append(item);
      });
      document.getElementById('chat-messages').replaceChildren(list);
    } catch (error) {
      if (request === this.request) this.notice('Messages unavailable', error.message);
    }
  },

  openWith(userId, person) {
    App.closeDetailView();
    this.active = { id: userId, name: person?.name || 'Member', avatarUrl: person?.avatarUrl };
    this.open();
    this.loadThread();
  },

  async loadThread() {
    const other = this.active;
    this.setHeader(other.name, 'Direct message', true);
    if (!this.requireLogin()) return;
    if (Auth.currentUser?.id === other.id) {
      this.notice('This is you', "You can't message yourself.");
      return;
    }
    this.setComposer(true, 'Message ' + other.name);
    const request = ++this.request;
    try {
      const data = await Utils.api('GET', '/messages?with=' + encodeURIComponent(other.id));
      if (request !== this.request) return;
      this.active = { ...other, ...data.with };
      this.setHeader(this.active.name, 'Direct message', true);
      this.renderThread(data.messages);
      this.refreshBadge();
    } catch (error) {
      if (request === this.request) this.notice('Conversation unavailable', error.message);
    }
  },

  renderThread(messages) {
    const box = document.getElementById('chat-messages');
    if (!messages.length) {
      this.notice('Say hello', 'Ask about the listing, pickup times, or price. Keep payments on SOVR1N.');
    } else {
      box.replaceChildren(...messages.map(message => this.bubble(message)));
    }
    box.scrollTop = box.scrollHeight;
    document.getElementById('chat-input').focus();
  },

  bubble(message) {
    const node = People.el('div', 'chat-msg ' + (message.mine ? 'sent' : 'received'), message.text);
    node.title = new Date(message.createdAt).toLocaleString();
    return node;
  },

  async send() {
    const input = document.getElementById('chat-input');
    const text = input.value.trim();
    if (!text || !this.active) return;
    const send = document.getElementById('chat-send');
    send.disabled = true;
    try {
      const data = await Utils.api('POST', '/messages', { to: this.active.id, text });
      input.value = '';
      const box = document.getElementById('chat-messages');
      if (!box.querySelector('.chat-msg')) box.replaceChildren();
      box.append(this.bubble(data.message));
      box.scrollTop = box.scrollHeight;
    } catch (error) {
      Utils.showToast(error.message, 'error');
    } finally {
      send.disabled = false;
      input.focus();
    }
  },

  updateBadge(count) {
    const badge = document.getElementById('chat-badge');
    if (!badge) return;
    badge.textContent = count > 9 ? '9+' : String(count || '');
    badge.hidden = !count;
  },

  async refreshBadge() {
    if (!Auth.isLoggedIn()) { this.updateBadge(0); return; }
    try {
      const data = await Utils.api('GET', '/messages');
      this.updateBadge(data.unread);
    } catch (_) { /* badge is best effort */ }
  },

  init() {
    document.getElementById('chat-form')?.addEventListener('submit', event => {
      event.preventDefault();
      this.send();
    });
    document.getElementById('chat-back')?.addEventListener('click', () => this.loadList());
    const afterAuth = Auth.onAuthSuccess;
    Auth.onAuthSuccess = function (...args) {
      const result = afterAuth.apply(this, args);
      Messages.refreshBadge();
      return result;
    };
    this.refreshBadge();
  },
};

window.People = People;
window.Messages = Messages;
document.addEventListener('DOMContentLoaded', () => Messages.init());
