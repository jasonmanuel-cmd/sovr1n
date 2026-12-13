(() => {
  const state = document.getElementById('launch-state');
  const city = document.getElementById('launch-city');
  const form = document.getElementById('launch-request-form');
  if (!state || !city || !form) return;
  const initialCities = Array.from(city.options).map(option => option.cloneNode(true));
  const status = document.getElementById('launch-market-status');
  const formStatus = document.getElementById('launch-request-status');
  const requestedState = form.elements.namedItem('state');

  function syncMarket() {
    const active = state.value === 'CA';
    city.replaceChildren(...(active
      ? initialCities.map(option => option.cloneNode(true))
      : [new Option('No cities open yet', '')]));
    city.disabled = !active;
    requestedState.value = state.value;
    status.textContent = active ? 'Bakersfield is open in beta.' : 'No markets are open in this state yet. Request your city below.';
    for (const button of document.querySelectorAll('[data-launch-market]')) button.disabled = !active;
  }

  state.addEventListener('change', syncMarket);
  syncMarket();
  const disclosure = document.getElementById('launch-request');
  const availability = document.getElementById('launch-request-availability');
  async function checkAvailability() {
    if (!disclosure.open || !form.hidden) return;
    availability.textContent = 'Checking whether city requests are open.';
    try {
      const response = await fetch('/api/city-requests', {method:'HEAD',cache:'no-store'});
      if (response.status === 204) {
        form.hidden = false;
        availability.hidden = true;
        return;
      }
    } catch { /* Keep the form closed on network failure. */ }
    availability.textContent = 'City requests are not open right now. Please check back later.';
  }
  disclosure.addEventListener('toggle', checkAvailability);
  checkAvailability();

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.hidden) return;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    formStatus.textContent = 'Sending…';
    try {
      const response = await fetch('/api/city-requests', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success !== true) {
        formStatus.textContent = response.status === 400 && result?.error
          ? result.error : 'We couldn’t save your request. Please try again.';
        return;
      }
      form.reset();
      requestedState.value = state.value;
      formStatus.textContent = 'Your city request was received.';
    } catch {
      formStatus.textContent = 'We couldn’t save your request. Please try again.';
    } finally {
      button.disabled = false;
    }
  });

  const suggest = document.getElementById('launch-suggest-form');
  const suggestStatus = document.getElementById('launch-suggest-status');
  suggest?.addEventListener('submit', async event => {
    event.preventDefault();
    const button = suggest.querySelector('button[type="submit"]');
    button.disabled = true;
    suggestStatus.textContent = 'Sending…';
    try {
      const headers = {'Content-Type':'application/json'};
      const session = JSON.parse(localStorage.getItem('sourcn_session') || 'null');
      if (session?.accessToken) headers.Authorization = 'Bearer ' + session.accessToken;
      const response = await fetch('/api/suggestions', {
        method:'POST', headers, body:JSON.stringify(Object.fromEntries(new FormData(suggest))),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        suggestStatus.textContent = result?.error || 'We couldn’t send that. Please try again.';
        return;
      }
      suggest.reset();
      suggestStatus.textContent = 'Thanks! Your suggestion was sent.';
    } catch {
      suggestStatus.textContent = 'We couldn’t send that. Please try again.';
    } finally {
      button.disabled = false;
    }
  });
})();
