const Auth = {
  currentUser: null,
  // Why the auth modal opened: 'post-listing' | 'post-load' | null.
  // Set when a gated post attempt asks the user to sign in or sign up.
  authIntent: null,

  INTENT_NOTES: {
    'post-listing': 'Sign in or create an account to post your listing.',
    'post-load': 'Sign in or create an account to post a load.',
  },

  init() {
    const session = JSON.parse(localStorage.getItem('sourcn_session') || 'null');
    // Auth.ready settles once a saved sign-in has loaded (or failed), so a
    // link to a members-only screen can wait for it (app/nav.js).
    this.ready = session?.accessToken ? this.loadProfile() : Promise.resolve();
    this.bindEvents();
  },

  bindEvents() {
    document.getElementById('login-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.login();
    });

    document.getElementById('register-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.register();
    });

    // Show/hide password toggles (login + register).
    document.querySelectorAll('.password-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById(btn.dataset.target);
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.textContent = show ? 'Hide' : 'Show';
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      });
    });

    document.getElementById('btn-logout')?.addEventListener('click', () => {
      this.logout();
    });

    document.getElementById('btn-login')?.addEventListener('click', () => {
      this.openModal('login-modal');
    });

    document.getElementById('btn-register')?.addEventListener('click', () => {
      this.openModal('register-modal');
    });

    document.querySelectorAll('.auth-switch').forEach(el => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const target = e.target.dataset.target;
        this.closeAllModals();
        // Keep the posting intent across the login <-> sign-up switch.
        this.openModal(target, this.authIntent);
      });
    });

    document.querySelectorAll('[data-close-modal]').forEach(el => {
      el.addEventListener('click', () => this.closeAllModals());
    });
  },

  setButtonLoading(btn, loading) {
    if (!btn) return;
    if (loading) {
      btn.dataset.origText = btn.textContent;
      btn.disabled = true;
      btn.classList.add('btn-loading');
      const textSpan = document.createElement('span');
      textSpan.className = 'btn-text';
      textSpan.textContent = btn.dataset.origText || 'Loading...';
      btn.textContent = '';
      btn.appendChild(textSpan);
    } else {
      btn.disabled = false;
      btn.classList.remove('btn-loading');
      btn.textContent = btn.dataset.origText || 'Submit';
    }
  },

  clearFieldError(input) {
    if (!input) return;
    input.classList.remove('input-error');
    const err = input.parentElement?.querySelector('.field-error');
    if (err) err.remove();
  },

  showFieldError(input, message) {
    if (!input) return;
    input.classList.add('input-error');
    let err = input.parentElement?.querySelector('.field-error');
    if (!err) {
      err = document.createElement('p');
      err.className = 'field-error visible';
      err.setAttribute('role', 'alert');
      input.parentElement?.appendChild(err);
    }
    err.textContent = message;
  },

  validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  },

  validatePhone(phone) {
    return /^\+?[\d\s().-]{7,20}$/.test((phone || '').trim());
  },

  // Passwords need at least 6 characters and one capital letter.
  validatePassword(password) {
    return typeof password === 'string' && password.length >= 6 && /[A-Z]/.test(password);
  },

  openModal(id, intent = null) {
    this.authIntent = intent || null;
    this.updateAuthNotes();
    document.getElementById(id)?.classList.add('open');
    document.body.style.overflow = 'hidden';
    if (typeof Nav !== 'undefined') Nav.overlayOpened('auth');
  },

  // The visitor closed the sign-in box (X or backdrop): Back closes it too.
  dismissModals() {
    if (typeof Nav === 'undefined') { this.closeAllModals(); return; }
    Nav.dismiss('auth', () => this.closeAllModals());
  },

  updateAuthNotes() {
    const note = this.INTENT_NOTES[this.authIntent] || '';
    ['login-intent-note', 'register-intent-note'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = note;
      el.hidden = !note;
    });
    // The driver's class question belongs to the load board sign-up flow.
    const classRow = document.getElementById('register-driver-class-row');
    const classSelect = document.getElementById('register-vehicle-class');
    const showClass = this.authIntent === 'post-load';
    if (classRow) classRow.hidden = !showClass;
    if (classSelect) {
      if (showClass) classSelect.setAttribute('required', '');
      else classSelect.removeAttribute('required');
    }
  },

  closeAllModals() {
    document.querySelectorAll('.auth-modal').forEach(m => m.classList.remove('open'));
    document.body.style.overflow = '';
    // A dismissed modal cancels the gated posting attempt.
    this.authIntent = null;
  },

  isLoggedIn() {
    return !!this.currentUser;
  },

  // The signed-in session's access token ('' when signed out). The
  // contract, driver-verification, and load-status calls in app.js send it.
  getToken() {
    try {
      const session = JSON.parse(localStorage.getItem('sourcn_session') || 'null');
      return (session && session.accessToken) || '';
    } catch (_) {
      return '';
    }
  },

  async login() {
    const emailInput = document.getElementById('login-email');
    const passwordInput = document.getElementById('login-password');
    const email = emailInput?.value;
    const password = passwordInput?.value;
    const btn = document.querySelector('#login-form button[type="submit"]');

    this.clearFieldError(emailInput);
    this.clearFieldError(passwordInput);

    if (!email || !password) {
      if (!email) this.showFieldError(emailInput, 'Email is required');
      if (!password) this.showFieldError(passwordInput, 'Password is required');
      return;
    }

    if (!this.validateEmail(email)) {
      this.showFieldError(emailInput, 'Enter a valid email address');
      return;
    }

    this.setButtonLoading(btn, true);
    try {
      const data = await Utils.api('POST', '/auth/login', { email, password });
      localStorage.setItem('sourcn_session', JSON.stringify(data.session));
      this.currentUser = data.user;
      this.updateUI();
      this.closeAllModals();
      Utils.showToast('Welcome back!', 'success');
      this.onAuthSuccess();
      this.routeAfterAuth();
    } catch (err) {
      this.showFieldError(emailInput, err.message);
    } finally {
      this.setButtonLoading(btn, false);
    }
  },

  async register() {
    const firstInput = document.getElementById('register-first');
    const lastInput = document.getElementById('register-last');
    const businessInput = document.getElementById('register-business');
    const phoneInput = document.getElementById('register-phone');
    const emailInput = document.getElementById('register-email');
    const passwordInput = document.getElementById('register-password');
    const cityInput = document.getElementById('register-city');
    const classInput = document.getElementById('register-vehicle-class');
    const usernameInput = document.getElementById('register-username');
    const displayAsInput = document.getElementById('register-display-as');

    const username = usernameInput?.value.trim() || '';
    const displayAs = displayAsInput?.value || '';
    const firstName = firstInput?.value.trim();
    const lastName = lastInput?.value.trim();
    const businessName = businessInput?.value.trim();
    const phone = phoneInput?.value.trim();
    const email = emailInput?.value;
    const password = passwordInput?.value;
    const city = cityInput?.value || CONFIG.DEFAULT_CITY;
    const needsClass = this.authIntent === 'post-load';
    const vehicleClass = needsClass ? classInput?.value : '';
    const btn = document.querySelector('#register-form button[type="submit"]');

    [firstInput, lastInput, businessInput, usernameInput, displayAsInput, phoneInput, emailInput, passwordInput, classInput]
      .forEach(input => this.clearFieldError(input));

    let valid = true;
    // At least one identifier: full name, business name, or username.
    // Email (required below) is the contact method; phone is optional.
    const hasFullName = !!(firstName && lastName);
    if ((firstName || lastName) && !hasFullName && !businessName && !username) {
      this.showFieldError(firstName ? lastInput : firstInput, 'Add your first and last name, or use a business name or username');
      valid = false;
    } else if (!hasFullName && !businessName && !username) {
      this.showFieldError(usernameInput, 'Add your full name, a business name, or a username (at least one is required)');
      valid = false;
    }
    if (username && !/^[A-Za-z0-9][A-Za-z0-9_.-]{2,23}$/.test(username)) {
      this.showFieldError(usernameInput, 'Usernames are 3-24 letters, numbers, dots, dashes or underscores');
      valid = false;
    }
    const shownBy = { name: hasFullName, business: !!businessName, username: !!username };
    if (displayAs && !shownBy[displayAs]) {
      this.showFieldError(displayAsInput, 'Fill in that field first, or pick another option');
      valid = false;
    }
    if (phone && !this.validatePhone(phone)) {
      this.showFieldError(phoneInput, 'Enter a valid phone number'); valid = false;
    }
    if (!email) {
      this.showFieldError(emailInput, 'Email is required'); valid = false;
    } else if (!this.validateEmail(email)) {
      this.showFieldError(emailInput, 'Enter a valid email address'); valid = false;
    }
    if (!password) {
      this.showFieldError(passwordInput, 'Password is required'); valid = false;
    } else if (!this.validatePassword(password)) {
      this.showFieldError(passwordInput, 'Password must be at least 6 characters and include one capital letter (A-Z)');
      valid = false;
    }
    if (needsClass && !vehicleClass) {
      this.showFieldError(classInput, 'Select your driver\u2019s class');
      valid = false;
    }
    if (!valid) return;

    this.setButtonLoading(btn, true);
    try {
      await Utils.api('POST', '/auth/register', {
        firstName,
        lastName,
        businessName,
        ...(username ? { username } : {}),
        ...(displayAs ? { displayAs } : {}),
        phone,
        email,
        password,
        city,
        ...(vehicleClass ? { vehicleClass } : {}),
      });
      Utils.showToast('Account created!', 'success');
      const intent = this.authIntent;
      this.closeAllModals();
      // Sign the new account straight in and land on the profile dashboard.
      try {
        const data = await Utils.api('POST', '/auth/login', { email, password });
        localStorage.setItem('sourcn_session', JSON.stringify(data.session));
        this.currentUser = data.user;
        this.updateUI();
        Utils.showToast('Welcome to SOVR1N!', 'success');
        this.onAuthSuccess();
        if (!App.pendingCityForRouting && typeof Marketplace !== 'undefined' && Marketplace.openProfile) {
          Marketplace.openProfile();
        }
      } catch (_) {
        this.openModal('login-modal', intent);
        const loginEmail = document.getElementById('login-email');
        if (loginEmail) loginEmail.value = email;
      }
    } catch (err) {
      const message = err.message || '';
      let field = emailInput;
      if (/password/i.test(message)) field = passwordInput;
      else if (/username/i.test(message)) field = usernameInput;
      else if (/offensive/i.test(message)) field = username ? usernameInput : businessInput;
      else if (/name/i.test(message)) field = usernameInput;
      this.showFieldError(field, message);
    } finally {
      this.setButtonLoading(btn, false);
    }
  },

  // After sign-in, land on the profile dashboard where the
  // user can manage posts. The city -> role gateway flow takes precedence.
  routeAfterAuth() {
    if (App.pendingCityForRouting) return;
    if (typeof Marketplace !== 'undefined' && Marketplace.openProfile) {
      Marketplace.openProfile();
    }
  },

  async logout() {
    const btn = document.getElementById('btn-logout');
    this.setButtonLoading(btn, true);
    try {
      await Utils.api('POST', '/auth/logout');
    } catch (_) {}
    localStorage.removeItem('sourcn_session');
    this.currentUser = null;
    this.updateUI();
    Utils.showToast('Signed out', 'info');
    if (btn) this.setButtonLoading(btn, false);
    this.onLogout();
  },

  async loadProfile() {
    try {
      const data = await Utils.api('GET', '/auth/profile');
      this.currentUser = data;
      this.updateUI();
    } catch (_) {
      localStorage.removeItem('sourcn_session');
    }
  },

  updateUI() {
    const authBtns = document.getElementById('auth-buttons');
    const userMenu = document.getElementById('user-menu');
    const userName = document.getElementById('user-name');

    if (this.currentUser) {
      if (authBtns) authBtns.style.display = 'none';
      if (userMenu) userMenu.style.display = 'flex';
      if (userName) userName.textContent = this.currentUser.fullName || this.currentUser.email;
    } else {
      if (authBtns) authBtns.style.display = 'flex';
      if (userMenu) userMenu.style.display = 'none';
    }
  },

  // Overridable hooks (no-ops by default). app/home.js attaches real
  // behavior for the city -> auth gateway -> role routing flow.
  onAuthSuccess() {},
  onLogout() {},
};

window.Auth = Auth;
