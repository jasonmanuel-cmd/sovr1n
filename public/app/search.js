const Search = {
  currentQuery: '',
  timers: {},

  init() {
    document.querySelectorAll('.search-input').forEach(input => {
      input.addEventListener('input', () => {
        this.handleSearch(input.value, input.dataset.module);
      });
    });
  },

  // Debounced entry point — inline oninput handlers call this on every keystroke.
  handleSearch(query, moduleType) {
    clearTimeout(this.timers[moduleType]);
    this.timers[moduleType] = setTimeout(() => this.runSearch(query, moduleType), 350);
  },

  async runSearch(query, moduleType) {
    this.currentQuery = (query || '').trim();
    const container = document.getElementById(`search-results-${moduleType}`);
    if (!container) return;

    if (!this.currentQuery) {
      container.innerHTML = '';
      return;
    }

    const city = App.currentCity || CONFIG.DEFAULT_CITY;
    const needle = this.currentQuery.toLowerCase();

    try {
      // Loads: driver gigs + load board search loads (not listings).
      if (moduleType === 'drivers' || moduleType === 'load-board') {
        const data = await Utils.api('GET', `/loads?city=${encodeURIComponent(city)}&status=open&limit=50`);
        const loads = (data.loads || []).filter(load =>
          [load.title, load.description, load.pickup_address, load.dropoff_address]
            .filter(Boolean).join(' ').toLowerCase().includes(needle));
        this.renderInto(container, loads, items => {
          items.forEach(l => { App._listingsCache[l.id] = l; });
          if (moduleType === 'drivers') App.renderDriverGigs(items, container.id);
          else App.renderLoadBoard(items, container.id);
        });
        return;
      }

      // Providers: search the provider directory (not listings).
      if (moduleType === 'service-providers') {
        const data = await Utils.api('GET', `/providers?city=${encodeURIComponent(city)}&limit=50`);
        const providers = (data.providers || []).filter(p =>
          [p.business_name, p.description, p.category]
            .filter(Boolean).join(' ').toLowerCase().includes(needle));
        this.renderInto(container, providers, items => {
          items.forEach(p => { App._listingsCache[p.id] = p; });
          App.renderProviders(items, container.id);
        });
        return;
      }

      // Marketplace: search listings across item + service types.
      const listings = await Listings.search(this.currentQuery, city);
      this.renderInto(container, listings, items => {
        items.forEach(l => { App._listingsCache[l.id] = l; });
        container.innerHTML = items.map(l => Utils.renderListingCard(l)).join('');
      });
    } catch (err) {
      container.innerHTML = `
        <div class="error-banner" role="alert">
          <span class="error-banner-icon" aria-hidden="true">!</span>
          <span>${Utils.escapeHtml(err.message)}</span>
          <button class="btn-secondary btn-sm" style="margin-top:12px;" onclick="Search.handleSearch('${Utils.escapeHtml(this.currentQuery).replace(/'/g, '&#39;')}','${moduleType}')">Try again</button>
        </div>
      `;
    }
  },

  renderInto(container, items, render) {
    if (!items.length) {
      container.innerHTML = `<div class="empty-state"><p>No results for &ldquo;${Utils.escapeHtml(this.currentQuery)}&rdquo;</p></div>`;
      return;
    }
    render(items);
  },

  clearResults(moduleType) {
    const container = document.getElementById(`search-results-${moduleType}`);
    if (container) container.innerHTML = '';
  },
};

window.Search = Search;
