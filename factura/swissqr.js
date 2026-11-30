/*
 * Swiss QR-bill helpers (Swiss Payment Standards, Implementation Guidelines QR-bill v2.3).
 * Pure functions, no DOM: used by the browser app and by the Node tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SwissQR = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function cleanIban(iban) {
    return String(iban || '').replace(/\s+/g, '').toUpperCase();
  }

  // ISO 13616 mod-97 check.
  function isValidIban(iban) {
    var s = cleanIban(iban);
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
    var r = s.slice(4) + s.slice(0, 4);
    var rem = 0;
    for (var i = 0; i < r.length; i++) {
      var c = r.charCodeAt(i);
      var v = c >= 65 ? String(c - 55) : r[i];
      for (var j = 0; j < v.length; j++) rem = (rem * 10 + (v.charCodeAt(j) - 48)) % 97;
    }
    return rem === 1;
  }

  // QR-bill accepts only CH and LI accounts, 21 chars.
  function isSwissIban(iban) {
    var s = cleanIban(iban);
    return /^(CH|LI)\d{19}$/.test(s) && isValidIban(s);
  }

  // QR-IBAN: institution id (positions 5-9) between 30000 and 31999.
  function isQrIban(iban) {
    var s = cleanIban(iban);
    if (!isSwissIban(s)) return false;
    var iid = parseInt(s.slice(4, 9), 10);
    return iid >= 30000 && iid <= 31999;
  }

  // Recursive modulo 10 check digit (QR reference / ex-ESR).
  var MOD10 = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5];
  function mod10(digits) {
    var carry = 0;
    for (var i = 0; i < digits.length; i++) carry = MOD10[(carry + (digits.charCodeAt(i) - 48)) % 10];
    return (10 - carry) % 10;
  }

  // 27-digit QR reference built from any text (digits only are kept).
  function qrReference(seed) {
    var d = String(seed || '').replace(/\D/g, '');
    if (!d) d = '0';
    d = d.slice(-26);
    while (d.length < 26) d = '0' + d;
    return d + mod10(d);
  }

  function isValidQrReference(ref) {
    var s = String(ref || '').replace(/\s/g, '');
    return /^\d{27}$/.test(s) && mod10(s.slice(0, 26)) === Number(s[26]);
  }

  // Groups for display: "21 00000 00003 13947 14300 09017"
  function formatQrReference(ref) {
    var s = String(ref).replace(/\s/g, '');
    return s.slice(0, 2) + ' ' + s.slice(2).replace(/(\d{5})(?=\d)/g, '$1 ');
  }

  function formatIban(iban) {
    return cleanIban(iban).replace(/(.{4})(?=.)/g, '$1 ');
  }

  function formatAmount(n) {
    var parts = Number(n).toFixed(2).split('.');
    return parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + '.' + parts[1];
  }

  // Characters outside the permitted Latin set are replaced, fields are truncated to their max length.
  function field(v, max) {
    var s = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim();
    s = s.replace(/[^ -~ -ſȘ-ț€]/g, '.');
    return s.slice(0, max);
  }

  function addressLines(a) {
    // Structured address ("S"); combined "K" is no longer accepted since Nov 2025.
    if (!a || !a.name) return ['', '', '', '', '', '', ''];
    return [
      'S',
      field(a.name, 70),
      field(a.street, 70),
      field(a.number, 16),
      field(a.zip, 16),
      field(a.city, 35),
      field(a.country || 'CH', 2).toUpperCase()
    ];
  }

  /*
   * bill = {
   *   iban, creditor: {name, street, number, zip, city, country},
   *   amount (number|null), currency 'CHF'|'EUR',
   *   debtor: {...} | null, reference (QRR 27 digits | '' ), message
   * }
   * Returns {payload, errors[]}
   */
  function buildPayload(bill) {
    var errors = [];
    var iban = cleanIban(bill.iban);
    if (!isSwissIban(iban)) errors.push('IBAN suisse (CH/LI) invalide');
    var c = bill.creditor || {};
    if (!c.name) errors.push('Nom du créancier manquant');
    if (!c.zip || !c.city) errors.push('NPA / localité du créancier manquants');

    var qrIban = isQrIban(iban);
    var refType = 'NON';
    var ref = '';
    if (qrIban) {
      refType = 'QRR';
      ref = String(bill.reference || '').replace(/\s/g, '');
      if (!isValidQrReference(ref)) errors.push('Référence QR invalide');
    }

    var amount = '';
    if (bill.amount != null && bill.amount !== '') {
      var a = Number(bill.amount);
      if (!(a >= 0.01 && a <= 999999999.99)) errors.push('Montant hors limites');
      else amount = a.toFixed(2);
    }
    var currency = bill.currency === 'EUR' ? 'EUR' : 'CHF';

    var lines = [
      'SPC', '0200', '1',
      iban
    ].concat(addressLines(c))
      .concat(['', '', '', '', '', '', '']) // ultimate creditor: reserved, empty
      .concat([amount, currency])
      .concat(addressLines(bill.debtor && bill.debtor.name ? bill.debtor : null))
      .concat([refType, ref, field(bill.message, 140), 'EPD']);

    return { payload: lines.join('\r\n'), errors: errors, refType: refType, reference: ref };
  }

  return {
    cleanIban: cleanIban,
    isValidIban: isValidIban,
    isSwissIban: isSwissIban,
    isQrIban: isQrIban,
    mod10: mod10,
    qrReference: qrReference,
    isValidQrReference: isValidQrReference,
    formatQrReference: formatQrReference,
    formatIban: formatIban,
    formatAmount: formatAmount,
    buildPayload: buildPayload
  };
});
