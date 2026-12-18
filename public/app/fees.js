/*
 * SOVR1N fee math — one place for the platform fee and card processing rates.
 *
 * Rates come from the owner's Dec 14 2026 decision: SOVR1N takes 2.6% of a
 * completed transaction, and Stripe's standard card processing is 2.9% plus
 * 30 cents per charge. Sellers see both before they post so they can price to
 * cover them. Change a rate here and every calculator and contract follows.
 *
 * Loaded in the browser as window.Fees; required by Node (tests, API) through
 * module.exports.
 */
(function (root, factory) {
  const Fees = factory();
  if (typeof module === 'object' && module.exports) module.exports = Fees;
  if (root) root.Fees = Fees;
})(typeof window !== 'undefined' ? window : null, function () {
  const RATES = Object.freeze({
    platformPercent: 2.6,   // SOVR1N fee, % of the price
    cardPercent: 2.9,       // Stripe standard card rate
    cardFixedCents: 30,     // Stripe per-charge fee, in cents
  });

  const toCents = (dollars) => Math.round(Number(dollars) * 100);
  const fromCents = (cents) => cents / 100;

  // Fee breakdown for one card payment of `price` dollars, all rounded to the
  // cent. Each fee is rounded on its own and the seller gets the remainder, so
  // the three parts always add back up to the price exactly.
  function breakdown(price) {
    const priceCents = toCents(price);
    if (!Number.isFinite(priceCents) || priceCents <= 0) return null;
    const platformCents = Math.round(priceCents * RATES.platformPercent / 100);
    const cardCents = Math.round(priceCents * RATES.cardPercent / 100) + RATES.cardFixedCents;
    const sellerCents = priceCents - platformCents - cardCents;
    return {
      price: fromCents(priceCents),
      platformFee: fromCents(platformCents),
      cardFee: fromCents(cardCents),
      sellerReceives: fromCents(sellerCents),
      feesExceedPrice: sellerCents <= 0,
    };
  }

  // Reverse mode (Dec 17 call): the lowest list price whose take-home,
  // worked out by breakdown() with the same rounding, is at least `net`.
  // Returns that price's breakdown, or null for an empty or junk amount.
  function priceForNet(net) {
    const netCents = toCents(net);
    if (!Number.isFinite(netCents) || netCents <= 0) return null;
    if (netCents > 100000000) return null; // over $1,000,000: not a listing
    const keep = 1 - (RATES.platformPercent + RATES.cardPercent) / 100;
    // Start just under the exact answer and step up a cent at a time; the
    // rounding means at most a few steps.
    let priceCents = Math.max(1, Math.floor((netCents + RATES.cardFixedCents) / keep) - 3);
    let b = breakdown(fromCents(priceCents));
    while (!b || Math.round(b.sellerReceives * 100) < netCents) {
      priceCents += 1;
      b = breakdown(fromCents(priceCents));
    }
    // Step back down while a lower price still pays the target.
    for (;;) {
      const lower = breakdown(fromCents(priceCents - 1));
      if (!lower || Math.round(lower.sellerReceives * 100) < netCents) break;
      priceCents -= 1;
      b = lower;
    }
    return b;
  }

  // Platform fee only (no card processing), for deals that are not paid by
  // card through SOVR1N, such as the load-board delivery contract.
  function platformSplit(amount) {
    const cents = toCents(amount);
    if (!Number.isFinite(cents) || cents < 0) return null;
    const platformCents = Math.round(cents * RATES.platformPercent / 100);
    return { platformFee: fromCents(platformCents), payee: fromCents(cents - platformCents) };
  }

  const money = (n) => '$' + n.toFixed(2);

  const percentLabel = (p) => String(p) + '%';

  // Render the calculator into every [data-fee-calc] box and keep it in step
  // with the price field named in data-price-input. Safe to call more than once.
  function attachAll(doc) {
    if (!doc) return;
    doc.querySelectorAll('[data-fee-calc]').forEach((box) => {
      if (box.dataset.feeCalcReady) return;
      const input = doc.getElementById(box.dataset.priceInput);
      if (!input) return;
      box.dataset.feeCalcReady = '1';
      const unitSelect = box.dataset.unitInput ? doc.getElementById(box.dataset.unitInput) : null;
      const unit = () => (unitSelect ? unitSelect.value : '');

      // Two modes: start from a price (what you receive), or start from what
      // you want to take home (the price to list). The controls are built
      // once; only the results area is redrawn, so typing keeps focus.
      const uid = box.dataset.priceInput;
      box.innerHTML =
        '<div class="fee-calc-modes" role="group" aria-label="Fee calculator mode">' +
          '<button type="button" class="fee-calc-mode" data-mode="price" aria-pressed="true">I know my price</button>' +
          '<button type="button" class="fee-calc-mode" data-mode="net" aria-pressed="false">I know what I want to take home</button>' +
        '</div>' +
        '<div class="fee-calc-net" hidden>' +
          '<label class="field-label" for="' + uid + '-net">I WANT TO TAKE HOME</label>' +
          '<input id="' + uid + '-net" class="input-base" type="number" min="0" step="0.01" inputmode="decimal" placeholder="$0.00">' +
        '</div>' +
        '<div class="fee-calc-out"></div>';
      const out = box.querySelector('.fee-calc-out');
      const netWrap = box.querySelector('.fee-calc-net');
      const netInput = netWrap.querySelector('input');
      let mode = 'price';

      const update = () => {
        if (mode === 'net') {
          renderNet(out, netInput.value, unit(), (price) => {
            input.value = price.toFixed(2);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            setMode('price');
            input.focus();
          });
        } else {
          render(out, input.value, unit());
        }
      };
      const setMode = (next) => {
        mode = next;
        box.querySelectorAll('.fee-calc-mode').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
        netWrap.hidden = mode !== 'net';
        update();
      };
      box.querySelectorAll('.fee-calc-mode').forEach((b) => b.addEventListener('click', () => {
        setMode(b.dataset.mode);
        if (mode === 'net') netInput.focus();
      }));
      netInput.addEventListener('input', update);
      input.addEventListener('input', () => { if (mode === 'price') update(); });
      if (unitSelect) unitSelect.addEventListener('change', update);
      const form = input.form;
      if (form) form.addEventListener('reset', () => setTimeout(() => { netInput.value = ''; setMode('price'); }, 0));
      update();
    });
  }

  function renderNet(box, rawNet, unit, usePrice) {
    const b = priceForNet(rawNet);
    const suffix = unit ? ' ' + unit : '';
    if (!b) {
      box.innerHTML =
        '<p class="fee-calc-title">Price to list</p>' +
        '<p class="fee-calc-empty">Enter what you want to take home and we\'ll show the lowest price to list, ' +
        'with the SOVR1N fee (' + percentLabel(RATES.platformPercent) + ') and card processing (' +
        percentLabel(RATES.cardPercent) + ' plus ' + RATES.cardFixedCents + '&cent;) added on.</p>';
      return;
    }
    box.innerHTML =
      '<p class="fee-calc-title">Price to list' + (suffix ? ' <span class="fee-calc-unit">' + escapeHtml(suffix.trim()) + '</span>' : '') + '</p>' +
      '<dl class="fee-calc-rows">' +
        row('List it at', money(b.price), 'fee-calc-price') +
        row('SOVR1N fee (' + percentLabel(RATES.platformPercent) + ')', '&minus;' + money(b.platformFee)) +
        row('Card processing (Stripe, ' + percentLabel(RATES.cardPercent) + ' + ' + RATES.cardFixedCents + '&cent;)', '&minus;' + money(b.cardFee)) +
        row('You receive', money(b.sellerReceives), 'fee-calc-total') +
      '</dl>' +
      '<button type="button" class="btn-secondary btn-sm fee-calc-use">Use ' + money(b.price) + ' as my price</button>' +
      '<p class="fee-calc-note">Rounded to the cent, so you may receive a cent more than you asked for.</p>';
    box.querySelector('.fee-calc-use').addEventListener('click', () => usePrice(b.price));
  }

  function render(box, rawPrice, unit) {
    const b = breakdown(rawPrice);
    const suffix = unit ? ' ' + unit : '';
    if (!b) {
      box.innerHTML =
        '<p class="fee-calc-title">What you receive</p>' +
        '<p class="fee-calc-empty">Enter a price to see the fees and what you take home. ' +
        'SOVR1N charges ' + percentLabel(RATES.platformPercent) + ' on completed sales, and card processing (Stripe) is ' +
        percentLabel(RATES.cardPercent) + ' plus ' + RATES.cardFixedCents + '&cent;.</p>';
      return;
    }
    box.innerHTML =
      '<p class="fee-calc-title">What you receive' + (suffix ? ' <span class="fee-calc-unit">' + escapeHtml(suffix.trim()) + '</span>' : '') + '</p>' +
      '<dl class="fee-calc-rows">' +
        row('Your price', money(b.price)) +
        row('SOVR1N fee (' + percentLabel(RATES.platformPercent) + ')', '&minus;' + money(b.platformFee)) +
        row('Card processing (Stripe, ' + percentLabel(RATES.cardPercent) + ' + ' + RATES.cardFixedCents + '&cent;)', '&minus;' + money(b.cardFee)) +
        row('You receive', b.feesExceedPrice ? money(0) : money(b.sellerReceives), 'fee-calc-total') +
      '</dl>' +
      (b.feesExceedPrice
        ? '<p class="fee-calc-warn">At this price the fees are more than the sale. Raise the price to cover them.</p>'
        : '<p class="fee-calc-note">Fees apply to card payments. Set your price to cover them.</p>');
  }

  function row(label, value, cls) {
    return '<div class="fee-calc-row' + (cls ? ' ' + cls : '') + '"><dt>' + label + '</dt><dd>' + value + '</dd></div>';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Wire up the calculators on page load. The forms are in the page from the
  // start (module views are shown and hidden, not built later).
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => attachAll(document));
    } else {
      attachAll(document);
    }
  }

  return { RATES, breakdown, priceForNet, platformSplit, attachAll, render, renderNet };
});
