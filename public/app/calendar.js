// ============================================================
// app/calendar.js — the Community Calendar (Dec 18).
//
// Members post upcoming events ("I'll be at the farmers market
// Saturday 8 to noon") and everyone sees what's coming up in their
// city. Only the member who posted an event can take it down.
// Built with DOM methods and textContent, so nothing a member types is
// ever read as HTML.
// ============================================================
const Calendar = {
  events: [],

  // Called by App.loadModuleData('calendar').
  async load() {
    const list = document.getElementById('calendar-list');
    const status = document.getElementById('calendar-status');
    if (!list || !status) return;
    this.syncForm();
    list.replaceChildren();
    status.textContent = 'Loading events…';
    try {
      const data = await Utils.api('GET', '/events?city=' + encodeURIComponent(App.currentCity || 'Bakersfield'));
      this.events = data.events || [];
      this.render(list, this.events);
      status.textContent = this.events.length ? '' : 'No upcoming events yet. Be the first to post one.';
    } catch (error) {
      status.textContent = error.message || 'Could not load the calendar.';
    }
  },

  // Groups events under a heading for each day, soonest first.
  render(list, events, { onRemove } = {}) {
    list.replaceChildren();
    let day = '';
    for (const event of events) {
      const label = this.dayLabel(event.starts_at);
      if (label !== day) {
        day = label;
        const heading = document.createElement('li');
        heading.className = 'calendar-day';
        heading.textContent = label;
        list.append(heading);
      }
      list.append(this.row(event, onRemove));
    }
  },

  row(event, onRemove) {
    const mine = Auth.currentUser?.id && event.user_id === Auth.currentUser.id;
    const row = document.createElement('li');
    row.className = 'calendar-event';
    const when = document.createElement('p');
    when.className = 'calendar-when';
    when.textContent = this.timeRange(event.starts_at, event.ends_at);
    const title = document.createElement('strong');
    title.textContent = event.title;
    row.append(when, title);
    const where = [event.place, event.zip ? 'ZIP ' + event.zip : null].filter(Boolean).join(' · ');
    if (where) {
      const place = document.createElement('p');
      place.className = 'calendar-where';
      place.textContent = where;
      row.append(place);
    }
    if (event.description) {
      const description = document.createElement('p');
      description.textContent = event.description;
      row.append(description);
    }
    if (/^https?:\/\//i.test(event.link || '')) {
      const link = document.createElement('a');
      link.href = event.link;
      link.target = '_blank';
      link.rel = 'noopener noreferrer nofollow ugc';
      link.textContent = 'More info';
      row.append(link);
    }
    if (event.poster && event.user_id && !onRemove) {
      const who = document.createElement('div');
      who.innerHTML = People.linkHtml(event.poster, event.user_id);
      row.append(who);
    }
    if (mine) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn-secondary btn-sm';
      remove.textContent = 'Remove event';
      remove.addEventListener('click', () => this.remove(event, onRemove));
      row.append(remove);
    }
    return row;
  },

  dayLabel(value) {
    const date = new Date(value);
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const same = (a, b) => a.toDateString() === b.toDateString();
    if (same(date, today)) return 'Today';
    if (same(date, tomorrow)) return 'Tomorrow';
    return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  },

  timeRange(start, end) {
    const time = value => new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    if (!end) return time(start);
    const sameDay = new Date(start).toDateString() === new Date(end).toDateString();
    const endText = sameDay ? time(end) : this.dayLabel(end) + ', ' + time(end);
    return time(start) + ' to ' + endText;
  },

  // The form is for members; visitors see a sign-in button instead.
  syncForm() {
    const signedIn = Auth.isLoggedIn();
    const form = document.getElementById('calendar-form');
    const signIn = document.getElementById('calendar-signin');
    if (signIn) signIn.hidden = signedIn;
    if (form && !signedIn) form.closest('details')?.removeAttribute('open');
    const toggle = document.getElementById('calendar-add');
    if (toggle) toggle.hidden = !signedIn;
  },

  openForm() {
    if (!Auth.isLoggedIn()) { Auth.openModal('login-modal'); return; }
    const details = document.getElementById('calendar-add');
    if (!details) return;
    details.hidden = false;
    details.open = true;
    details.querySelector('input[name="title"]')?.focus();
  },

  // Joins a date and a time typed in the visitor's own time zone.
  localTime(date, time) {
    if (!date || !time) return null;
    const value = new Date(date + 'T' + time);
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  },

  async submit(form) {
    const status = document.getElementById('calendar-form-status');
    const f = form.elements;
    const startsAt = this.localTime(f.date.value, f.start.value);
    if (!startsAt) { status.textContent = 'Choose a date and a start time.'; return; }
    let endsAt = null;
    if (f.end.value) {
      endsAt = this.localTime(f.date.value, f.end.value);
      // An end time earlier than the start means it runs past midnight.
      if (endsAt && endsAt <= startsAt) endsAt = new Date(new Date(endsAt).getTime() + 24 * 60 * 60 * 1000).toISOString();
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    status.textContent = 'Posting…';
    try {
      await Utils.api('POST', '/events', {
        title: f.title.value,
        startsAt,
        endsAt,
        place: f.place.value,
        zip: f.zip.value,
        description: f.description.value,
        link: f.link.value,
        city: App.currentCity || 'Bakersfield',
      });
      form.reset();
      status.textContent = '';
      document.getElementById('calendar-add')?.removeAttribute('open');
      Utils.showToast('Your event is on the calendar', 'success');
      this.load();
    } catch (error) {
      status.textContent = error.message || 'Could not post the event.';
    } finally {
      button.disabled = false;
    }
  },

  async remove(event, after) {
    if (!confirm('Take "' + event.title + '" off the calendar?')) return;
    try {
      await Utils.api('DELETE', '/events?id=' + encodeURIComponent(event.id));
      Utils.showToast('Event removed', 'success');
      if (typeof after === 'function') after(); else this.load();
    } catch (error) {
      Utils.showToast(error.message, 'error');
    }
  },

  init() {
    const form = document.getElementById('calendar-form');
    if (form) form.addEventListener('submit', e => { e.preventDefault(); this.submit(form); });
    const date = form?.elements.date;
    if (date) {
      const today = new Date();
      const pad = n => String(n).padStart(2, '0');
      date.min = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
    }
  },
};

if (typeof window !== 'undefined') {
  window.Calendar = Calendar;
  // Show or hide the form when the member signs in or out.
  if (typeof Auth !== 'undefined' && Auth.updateUI) {
    const updateCalendarAuthUI = Auth.updateUI.bind(Auth);
    Auth.updateUI = function () {
      updateCalendarAuthUI();
      Calendar.syncForm();
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => Calendar.init());
  else Calendar.init();
}
