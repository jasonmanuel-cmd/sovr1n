(() => {
  const el = id => document.getElementById(id);
  const form = el('counts-form');
  const key = el('admin-key');
  const loadButton = form.querySelector('button');
  const list = el('market-list');
  const tbody = el('counts-table').tBodies[0];
  const status = el('counts-status');
  const filter = el('market-filter');
  const details = el('request-details');
  const heading = el('request-heading');
  const detailStatus = el('detail-status');
  const detailTable = el('detail-table');
  const prev = el('prev-requests');
  const next = el('next-requests');
  let secret = '';
  let cities = [];
  let city = null;
  let page = 1;
  let session = 0;
  let detailCall = 0;
  let detailsTrigger = null;

  function formatTime(value) {
    const date = value && new Date(value);
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleString() : 'Not available';
  }

  function clearDetails() {
    detailCall++;
    city = null;
    detailsTrigger = null;
    details.hidden = true;
    detailStatus.textContent = '';
    heading.textContent = 'Request details';
    detailTable.tBodies[0].replaceChildren();
    detailTable.hidden = prev.hidden = next.hidden = true;
  }

  function lock(message) {
    session++;
    secret = '';
    cities = [];
    key.value = '';
    filter.value = '';
    list.hidden = true;
    tbody.replaceChildren();
    clearDetails();
    loadButton.disabled = false;
    if (message) status.textContent = message;
  }

  async function read(params) {
    const response = await fetch('/api/city-requests' + (params ? '?' + params : ''), {
      headers: {'x-admin-secret': secret},
      cache: 'no-store',
      credentials: 'same-origin'
    });
    if (response.status === 401) throw new Error('Admin access was not accepted.');
    if (response.status === 429) throw new Error('Too many requests. Wait a minute and try again.');
    if (!response.ok) throw new Error('City requests are unavailable. Try again shortly.');
    return response.json();
  }

  function report(error) {
    return error instanceof TypeError ? "Couldn't connect. Try again shortly." : error.message;
  }

  function renderMarkets() {
    const term = filter.value.trim().toLocaleLowerCase('en-US');
    const shown = cities.filter(item => [item.city, item.state, item.city + ', ' + item.state, item.city + ' ' + item.state]
      .some(text => String(text).toLocaleLowerCase('en-US').includes(term)));
    tbody.replaceChildren();
    for (const item of shown) {
      const row = tbody.insertRow();
      for (const value of [item.state, item.city, item.count, formatTime(item.latest_requested_at)]) {
        row.insertCell().textContent = value;
      }
      const view = document.createElement('button');
      view.type = 'button';
      view.textContent = 'View requests';
      view.setAttribute('aria-label', 'View requests for ' + item.city + ', ' + item.state);
      view.addEventListener('click', () => {
        city = item;
        detailsTrigger = view;
        showDetails(1);
        heading.focus();
      });
      row.insertCell().append(view);
    }
    el('filter-status').textContent = shown.length === 0 && term ? 'No markets match this filter.' : '';
  }

  async function showDetails(targetPage) {
    if (!city || !secret) return;
    const call = ++detailCall;
    const { state, city_key } = city;
    heading.textContent = 'Requests for ' + city.city + ', ' + state;
    details.hidden = false;
    detailTable.hidden = prev.hidden = next.hidden = true;
    detailTable.tBodies[0].replaceChildren();
    detailStatus.textContent = 'Loading requests.';
    try {
      const result = await read(new URLSearchParams({state, city_key, page: targetPage}));
      if (call !== detailCall) return;
      if (!Array.isArray(result.requests)) throw new Error('City requests are unavailable. Try again shortly.');
      for (const item of result.requests) {
        const row = detailTable.tBodies[0].insertRow();
        row.insertCell().textContent = item.email;
        row.insertCell().textContent = formatTime(item.requested_at);
      }
      page = targetPage;
      detailTable.hidden = !result.requests.length;
      prev.hidden = page <= 1;
      next.hidden = !result.has_next_page;
      detailStatus.textContent = result.requests.length
        ? 'Page ' + page + '. Showing ' + result.requests.length + ' requests.'
        : 'No requests on this page.';
    } catch (error) {
      if (call !== detailCall) return;
      if (error.message === 'Admin access was not accepted.') {
        lock(error.message);
        key.focus();
      } else {
        detailStatus.textContent = report(error);
      }
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const entered = key.value;
    lock();
    secret = entered;
    const current = session;
    loadButton.disabled = true;
    status.textContent = 'Loading markets.';
    try {
      const result = await read();
      if (current !== session) return;
      if (!Array.isArray(result.cities)) throw new Error('City requests are unavailable. Try again shortly.');
      cities = result.cities;
      renderMarkets();
      list.hidden = false;
      status.textContent = cities.length
        ? cities.length + ' market' + (cities.length === 1 ? '' : 's') + ' loaded.'
        : 'No city requests yet.';
    } catch (error) {
      if (current === session) lock(report(error));
    } finally {
      if (current === session) loadButton.disabled = false;
    }
  });
  filter.addEventListener('input', () => {
    clearDetails();
    renderMarkets();
  });
  el('hide-details').addEventListener('click', () => {
    const trigger = detailsTrigger;
    clearDetails();
    trigger?.focus();
  });
  el('lock-crm').addEventListener('click', () => {
    lock('CRM locked.');
    key.focus();
  });
  prev.addEventListener('click', () => showDetails(page - 1));
  next.addEventListener('click', () => showDetails(page + 1));
  addEventListener('pagehide', () => lock('CRM locked.'));
})();
