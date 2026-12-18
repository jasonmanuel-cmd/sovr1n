'use strict';
// Fee math behind the posting-form calculator and the delivery contract.
const test = require('node:test');
const assert = require('node:assert/strict');
const Fees = require('../public/app/fees.js');

test('rates match the Dec 14 decision: SOVR1N 2.6%, Stripe 2.9% + 30 cents', () => {
  assert.equal(Fees.RATES.platformPercent, 2.6);
  assert.equal(Fees.RATES.cardPercent, 2.9);
  assert.equal(Fees.RATES.cardFixedCents, 30);
});

test('$20 sale matches the example sent to the owner', () => {
  const b = Fees.breakdown(20);
  assert.equal(b.platformFee, 0.52);
  assert.equal(b.cardFee, 0.88);
  assert.equal(b.sellerReceives, 18.6);
  assert.equal(b.feesExceedPrice, false);
});

test('the three parts always add back up to the price', () => {
  for (const price of [0.99, 1, 5.55, 12.34, 20, 99.99, 250, 1234.56, 10000]) {
    const b = Fees.breakdown(price);
    const sumCents = Math.round(b.platformFee * 100) + Math.round(b.cardFee * 100) + Math.round(b.sellerReceives * 100);
    assert.equal(sumCents, Math.round(price * 100), `price ${price}`);
  }
});

test('string input from a form field works', () => {
  assert.deepEqual(Fees.breakdown('20'), Fees.breakdown(20));
  assert.equal(Fees.breakdown('20.00').sellerReceives, 18.6);
});

test('empty, zero, negative or junk prices give no breakdown', () => {
  for (const v of ['', '0', 0, -5, 'abc', null, undefined]) {
    assert.equal(Fees.breakdown(v), null, String(v));
  }
});

test('tiny prices are flagged when fees eat the whole sale', () => {
  assert.equal(Fees.breakdown(0.25).feesExceedPrice, true);
  assert.equal(Fees.breakdown(1).feesExceedPrice, false);
  assert.equal(Fees.breakdown(1).sellerReceives, 0.64);
});

test('delivery contract split: 2.6% platform fee, driver keeps the rest', () => {
  assert.deepEqual(Fees.platformSplit(100), { platformFee: 2.6, payee: 97.4 });
  assert.deepEqual(Fees.platformSplit(0), { platformFee: 0, payee: 0 });
  assert.equal(Fees.platformSplit(-1), null);
});

// Reverse mode (Dec 17 call): seller enters a take-home, sees the price to list.
test('reverse mode: $18.60 take-home lists at $20, the forward example', () => {
  const b = Fees.priceForNet(18.6);
  assert.equal(b.price, 20);
  assert.equal(b.sellerReceives, 18.6);
});

test('reverse mode gives the lowest price that pays at least the take-home', () => {
  for (let cents = 1; cents <= 50000; cents += 7) {
    const net = cents / 100;
    const b = Fees.priceForNet(net);
    assert.ok(Math.round(b.sellerReceives * 100) >= cents, `net ${net} -> ${b.price}`);
    const lower = Fees.breakdown(Math.round(b.price * 100 - 1) / 100);
    assert.ok(!lower || Math.round(lower.sellerReceives * 100) < cents, `net ${net}: ${b.price} is not the lowest`);
  }
});

test('reverse mode uses the same rounding as the forward calculator', () => {
  for (const net of [1, 10, 42.22, 100, 999.99]) {
    const b = Fees.priceForNet(net);
    assert.deepEqual(Fees.breakdown(b.price), b);
  }
});

test('reverse mode: empty, zero, negative or junk amounts give no answer', () => {
  for (const v of ['', '0', 0, -5, 'abc', null, undefined, 2000000]) {
    assert.equal(Fees.priceForNet(v), null, String(v));
  }
});
