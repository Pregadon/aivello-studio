/* Factura Léman: devis & factures QR, 100 % côté navigateur. */
(function () {
  'use strict';
  var CFG = window.FACTURA_CONFIG || {};
  var Q = window.SwissQR;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var form = $('#editor');
  var K = { profile: 'fl.profile', docs: 'fl.docs', counters: 'fl.counters', current: 'fl.current', pro: 'fl.pro' };

  // ---------- storage (never throws) ----------
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota / private mode */ } }

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { var n = parseFloat(String(v).replace(',', '.').replace(/\s/g, '')); return isFinite(n) ? n : 0; }
  function r2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function r05(n) { return Math.round((n + Number.EPSILON) * 20) / 20; }
  function money(n) { return Q.formatAmount(n); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function addDays(iso, d) { var t = new Date(iso + 'T12:00:00'); t.setDate(t.getDate() + d); return t.toISOString().slice(0, 10); }
  function frDate(iso) { if (!iso) return ''; var p = iso.split('-'); return p[2] + '.' + p[1] + '.' + p[0]; }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  function nextNumber(type) {
    var c = load(K.counters, {});
    var y = new Date().getFullYear();
    var key = type + y;
    var n = (c[key] || 0) + 1;
    return { value: (type === 'devis' ? 'D-' : 'F-') + y + '-' + String(n).padStart(3, '0'), key: key, n: n };
  }
  function commitNumber(type, number) {
    var m = /-(\d{4})-(\d+)$/.exec(number || '');
    if (!m) return;
    var c = load(K.counters, {});
    var key = type + m[1];
    c[key] = Math.max(c[key] || 0, parseInt(m[2], 10));
    save(K.counters, c);
  }

  // ---------- state ----------
  var profile = load(K.profile, {});
  var doc = load(K.current, null) || freshDoc('devis');

  function freshDoc(type) {
    var d = today();
    return {
      id: uid(), type: type, number: nextNumber(type).value, date: d,
      due: addDays(d, 30), subject: '', client: {}, lines: [{ d: '', q: 1, u: 'h', p: 0 }],
      vat: profile.vatDefault || '8.1', vatIncl: false, discount: 0, currency: 'CHF', notes: ''
    };
  }

  // ---------- form <-> state ----------
  var SENDER = ['name', 'street', 'number', 'zip', 'city', 'email', 'phone', 'iban', 'vat'];
  var CLIENT = ['name', 'street', 'number', 'zip', 'city'];

  function fillForm() {
    form.number.value = doc.number; form.date.value = doc.date; form.due.value = doc.due || '';
    form.subject.value = doc.subject || '';
    SENDER.forEach(function (k) { form['s_' + k].value = profile[k] || ''; });
    CLIENT.forEach(function (k) { form['c_' + k].value = (doc.client || {})[k] || ''; });
    form.vat.value = doc.vat; form.vatIncl.checked = !!doc.vatIncl;
    form.discount.value = doc.discount || 0; form.currency.value = doc.currency || 'CHF';
    form.notes.value = doc.notes || '';
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.toggle('on', t.dataset.type === doc.type); });
    $('#dueLabel').textContent = doc.type === 'devis' ? 'Valable jusqu\'au' : 'Échéance';
    $('#btnToInvoice').hidden = doc.type !== 'devis';
    renderLines();
  }

  function readForm() {
    doc.number = form.number.value.trim(); doc.date = form.date.value; doc.due = form.due.value;
    doc.subject = form.subject.value;
    SENDER.forEach(function (k) { profile[k] = form['s_' + k].value.trim(); });
    doc.client = {}; CLIENT.forEach(function (k) { doc.client[k] = form['c_' + k].value.trim(); });
    doc.vat = form.vat.value; doc.vatIncl = form.vatIncl.checked;
    doc.discount = num(form.discount.value); doc.currency = form.currency.value; doc.notes = form.notes.value;
    profile.vatDefault = doc.vat;
    doc.lines = Array.prototype.map.call(document.querySelectorAll('#lines tr'), function (tr) {
      return { d: tr.querySelector('[data-k=d]').value, q: num(tr.querySelector('[data-k=q]').value), u: tr.querySelector('[data-k=u]').value, p: num(tr.querySelector('[data-k=p]').value) };
    });
  }

  function renderLines() {
    var tb = $('#lines');
    tb.innerHTML = '';
    doc.lines.forEach(function (l) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td><input data-k="d" value="' + esc(l.d) + '" placeholder="Prestation"></td>' +
        '<td><input data-k="q" inputmode="decimal" value="' + esc(l.q) + '"></td>' +
        '<td><input data-k="u" value="' + esc(l.u) + '" list="units"></td>' +
        '<td><input data-k="p" inputmode="decimal" value="' + esc(l.p) + '"></td>' +
        '<td><button type="button" class="del" title="Supprimer">×</button></td>';
      tb.appendChild(tr);
    });
  }

  // ---------- totals ----------
  function totals(d) {
    var sub = r2(d.lines.reduce(function (s, l) { return s + num(l.q) * num(l.p); }, 0));
    var disc = r2(sub * num(d.discount) / 100);
    var base = r2(sub - disc);
    var rate = num(d.vat) / 100;
    var vat, gross;
    if (rate === 0) { vat = 0; gross = base; }
    else if (d.vatIncl) { gross = base; vat = r2(base * rate / (1 + rate)); }
    else { vat = r2(base * rate); gross = r2(base + vat); }
    var total = d.currency === 'CHF' ? r05(gross) : gross;
    return { sub: sub, disc: disc, base: base, vat: vat, gross: gross, round: r2(total - gross), total: total, rate: rate };
  }

  // ---------- QR ----------
  function qrSvg(payload) {
    var qr = window.qrcode(0, 'M');
    qr.addData(payload, 'Byte');
    qr.make();
    var n = qr.getModuleCount();
    var path = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (qr.isDark(r, c)) path += 'M' + c + ' ' + r + 'h1v1h-1z';
    // Swiss cross: 7 mm on a 46 mm code, centred.
    var s = n * 7 / 46, o = (n - s) / 2, b = s * 0.06;
    var cw = s * 0.19, cl = s * 0.61;
    var cross =
      '<rect x="' + o + '" y="' + o + '" width="' + s + '" height="' + s + '" fill="#fff"/>' +
      '<rect x="' + (o + b) + '" y="' + (o + b) + '" width="' + (s - 2 * b) + '" height="' + (s - 2 * b) + '" fill="#000"/>' +
      '<rect x="' + (n / 2 - cw / 2) + '" y="' + (n / 2 - cl / 2) + '" width="' + cw + '" height="' + cl + '" fill="#fff"/>' +
      '<rect x="' + (n / 2 - cl / 2) + '" y="' + (n / 2 - cw / 2) + '" width="' + cl + '" height="' + cw + '" fill="#fff"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + n + ' ' + n + '" shape-rendering="crispEdges" role="img" aria-label="Code QR de paiement"><path d="' + path + '" fill="#000"/>' + cross + '</svg>';
  }

  function addrHtml(a) {
    if (!a || !a.name) return '';
    return esc(a.name) + '<br>' + (a.street ? esc(a.street + (a.number ? ' ' + a.number : '')) + '<br>' : '') + esc((a.zip || '') + ' ' + (a.city || ''));
  }

  function qrBillHtml(t) {
    var creditor = { name: profile.name, street: profile.street, number: profile.number, zip: profile.zip, city: profile.city, country: 'CH' };
    var debtor = doc.client && doc.client.name ? Object.assign({ country: 'CH' }, doc.client) : null;
    var ref = Q.isQrIban(profile.iban) ? Q.qrReference(doc.number + doc.date.replace(/-/g, '')) : '';
    var res = Q.buildPayload({
      iban: profile.iban, creditor: creditor, debtor: debtor, amount: t.total > 0 ? t.total : '',
      currency: doc.currency, reference: ref, message: ('Facture ' + doc.number).trim()
    });
    if (res.errors.length) {
      return '<div class="qr-error">QR-facture non générée : ' + esc(res.errors.join(' · ')) + '. Complétez vos coordonnées et votre IBAN.</div>';
    }
    var acc = esc(Q.formatIban(profile.iban)) + '<br>' + addrHtml(creditor);
    var refBlock = res.refType === 'QRR' ? '<div class="h">Référence</div><div class="v">' + Q.formatQrReference(res.reference) + '</div>' : '';
    var payer = debtor ? '<div class="v">' + addrHtml(debtor) + '</div>' : '<div class="corner"></div>';
    var amt = t.total > 0 ? '<div class="v">' + money(t.total) + '</div>' : '<div class="corner small"></div>';
    var payerLabelR = debtor ? 'Payable par' : 'Payable par (nom/adresse)';
    return '' +
      '<section class="qrbill">' +
        '<div class="receipt"><h4>Récépissé</h4>' +
          '<div class="h">Compte / Payable à</div><div class="v">' + acc + '</div>' + refBlock +
          '<div class="h">' + payerLabelR + '</div>' + payer +
          '<div class="amt"><div><div class="h">Monnaie</div><div class="v">' + esc(doc.currency) + '</div></div><div><div class="h">Montant</div>' + amt + '</div></div>' +
          '<div class="acc">Point de dépôt</div>' +
        '</div>' +
        '<div class="payment"><h4>Section paiement</h4>' +
          '<div class="qr">' + qrSvg(res.payload) + '</div>' +
          '<div class="amtbox amt"><div><div class="h">Monnaie</div><div class="v">' + esc(doc.currency) + '</div></div><div><div class="h">Montant</div>' + amt + '</div></div>' +
          '<div class="info"><div class="h">Compte / Payable à</div><div class="v">' + acc + '</div>' + refBlock +
            '<div class="h">Informations supplémentaires</div><div class="v">' + esc('Facture ' + doc.number) + '</div>' +
            '<div class="h">' + payerLabelR + '</div>' + payer +
          '</div>' +
        '</div>' +
      '</section>';
  }

  // ---------- document preview ----------
  function render() {
    var t = totals(doc);
    var isInv = doc.type === 'facture';
    var title = isInv ? 'Facture' : 'Devis';
    var cur = esc(doc.currency);
    var rows = doc.lines.filter(function (l) { return l.d || l.p; }).map(function (l) {
      return '<tr><td>' + esc(l.d) + '</td><td class="num">' + esc(l.q) + ' ' + esc(l.u) + '</td><td class="num">' + money(num(l.p)) + '</td><td class="num">' + money(r2(num(l.q) * num(l.p))) + '</td></tr>';
    }).join('');
    var vatRow = t.rate === 0
      ? '<tr><td colspan="2">Non assujetti à la TVA</td></tr>'
      : '<tr><td>TVA ' + String(doc.vat).replace('.', ',') + ' %' + (doc.vatIncl ? ' (incluse)' : '') + '</td><td class="num">' + money(t.vat) + '</td></tr>';
    var contact = [profile.email, profile.phone].filter(Boolean).map(esc).join(' · ');
    var pro = !!load(K.pro, null);
    var html =
      '<div class="body">' +
        '<div class="top"><div class="sender">' +
          (profile.logo ? '<img class="logo" src="' + esc(profile.logo) + '" alt="">' : '') +
          '<b>' + esc(profile.name || 'Votre entreprise') + '</b><br>' +
          esc((profile.street || '') + (profile.number ? ' ' + profile.number : '')) + '<br>' + esc((profile.zip || '') + ' ' + (profile.city || '')) +
          (contact ? '<br>' + contact : '') + (profile.vat ? '<br>' + esc(profile.vat) : '') +
        '</div></div>' +
        '<div class="recipient">' + (addrHtml(doc.client) || '<span class="ph">Client</span>') + '</div>' +
        '<h2>' + title + ' ' + esc(doc.number) + '</h2>' +
        '<div class="meta"><span>Date : ' + frDate(doc.date) + '</span>' +
          (doc.due ? '<span>' + (isInv ? 'Payable jusqu\'au' : 'Valable jusqu\'au') + ' : ' + frDate(doc.due) + '</span>' : '') +
          (doc.subject ? '<span>Objet : ' + esc(doc.subject) + '</span>' : '') + '</div>' +
        '<table><thead><tr><th>Désignation</th><th class="num">Quantité</th><th class="num">Prix ' + cur + '</th><th class="num">Total ' + cur + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<table class="totals"><tbody>' +
          '<tr><td>Sous-total</td><td class="num">' + money(t.sub) + '</td></tr>' +
          (t.disc ? '<tr><td>Rabais ' + esc(doc.discount) + ' %</td><td class="num">−' + money(t.disc) + '</td></tr>' : '') +
          vatRow +
          (t.round ? '<tr><td>Arrondi</td><td class="num">' + money(t.round) + '</td></tr>' : '') +
          '<tr class="grand"><td>Total ' + cur + '</td><td class="num">' + money(t.total) + '</td></tr>' +
        '</tbody></table>' +
        (doc.notes ? '<div class="notes">' + esc(doc.notes) + '</div>' : '') +
      '</div>' +
      (pro ? '' : '<div class="credit">Créé gratuitement avec <a href="' + esc(CFG.siteUrl) + '">' + esc(CFG.productName) + '</a></div>') +
      (isInv ? qrBillHtml(t) : '');
    $('#doc').innerHTML = html;
    ibanHint();
  }

  function ibanHint() {
    var h = $('#ibanHint'), v = profile.iban;
    if (!v) { h.textContent = doc.type === 'facture' ? 'Ajoutez votre IBAN pour générer la QR-facture.' : ''; h.className = 'hint'; return; }
    if (!Q.isSwissIban(v)) { h.textContent = 'IBAN invalide ou non suisse (CH/LI requis pour la QR-facture).'; h.className = 'hint err'; return; }
    h.textContent = Q.isQrIban(v) ? 'QR-IBAN détecté : une référence QR sera ajoutée automatiquement.' : 'IBAN valide.';
    h.className = 'hint ok';
  }

  // ---------- persistence ----------
  function persist() {
    save(K.profile, profile);
    save(K.current, doc);
  }
  function archive() {
    var docs = load(K.docs, []);
    var t = totals(doc);
    var entry = JSON.parse(JSON.stringify(doc)); entry.total = t.total; entry.savedAt = new Date().toISOString();
    var i = docs.findIndex(function (d) { return d.id === doc.id; });
    if (i >= 0) docs[i] = entry; else docs.unshift(entry);
    save(K.docs, docs.slice(0, 500));
    commitNumber(doc.type, doc.number);
    renderHistory();
  }
  function renderHistory() {
    var docs = load(K.docs, []);
    var ul = $('#history');
    ul.innerHTML = docs.length ? '' : '<li>Aucun document pour l\'instant.</li>';
    docs.forEach(function (d) {
      var li = document.createElement('li');
      li.innerHTML = '<span>' + esc(d.number) + ' · ' + esc((d.client || {}).name || '—') + ' · ' + esc(d.currency) + ' ' + money(d.total || 0) + '</span><button type="button" class="ghost" data-open="' + esc(d.id) + '">Ouvrir</button>';
      ul.appendChild(li);
    });
    var names = {};
    docs.forEach(function (d) { if (d.client && d.client.name) names[d.client.name] = d.client; });
    $('#clientList').innerHTML = Object.keys(names).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
    window.__clients = names;
  }

  function update() { readForm(); persist(); render(); }

  // ---------- events ----------
  form.addEventListener('input', function (e) {
    if (e.target.name === 'c_name' && window.__clients && window.__clients[e.target.value]) {
      var c = window.__clients[e.target.value];
      CLIENT.forEach(function (k) { if (k !== 'name') form['c_' + k].value = c[k] || ''; });
    }
    if (e.target.type !== 'file') update();
  });
  form.addEventListener('change', function (e) { if (e.target.type !== 'file') update(); });

  $('#lines').addEventListener('click', function (e) {
    if (!e.target.classList.contains('del')) return;
    e.target.closest('tr').remove();
    update();
    if (!doc.lines.length) { doc.lines.push({ d: '', q: 1, u: 'h', p: 0 }); renderLines(); }
  });
  $('#btnAddLine').onclick = function () { readForm(); doc.lines.push({ d: '', q: 1, u: 'h', p: 0 }); renderLines(); render(); var ins = document.querySelectorAll('#lines [data-k=d]'); ins[ins.length - 1].focus(); };

  document.querySelectorAll('.tab').forEach(function (t) {
    t.onclick = function () {
      readForm();
      if (doc.type === t.dataset.type) return;
      doc.type = t.dataset.type;
      doc.number = nextNumber(doc.type).value;
      doc.id = uid();
      fillForm(); persist(); render();
    };
  });

  $('#btnToInvoice').onclick = function () {
    readForm(); archive();
    var src = doc.number;
    doc = JSON.parse(JSON.stringify(doc));
    doc.id = uid(); doc.type = 'facture'; doc.number = nextNumber('facture').value;
    doc.date = today(); doc.due = addDays(doc.date, 30);
    doc.notes = (doc.notes ? doc.notes + '\n' : '') + 'Selon devis ' + src + '.';
    fillForm(); persist(); render();
  };
  $('#btnNew').onclick = function () { readForm(); archive(); doc = freshDoc(doc.type); fillForm(); persist(); render(); };
  $('#btnPrint').onclick = function () {
    readForm(); persist(); render(); archive();
    var old = document.title;
    document.title = (doc.type === 'facture' ? 'Facture ' : 'Devis ') + doc.number;
    window.print();
    setTimeout(function () { document.title = old; }, 500);
  };
  $('#history').addEventListener('click', function (e) {
    var id = e.target.dataset.open; if (!id) return;
    readForm(); archive();
    var d = load(K.docs, []).find(function (x) { return x.id === id; });
    if (d) { doc = d; fillForm(); persist(); render(); window.scrollTo({ top: $('#app').offsetTop, behavior: 'smooth' }); }
  });

  form.s_logo.addEventListener('change', function () {
    var f = form.s_logo.files[0]; if (!f) return;
    if (f.size > 400 * 1024) { alert('Logo trop lourd (max. 400 Ko).'); return; }
    var rd = new FileReader();
    rd.onload = function () { profile.logo = rd.result; persist(); render(); };
    rd.readAsDataURL(f);
  });
  $('#btnLogoClear').onclick = function () { delete profile.logo; form.s_logo.value = ''; persist(); render(); };

  $('#btnExport').onclick = function () {
    var data = { app: 'factura-leman', v: 1, profile: profile, docs: load(K.docs, []), counters: load(K.counters, {}) };
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = 'factura-leman-sauvegarde-' + today() + '.json';
    a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  };
  $('#importFile').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var d = JSON.parse(rd.result);
        if (d.app !== 'factura-leman') throw new Error('format');
        profile = d.profile || {}; save(K.profile, profile); save(K.docs, d.docs || []); save(K.counters, d.counters || {});
        fillForm(); render(); renderHistory(); alert('Sauvegarde restaurée.');
      } catch (err) { alert('Fichier non reconnu.'); }
    };
    rd.readAsText(f);
  });

  // ---------- Pro ----------
  var dlg = $('#proDialog');
  $('#btnPro').onclick = function () {
    $('#proPrice').textContent = CFG.proPriceLabel || '';
    var buy = $('#proBuy');
    if (CFG.proPaymentLink) { buy.href = CFG.proPaymentLink; buy.hidden = false; } else buy.hidden = true;
    $('#proMsg').textContent = load(K.pro, null) ? 'Pro est actif sur cet appareil.' : '';
    if (dlg.showModal) dlg.showModal();
  };
  $('#proActivate').onclick = function () {
    var code = $('#proCode').value.trim().toUpperCase();
    if (!code || !window.crypto || !crypto.subtle) { $('#proMsg').textContent = 'Code invalide.'; return; }
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)).then(function (buf) {
      var hex = Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      if ((CFG.proCodeHashes || []).indexOf(hex) >= 0) { save(K.pro, { at: today() }); $('#proMsg').textContent = 'Merci ! Pro est activé.'; render(); }
      else $('#proMsg').textContent = 'Code invalide.';
    });
  };
  var mail = $('#mailLink'); if (CFG.supportEmail) mail.href = 'mailto:' + CFG.supportEmail; else mail.hidden = true;

  // units datalist
  var dl = document.createElement('datalist'); dl.id = 'units';
  dl.innerHTML = ['h', 'j', 'pce', 'forfait', 'm²', 'm', 'km', 'mois'].map(function (u) { return '<option value="' + u + '">'; }).join('');
  document.body.appendChild(dl);

  fillForm(); render(); renderHistory();
})();
