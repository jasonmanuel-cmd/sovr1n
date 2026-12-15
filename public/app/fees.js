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
      const update = () => render(box, input.value, unitSelect ? unitSelect.value : '');
      input.addEventListener('input', update);
      if (unitSelect) unitSelect.addEventListener('change', update);
      const form = input.form;
      if (form) form.addEventListener('reset', () => setTimeout(update, 0));
      update();
    });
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

  return { RATES, breakdown, platformSplit, attachAll, render };
});
