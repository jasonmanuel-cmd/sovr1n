const Utils = {
  getHeaders() {
    const session = JSON.parse(localStorage.getItem('sourcn_session') || 'null');
    const headers = { 'Content-Type': 'application/json' };
    if (session?.accessToken) {
      headers['Authorization'] = `Bearer ${session.accessToken}`;
    }
    return headers;
  },

  async api(method, path, body = null) {
    const opts = {
      method,
      headers: this.getHeaders(),
    };
    if (body) opts.body = JSON.stringify(body);

    let res;
    try {
      res = await fetch(`${CONFIG.API_BASE}${path}`, opts);
    } catch (_) {
      throw new Error('Unable to reach the server. Please try again.');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed. Please try again.');
    return data;
  },

  timeAgo(date) {
    const seconds = Math.floor((Date.now() - new Date(date)) / 1000);
    if (seconds < 60) return 'just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    return `${Math.floor(seconds / 86400)}d ago`;
  },

  formatPrice(price) {
    if (!price) return '';
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
    }).format(price);
  },

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  },

  truncate(text, maxLen = 100) {
    if (!text || text.length <= maxLen) return text || '';
    return text.substring(0, maxLen) + '...';
  },

  debounce(fn, delay = 300) {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  },

  showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
  },

  renderStars(rating, count = 0) {
    const full = Math.floor(rating);
    const half = rating - full >= 0.5 && rating - full < 1 ? 1 : 0;
    const empty = 5 - full - half;
    let html = '<span class="stars">';
    for (let i = 0; i < full; i++) html += '<span class="star filled">★</span>';
    if (half) html += '<span class="star half">★</span>';
    for (let i = 0; i < empty; i++) html += '<span class="star">★</span>';
    html += `</span>`;
    if (count > 0) html += `<span class="rating-count">(${count})</span>`;
    return html;
  },

  initials(name) {
    if (!name) return '?';
    return name.split(/\s+/).map(w => w[0] || '').slice(0, 2).join('').toUpperCase();
  },

  // "ZIP 93308 · within 20 miles" from a listing's details, or '' (Dec 17
  // call: listings show a ZIP and radius, never a street address).
  // Dec 17 call: shown on every listing whose seller accepts cash.
  // Same words in the Terms and FAQ (src/pages/index.astro).
  CASH_NOTE: 'If you pay cash, you pay the seller directly. SOVR1N doesn\u2019t process cash payments, so there is no SOVR1N fee and no SOVR1N payment protection on that sale.',

  listingArea(details) {
    if (!details || !/^\d{5}$/.test(details.zip || '')) return '';
    return 'ZIP ' + details.zip + (details.radiusMiles ? ' \u00b7 within ' + details.radiusMiles + ' miles' : '');
  },

  renderListingCard(listing) {
    const user = listing.users;
    const photo = listing.photos?.[0] || '';
    const priceHtml = listing.price
      ? `<div class="listing-price">${this.formatPrice(listing.price)}</div>`
      : '';

    return `
      <div class="card card-interactive listing-card" data-id="${listing.id}" tabindex="0" role="button" onclick="App.openDetailView('${listing.id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();App.openDetailView('${listing.id}')}" aria-label="View details for ${this.escapeHtml(listing.title)}">
        <div class="listing-photo">
          ${photo ? `<img src="${this.escapeHtml(photo)}" alt="${this.escapeHtml(listing.title)}" loading="lazy">` : `<div class="listing-photo-placeholder" aria-hidden="true">${svgIcon('box', 30)}</div>`}
          ${listing.type ? `<span class="listing-type-chip">${listing.type === 'service' ? svgIcon('spark', 10) : svgIcon('bag', 10)} ${listing.type === 'service' ? 'Service' : 'Item'}</span>` : ''}
        </div>
        <div class="listing-info">
          <h4 class="listing-title">${this.escapeHtml(listing.title)}</h4>
          <p class="listing-desc">${this.escapeHtml(this.truncate(listing.description, 110))}</p>
          ${priceHtml}
          <div class="listing-meta">
            ${listing.poster && typeof People !== 'undefined' ? People.linkHtml(listing.poster, listing.user_id) : ''}
            ${this.listingArea(listing.details) ? `<span class="listing-area">${this.escapeHtml(this.listingArea(listing.details))}</span>` : ''}
            <span>${this.timeAgo(listing.created_at)}</span>
          </div>
        </div>
      </div>
    `;
  },
};

window.Utils = Utils;
