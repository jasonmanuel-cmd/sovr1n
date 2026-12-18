// Keep classes and equipmentTypes in step with lib/transport.js.
// PLACEHOLDER lists until Frank sends the final equipment classes.
const Marketplace = {
  classes: {
    small: { name: 'Class A Economy', typical: 'Under 20 lbs, food and courier jobs', open: true },
    medium: { name: 'Class B Pickup', typical: 'One- or two-person lift', open: true },
    large: { name: 'Class C Hotshot', typical: 'Professional transport, cargo insurance, mobile equipment or mechanical lift', open: false },
    heavy: { name: 'Class D Commercial', typical: 'Professional transport with cargo insurance', open: false },
  },
  equipmentTypes: {
    'car-suv': 'Car / SUV',
    'pickup-bed': 'Pickup bed',
    'utility-trailer': 'Utility trailer',
    'enclosed-trailer': 'Enclosed trailer',
    'flatbed': 'Flatbed',
    'car-hauler': 'Car hauler',
    'box-truck': 'Box truck',
    'reefer': 'Reefer (refrigerated)',
    'dry-van': 'Dry van',
    'other': 'Other',
  },
  equipmentFilter: '',
  tier: null,
  page: 1,
  boardRequest: 0,
  profileRequest: 0,

  // Load descriptions persist scheduling/notes details as labelled lines
  // (see api/loads/index.js). Parse them back for the board table.
  parseLoadDescription(description) {
    const text = description || '';
    const grab = label => (text.match(new RegExp('^' + label + ':\\s*(.+)$', 'mi')) || [])[1] || '';
    const summary = text
      .split('\n')
      .filter(line => line.trim() !== '—' && !/^(Delivery timeframe|Prior damage|Vehicle needed):/i.test(line))
      .join('\n')
      .trim();
    return {
      summary,
      timeframe: grab('Delivery timeframe'),
      priorDamage: grab('Prior damage'),
      vehicle: grab('Vehicle needed'),
    };
  },

  openTransportation() {
    document.querySelectorAll('[data-transport-city]').forEach(el => { el.textContent = App.currentCity; });
    const cards = document.getElementById('transport-classes');
    cards.replaceChildren(...Object.entries(this.classes).map(([tier, category]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'transport-class';
      button.innerHTML = '<strong></strong><span></span>';
      button.firstElementChild.textContent = category.name;
      button.lastElementChild.textContent = category.open ? category.typical : 'Coming later';
      if (category.open) {
        button.addEventListener('click', () => this.openClass(tier));
      } else {
        button.disabled = true;
        button.classList.add('is-disabled');
      }
      return button;
    }));
    App.openModule('transportation');
    cards.firstElementChild.focus();
    this.loadEquipment();
  },

  fillEquipmentOptions(select, firstLabel) {
    if (!select || select.options.length > 1) return;
    if (firstLabel) select.options[0].textContent = firstLabel;
    Object.entries(this.equipmentTypes).forEach(([value, label]) => select.add(new Option(label, value)));
  },

  setEquipmentFilter(value) {
    this.equipmentFilter = value;
    this.page = 1;
    this.loadBoard();
  },

  equipmentRow(item, onRemove) {
    const row = document.createElement('li');
    row.className = 'fleet-item';
    const title = document.createElement('strong');
    title.textContent = [this.equipmentTypes[item.equipment_type] || item.equipment_type, this.classes[item.vehicle_class]?.name].filter(Boolean).join(' · ');
    const detail = document.createElement('p');
    detail.textContent = [item.capacity, item.description].filter(Boolean).join(' — ');
    row.append(title, detail);
    if (item.poster && item.owner_id) {
      const who = document.createElement('div');
      who.innerHTML = People.linkHtml(item.poster, item.owner_id);
      row.append(who);
    }
    if (onRemove) row.append(this.action('Remove', onRemove));
    return row;
  },

  async loadEquipment() {
    const list = document.getElementById('transport-equipment');
    const status = document.getElementById('transport-equipment-status');
    if (!list) return;
    list.replaceChildren();
    status.textContent = 'Loading trucks and trailers…';
    try {
      const data = await Utils.api('GET', '/equipment?city=' + encodeURIComponent(App.currentCity));
      list.replaceChildren(...data.equipment.map(item => this.equipmentRow(item)));
      status.textContent = data.equipment.length ? '' : 'No trucks or trailers listed here yet.';
    } catch (error) {
      status.textContent = error.message;
    }
  },

  addEquipment() {
    if (!Auth.isLoggedIn()) {
      Auth.openModal('login-modal', 'post-load');
      return;
    }
    const form = document.getElementById('add-equipment-form');
    const classSelect = form.elements.vehicleClass;
    if (!classSelect.options.length) {
      Object.entries(this.classes).forEach(([value, info]) => {
        const option = new Option(info.open ? info.name : info.name + ' (coming later)', value);
        option.disabled = !info.open;
        classSelect.add(option);
      });
      form.elements.equipmentType.add(new Option('Select...', ''));
      this.fillEquipmentOptions(form.elements.equipmentType);
      form.addEventListener('submit', event => this.submitEquipment(event));
    }
    form.reset();
    App.openModule('add-equipment');
  },

  async submitEquipment(event) {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    data.city = App.currentCity;
    try {
      await Utils.api('POST', '/equipment', data);
      Utils.showToast('Added to your fleet', 'success');
      Nav.replaceNext = true; // Back skips the finished form
      this.openTransportation();
    } catch (error) {
      Utils.showToast(error.message, 'error');
    } finally {
      button.disabled = false;
    }
  },

  openClass(tier) {
    this.tier = tier;
    this.page = 1;
    document.getElementById('transport-class-title').textContent = this.classes[tier].name;
    const filter = document.getElementById('transport-equipment-filter');
    this.fillEquipmentOptions(filter);
    filter.value = this.equipmentFilter;
    App.openModule('transportation-class', { id: tier });
    document.getElementById('transport-board-rows').closest('div').focus();
    this.loadBoard();
  },

  changePage(delta) {
    this.page += delta;
    this.loadBoard();
  },

  async loadBoard() {
    const request = ++this.boardRequest;
    const status = document.getElementById('transport-board-status');
    const rows = document.getElementById('transport-board-rows');
    const pagination = document.getElementById('transport-pagination');
    rows.replaceChildren();
    pagination.hidden = true;
    status.textContent = 'Loading listings…';
    const params = new URLSearchParams({
      city: App.currentCity, status: 'open', cargoTier: this.tier, page: this.page,
    });
    if (this.equipmentFilter) params.set('equipmentType', this.equipmentFilter);

    try {
      const data = await Utils.api('GET', '/loads?' + params);
      if (request !== this.boardRequest) return;
      status.textContent = data.loads.length ? '' : 'No open listings in this class.';
      rows.replaceChildren(...data.loads.map(load => this.loadRow(load)));
      document.getElementById('transport-prev').disabled = data.page <= 1;
      document.getElementById('transport-next').disabled = data.page * data.limit >= data.total;
      pagination.hidden = data.page <= 1 && data.limit >= data.total;
    } catch (error) {
      if (request === this.boardRequest) status.textContent = error.message;
    }
  },

  loadRow(load) {
    const row = document.createElement('tr');
    const zip = address => address?.match(/\b\d{5}(?:-\d{4})?\s*$/)?.[0].trim();
    const details = this.parseLoadDescription(load.description);
    const cells = [
      [load.title, details.summary].filter(Boolean).join(' · '),
      zip(load.pickup_address), zip(load.dropoff_address),
      load.timeframe || details.timeframe,
      Utils.formatPrice(load.offered_price),
      this.equipmentTypes[load.equipment_type] || 'Any',
      load.notes || details.priorDamage,
    ];
    cells.forEach(value => { row.insertCell().textContent = value || '—'; });
    row.insertCell().innerHTML = People.linkHtml(load.poster, load.poster_id) || '—';
    row.insertCell().append(this.action('View details', () => App.openLoadDetail(load.id)));
    return row;
  },

  addLoad() {
    if (!Auth.isLoggedIn()) {
      Auth.openModal('login-modal', 'post-load');
      return;
    }
    App.openModule('post-load');
    const form = document.getElementById('post-load-form');
    this.fillEquipmentOptions(form.elements.equipmentType);
    form.reset();
    delete form.dataset.loadId;
    document.getElementById('post-load-submit').textContent = 'Post load';
    if (this.tier && this.classes[this.tier]?.open) form.elements.cargoTier.value = this.tier;
    if (this.equipmentFilter) form.elements.equipmentType.value = this.equipmentFilter;
  },

  action(label, run) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-secondary btn-sm';
    button.textContent = label;
    button.addEventListener('click', run);
    return button;
  },

  async openProfile(options = {}) {
    const userId = Auth.currentUser?.id;
    if (!userId) {
      Auth.openModal('login-modal');
      return;
    }
    const request = ++this.profileRequest;
    App.openModule('my-profile');
    const dashboard = document.getElementById('profile-dashboard');
    const status = document.getElementById('profile-status');
    dashboard.replaceChildren();
    status.textContent = 'Loading your profile…';

    try {
      const profile = await Utils.api('GET', '/auth/profile?view=dashboard');
      if (request !== this.profileRequest || Auth.currentUser?.id !== userId) return;
      status.textContent = '';
      this.profile = profile;
      this.renderProfile(profile, dashboard);
      if (options.edit) this.openProfileEditor();
    } catch (error) {
      if (request === this.profileRequest) status.textContent = error.message;
    }
  },

  renderProfile(profile, dashboard) {
    const summary = document.createElement('div');
    summary.className = 'profile-summary';
    const avatar = People.avatar({ name: profile.displayName || profile.fullName, avatarUrl: profile.avatarUrl }, 72);
    const details = document.createElement('dl');
    const createdAt = new Date(profile.createdAt || '');
    const DRIVER_CLASS_LABELS = {
      'car-pickup': 'Class C — Car / pickup',
      'hotshot': 'Hotshot — Pickup + trailer',
      'class-b': 'Class B — CDL straight truck',
      'class-a': 'Class A — CDL semi',
    };
    const fields = {
      'Shown to members as': profile.displayName,
      'Business name': profile.business?.business_name || profile.businessName,
      Name: profile.fullName,
      Username: profile.username,
      Phone: profile.phone,
      Rating: profile.business?.rating_count ? Number(profile.business.rating_avg).toFixed(1) + ' / 5' : 'No ratings yet',
      'Profile age': Number.isNaN(createdAt.getTime()) ? '—' : 'Member since ' + createdAt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      'City / area': profile.city,
      'Contact links': !Object.keys(profile.contact || {}).some(k => ['website', 'social', 'email', 'phone'].includes(k))
        ? 'None added'
        : (profile.contact.public ? 'Shown on your public profile' : 'Hidden (only you can see them)'),
    };
    if (profile.vehicleClass) {
      fields["Driver's class"] = DRIVER_CLASS_LABELS[profile.vehicleClass] || profile.vehicleClass;
    }
    Object.entries(fields).forEach(([label, value]) => {
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = label;
      description.textContent = value || '—';
      details.append(term, description);
    });
    summary.append(avatar, details);
    if (profile.bio) {
      const bio = document.createElement('p');
      bio.className = 'public-profile-bio';
      bio.textContent = profile.bio;
      summary.append(bio);
    }
    const editor = document.createElement('div');
    editor.id = 'profile-editor';
    editor.hidden = true;
    dashboard.append(editor);
    const heading = document.createElement('h2');
    heading.textContent = 'My listings';
    dashboard.append(summary, heading);
    const listings = profile.listings || [];
    for (const [type, title] of [['market', 'Market'], ['service', 'Services']]) {
      const add = this.action(type === 'market' ? 'Sell an item' : 'Offer a service', () => App.openModule('create-' + type));
      dashboard.append(this.profileGroup(title, listings.filter(item => item.type === type), add, item => this.editListing(item)));
    }
    const addRental = this.action('View rentals', () => App.openModule('rentals'));
    dashboard.append(this.profileGroup('Rentals', [], addRental));
    const addLoad = this.action('Add load', () => { this.tier = null; this.addLoad(); });
    dashboard.append(this.profileGroup('Transportation', profile.loads || [], addLoad, item => this.action('View details', () => App.openLoadDetail(item.id))));
    dashboard.append(this.fleetGroup(profile.equipment || []));
    dashboard.append(this.calendarGroup(profile.events || []));
  },

  calendarGroup(events) {
    const add = this.action('Post an event', () => { App.openModule('calendar'); Calendar.openForm(); });
    const group = this.profileGroup('Community calendar', null, add);
    group.querySelector('p')?.remove();
    if (!events.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No upcoming events.';
      group.append(empty);
      return group;
    }
    const list = document.createElement('ul');
    list.className = 'calendar-list';
    Calendar.render(list, events, { onRemove: () => this.openProfile() });
    group.append(list);
    return group;
  },

  viewLiveProfile() {
    document.getElementById('profile-menu')?.removeAttribute('open');
    if (!Auth.currentUser?.id) { Auth.openModal('login-modal'); return; }
    People.openProfile(Auth.currentUser.id);
  },

  fleetGroup(equipment) {
    const group = this.profileGroup('My fleet', null, this.action('Add equipment', () => this.addEquipment()));
    group.querySelector('p')?.remove();
    const list = document.createElement('ul');
    equipment.filter(item => item.is_active !== false).forEach(item => {
      list.append(this.equipmentRow(item, async () => {
        try {
          await Utils.api('DELETE', '/equipment?id=' + encodeURIComponent(item.id));
          Utils.showToast('Removed from your fleet', 'success');
          this.openProfile();
        } catch (error) { Utils.showToast(error.message, 'error'); }
      }));
    });
    if (!list.children.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No trucks or trailers yet.';
      group.append(empty);
    } else {
      group.append(list);
    }
    return group;
  },

  openProfileEditor() {
    document.getElementById('profile-menu')?.removeAttribute('open');
    const editor = document.getElementById('profile-editor');
    const profile = this.profile;
    if (!editor || !profile) { this.openProfile({ edit: true }); return; }
    editor.hidden = false;
    editor.className = 'profile-group profile-editor';
    editor.innerHTML = `
      <h3>Edit profile</h3>
      <div class="profile-photo-row">
        <span id="profile-photo-preview"></span>
        <div>
          <label class="btn-secondary btn-sm profile-photo-pick">Upload photo or logo<input type="file" accept="image/png,image/jpeg,image/webp" id="profile-photo-input" hidden></label>
          <button type="button" class="btn-secondary btn-sm" id="profile-photo-remove">Remove picture</button>
          <p class="field-hint">A business logo or a clear photo of your face.</p>
        </div>
      </div>
      <form id="profile-edit-form">
        <label>Username<input class="input-base" name="username" maxlength="24" pattern="[A-Za-z0-9][A-Za-z0-9_.\\-]{2,23}"></label>
        <label>Business name<input class="input-base" name="businessName" maxlength="120"></label>
        <label>Show my posts as<select class="input-base" name="displayAs"><option value="name">My name</option><option value="business">My business name</option><option value="username">My username</option></select></label>
        <label>Phone (optional)<input class="input-base" name="phone" type="tel"></label>
        <label>About you<textarea class="input-base" name="bio" rows="4" maxlength="600" placeholder="What you sell, your hours, the areas you cover, and any events or news"></textarea></label>
        <fieldset class="profile-contact">
          <legend>Contact links <span class="field-hint">(optional)</span></legend>
          <label>Website<input class="input-base" name="website" inputmode="url" maxlength="200" placeholder="mysite.com"></label>
          <label>Social page<input class="input-base" name="social" inputmode="url" maxlength="200" placeholder="instagram.com/yourshop"></label>
          <label>Another social page<input class="input-base" name="social" inputmode="url" maxlength="200" placeholder="facebook.com/yourshop"></label>
          <label>Business email<input class="input-base" name="contactEmail" type="email" maxlength="120" placeholder="shop@email.com"></label>
          <label>Business phone<input class="input-base" name="contactPhone" type="tel" maxlength="40" placeholder="(661) 555-0123"></label>
          <label>Best way to reach me<select class="input-base" name="preferred">
            <option value="message">SOVR1N messages</option>
            <option value="email">Business email</option>
            <option value="phone">Business phone</option>
            <option value="website">My website</option>
            <option value="social">My social page</option>
          </select></label>
          <label class="profile-contact-public"><input type="checkbox" name="contactPublic"> Show these contact links on my public profile</label>
          <p class="field-hint">Off until you tick it. When it is on, anyone who opens your profile can see and use these links. Your sign-in email and the phone above are never shown.</p>
        </fieldset>
        <div style="display:flex;gap:8px;"><button class="btn-primary btn-sm" type="submit">Save profile</button><button class="btn-secondary btn-sm" type="button" id="profile-edit-cancel">Close</button></div>
      </form>`;
    const form = editor.querySelector('form');
    form.elements.username.value = profile.username || '';
    form.elements.businessName.value = profile.businessName || '';
    form.elements.displayAs.value = profile.displayAs || 'name';
    form.elements.phone.value = profile.phone || '';
    form.elements.bio.value = profile.bio || '';
    const contact = profile.contact || {};
    form.elements.website.value = contact.website || '';
    form.querySelectorAll('[name="social"]').forEach((input, i) => { input.value = (contact.social || [])[i] || ''; });
    form.elements.contactEmail.value = contact.email || '';
    form.elements.contactPhone.value = contact.phone || '';
    form.elements.preferred.value = contact.preferred || 'message';
    form.elements.contactPublic.checked = contact.public === true;
    const preview = editor.querySelector('#profile-photo-preview');
    preview.replaceWith(People.avatar({ name: profile.displayName, avatarUrl: profile.avatarUrl }, 72));
    editor.querySelector('#profile-edit-cancel').addEventListener('click', () => { editor.hidden = true; });
    editor.querySelector('#profile-photo-input').addEventListener('change', event => this.uploadAvatar(event.target.files[0]));
    editor.querySelector('#profile-photo-remove').addEventListener('click', () => this.uploadAvatar(null));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      const data = new FormData(form);
      const changes = {};
      ['username', 'businessName', 'displayAs', 'phone', 'bio'].forEach(key => { changes[key] = String(data.get(key) || '').trim(); });
      changes.contact = {
        website: String(data.get('website') || '').trim(),
        social: data.getAll('social').map(v => String(v).trim()).filter(Boolean),
        email: String(data.get('contactEmail') || '').trim(),
        phone: String(data.get('contactPhone') || '').trim(),
        preferred: data.get('preferred') || 'message',
        public: form.elements.contactPublic.checked,
      };
      try {
        await Utils.api('PUT', '/auth/profile', changes);
        Utils.showToast('Profile saved', 'success');
        this.openProfile();
      } catch (error) {
        Utils.showToast(error.message, 'error');
      } finally {
        button.disabled = false;
      }
    });
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },

  // Shrink to a 256px square JPEG in the browser so uploads stay small.
  resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image we can read.')); };
      img.src = url;
    });
  },

  async uploadAvatar(file) {
    try {
      if (file) {
        const image = await this.resizeImage(file);
        await Utils.api('PUT', '/users/avatar', { image });
        Utils.showToast('Profile picture updated', 'success');
      } else {
        await Utils.api('DELETE', '/users/avatar');
        Utils.showToast('Profile picture removed', 'success');
      }
      this.openProfile({ edit: true });
    } catch (error) {
      Utils.showToast(error.message, 'error');
    }
  },

  profileGroup(title, items, action, renderAction) {
    const group = document.createElement('section');
    group.className = 'profile-group';
    const header = document.createElement('div');
    header.className = 'marketplace-screen-header';
    const heading = document.createElement('h3');
    heading.textContent = title;
    header.append(heading);
    if (action) header.append(action);
    group.append(header);
    if (!items?.length) {
      const notice = document.createElement('p');
      notice.textContent = items ? 'No listings yet.' : 'Not available yet.';
      group.append(notice);
      return group;
    }

    const list = document.createElement('ul');
    for (const item of items) {
      const row = document.createElement('li');
      const titleLine = document.createElement('strong');
      const price = item.price ?? item.offered_price;
      titleLine.textContent = [item.title, price == null ? null : Utils.formatPrice(price), item.status, item.is_active === false ? 'Inactive' : null].filter(Boolean).join(' · ');
      const description = document.createElement('p');
      description.textContent = item.description || '';
      row.append(titleLine, description, renderAction(item));
      list.append(row);
    }
    group.append(list);
    return group;
  },

  editListing(item) {
    const disclosure = document.createElement('details');
    disclosure.className = 'profile-edit';
    disclosure.innerHTML = '<summary>Edit listing</summary><form><label>Title<input class="input-base" name="title" required></label><label>Description<textarea class="input-base" name="description"></textarea></label><label>Price<input class="input-base" name="price" type="number" min="0" step="0.01"></label><div class="form-row"><label>ZIP code<input class="input-base" name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" autocomplete="postal-code"></label><label>Within<select class="input-base" name="radiusMiles"><option value="20">20 miles</option><option value="30">30 miles</option></select></label></div><p class="field-hint">Buyers see your ZIP code and distance, never your street address.</p><button class="btn-primary btn-sm" type="submit">Save changes</button></form>';
    const form = disclosure.querySelector('form');
    form.elements.title.value = item.title;
    form.elements.description.value = item.description || '';
    form.elements.price.value = item.price ?? '';
    form.elements.zip.value = item.details?.zip || '';
    form.elements.radiusMiles.value = String(item.details?.radiusMiles || 20);
    // Packet item: sellers can mark a listing sold or take it down; it then
    // disappears from Market, Services, search and the listing link.
    const live = item.is_active !== false;
    const toggle = this.action(live ? 'Mark sold / take down' : 'Put back up', async () => {
      if (live && !window.confirm('Take this listing down? Buyers will no longer see it. You can put it back up later.')) return;
      toggle.disabled = true;
      try {
        await Listings.update(item.id, { is_active: !live });
        Utils.showToast(live ? 'Listing taken down' : 'Listing is back up', 'success');
        if (App.activeModule === 'my-profile') this.openProfile();
      } catch (error) {
        Utils.showToast(error.message, 'error');
        toggle.disabled = false;
      }
    });
    toggle.classList.add('listing-toggle');
    form.append(toggle);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      const changes = Object.fromEntries(new FormData(form));
      changes.title = changes.title.trim();
      changes.price = changes.price === '' ? null : Number(changes.price);
      // details is saved whole, so keep the listing's other details.
      changes.details = { ...(item.details || {}), zip: changes.zip.trim(), radiusMiles: changes.radiusMiles };
      if (!changes.details.zip) { delete changes.details.zip; delete changes.details.radiusMiles; }
      delete changes.zip;
      delete changes.radiusMiles;
      try {
        if (!changes.title) throw new Error('Enter a listing title.');
        await Listings.update(item.id, changes);
        Utils.showToast('Listing updated', 'success');
        if (App.activeModule === 'my-profile') this.openProfile();
      } catch (error) {
        Utils.showToast(error.message, 'error');
      } finally {
        button.disabled = false;
      }
    });
    return disclosure;
  },
};

App.openProfileOrLogin = () => Marketplace.openProfile();

const updateMarketplaceAuthUI = Auth.updateUI.bind(Auth);
Auth.updateUI = function () {
  updateMarketplaceAuthUI();
  const label = this.isLoggedIn() ? 'My profile' : 'Sign in';
  document.querySelectorAll('#header-auth-label, [data-account-action]').forEach(el => { el.textContent = label; });
  if (!this.isLoggedIn() && App.activeModule === 'my-profile') {
    Marketplace.profileRequest++;
    document.getElementById('profile-dashboard').replaceChildren();
    App.goHome({ replace: true });
  }
};
