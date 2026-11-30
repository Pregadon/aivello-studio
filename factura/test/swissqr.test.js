// node --test test/
const test = require('node:test');
const assert = require('node:assert');
const Q = require('../swissqr.js');

test('IBAN checks (SIX sample accounts)', () => {
  assert.ok(Q.isSwissIban('CH44 3199 9123 0008 8901 2'));
  assert.ok(Q.isQrIban('CH4431999123000889012'));
  assert.ok(Q.isSwissIban('CH5800791123000889012'));
  assert.ok(!Q.isQrIban('CH5800791123000889012'));
  assert.ok(!Q.isSwissIban('CH5800791123000889013'));
  assert.ok(!Q.isSwissIban('DE89370400440532013000'));
  assert.ok(Q.isValidIban('DE89370400440532013000'));
});

test('QR reference mod10 (SIX sample)', () => {
  assert.ok(Q.isValidQrReference('210000000003139471430009017'));
  assert.ok(!Q.isValidQrReference('210000000003139471430009018'));
  assert.strictEqual(Q.qrReference('21000000000313947143000901'), '210000000003139471430009017');
  assert.strictEqual(Q.qrReference('F-2026-014').length, 27);
  assert.ok(Q.isValidQrReference(Q.qrReference('F-2026-014')));
  assert.strictEqual(Q.formatQrReference('210000000003139471430009017'), '21 00000 00003 13947 14300 09017');
});

const creditor = { name: 'Robert Schneider AG', street: 'Rue du Lac', number: '1268', zip: '2501', city: 'Biel', country: 'CH' };
const debtor = { name: 'Pia-Maria Rutschmann-Schnyder', street: 'Grosse Marktgasse', number: '28', zip: '9400', city: 'Rorschach', country: 'CH' };

test('payload with QR-IBAN has 31+ lines and QRR', () => {
  const r = Q.buildPayload({ iban: 'CH4431999123000889012', creditor, debtor, amount: 1949.75, currency: 'CHF', reference: '210000000003139471430009017', message: 'Facture F-1' });
  assert.deepStrictEqual(r.errors, []);
  const l = r.payload.split('\r\n');
  assert.strictEqual(l.length, 31);
  assert.deepStrictEqual(l.slice(0, 4), ['SPC', '0200', '1', 'CH4431999123000889012']);
  assert.deepStrictEqual(l.slice(4, 11), ['S', 'Robert Schneider AG', 'Rue du Lac', '1268', '2501', 'Biel', 'CH']);
  assert.deepStrictEqual(l.slice(11, 18), ['', '', '', '', '', '', '']);
  assert.deepStrictEqual(l.slice(18, 20), ['1949.75', 'CHF']);
  assert.strictEqual(l[20], 'S');
  assert.deepStrictEqual(l.slice(27), ['QRR', '210000000003139471430009017', 'Facture F-1', 'EPD']);
});

test('payload with normal IBAN uses NON, no debtor, open amount', () => {
  const r = Q.buildPayload({ iban: 'CH58 0079 1123 0008 8901 2', creditor, debtor: null, amount: '', currency: 'CHF', message: '' });
  assert.deepStrictEqual(r.errors, []);
  const l = r.payload.split('\r\n');
  assert.strictEqual(l.length, 31);
  assert.strictEqual(l[18], '');
  assert.deepStrictEqual(l.slice(20, 27), ['', '', '', '', '', '', '']);
  assert.strictEqual(l[27], 'NON');
  assert.strictEqual(l[28], '');
});

test('errors are reported', () => {
  const r = Q.buildPayload({ iban: 'CH00', creditor: {}, amount: -1 });
  assert.ok(r.errors.length >= 3);
});

test('amount formatting', () => {
  assert.strictEqual(Q.formatAmount(1949.75), '1 949.75');
  assert.strictEqual(Q.formatAmount(1234567.5), '1 234 567.50');
});
