(() => {
  const form = document.getElementById('counts-form');
  const table = document.getElementById('counts-table');
  const tbody = table.tBodies[0];
  const status = document.getElementById('counts-status');
  const key = document.getElementById('admin-key');
  const button = form.querySelector('button');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    button.disabled = true;
    table.hidden = true;
    tbody.replaceChildren();
    status.textContent = 'Loading…';
    try {
      const response = await fetch('/api/city-requests',{
        headers:{'x-admin-secret':key.value},cache:'no-store', credentials:'same-origin'
      });
      if (!response.ok) throw new Error(response.status === 401 ? 'Admin access was not accepted.' : 'Counts are unavailable. Try again shortly.');
      const result = await response.json();
      if (!Array.isArray(result.cities)) throw new Error('Counts are unavailable. Try again shortly.');
      for (const item of result.cities) {
        const row=tbody.insertRow();
        for (const value of [item.state,item.city,item.count]) row.insertCell().textContent = value;
      }
      table.hidden=!result.cities.length;
      status.textContent = result.cities.length ? 'Counts loaded.' : 'No city requests yet.';
    } catch (error) {
      status.textContent = error instanceof TypeError ? 'Couldn’t connect. Try again shortly.' : error.message;
    } finally {
      button.disabled = false;
      key.value = '';
    }
  });
})();