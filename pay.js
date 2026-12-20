/* ============================================================
   Delight Domestics — shared payment helpers
   Used by: checkout.html, orders.html, admin.html
   Needs qrcode.js to be loaded first (for the QR picture).
   ============================================================ */
(function () {
  var DDPay = window.DDPay = {};

  // ----------------------------------------------------------
  // EDIT THIS SECTION — your payment rules and account details
  // ----------------------------------------------------------
  DDPay.config = {
    // Cash on Delivery orders ABOVE this amount need an advance.
    advanceThreshold: 10000,
    advanceAmount: 1000,

    // Leave number/iban empty ('') to hide a method until it is filled in.
    jazzcash:  { number: '03476955984', title: 'Suleman Touheed', iban: 'PK70JCMA0406923476955984' },   // iban = your JazzCash account IBAN (for the QR)
    easypaisa: { number: '',             title: '',             iban: '' },   // iban = your Easypaisa account IBAN (for the QR)
    bank: {
      bankName: 'MCB',
      title: 'Toheed Ahmed',
      accountNumber: '1643010551002450',   // normal account number (shown to customers)
      iban: 'PK16MUCB1643010551002450'             // e.g. PK00MUCB0000000000000000 (24 characters) - used for the QR code
    }
  };
  // ----------------------------------------------------------

  var COD = 'Cash on Delivery';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return 'Rs. ' + Number(n || 0).toLocaleString('en-PK'); }
  DDPay.esc = esc;
  DDPay.money = money;

  // ---------- Which payment methods are switched on ----------
  DDPay.hasIban = function () { return DDPay.isValidIban(DDPay.config.bank.iban); };
  DDPay.available = function () {
    var c = DDPay.config, out = [{ key: 'cod', label: COD }];
    if (c.jazzcash.number)  out.push({ key: 'jazz', label: 'JazzCash' });
    if (c.easypaisa.number) out.push({ key: 'easy', label: 'Easypaisa' });
    if (c.bank.accountNumber || DDPay.hasIban()) out.push({ key: 'bank', label: 'Bank Transfer' });
    return out;
  };

  // ---------- How much must be paid now ----------
  DDPay.payNowFor = function (total, paymentLabel) {
    total = Number(total) || 0;
    if (paymentLabel === COD) {
      return total > DDPay.config.advanceThreshold ? DDPay.config.advanceAmount : 0;
    }
    return total;
  };

  // ---------- Pakistani IBAN check (24 chars, mod-97) ----------
  DDPay.isValidIban = function (iban) {
    iban = String(iban || '').replace(/[\s-]/g, '').toUpperCase();
    if (!/^PK\d{2}[A-Z]{4}\d{16}$/.test(iban)) return false;
    var cd = parseInt(iban.slice(2, 4), 10);
    if (cd < 2 || cd > 98) return false;
    var re = iban.slice(4) + iban.slice(0, 4), s = '';
    for (var i = 0; i < re.length; i++) {
      var ch = re.charCodeAt(i);
      s += (ch >= 65 && ch <= 90) ? String(ch - 55) : re.charAt(i);
    }
    var rem = 0;
    for (var j = 0; j < s.length; j++) rem = (rem * 10 + (s.charCodeAt(j) - 48)) % 97;
    return rem === 1;
  };

  // ---------- Raast / Pakistan P2P QR payload (SBP standard) ----------
  function crc16(text) {
    var crc = 0xFFFF;
    for (var i = 0; i < text.length; i++) {
      crc ^= text.charCodeAt(i) << 8;
      for (var b = 0; b < 8; b++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return ('0000' + crc.toString(16).toUpperCase()).slice(-4);
  }
  function tlv(id, value) { return id + ('0' + value.length).slice(-2) + value; }
  function two(n) { return ('0' + n).slice(-2); }
  DDPay._crc16 = crc16;

  // opts: { iban, amount, particulars, expiresAt (Date) }
  DDPay.buildRaastQr = function (opts) {
    var iban = String(opts.iban).replace(/[\s-]/g, '').toUpperCase();
    if (!DDPay.isValidIban(iban)) throw new Error('Invalid IBAN');
    var amount = Number(opts.amount);
    if (!(amount > 0)) throw new Error('Invalid amount');
    var amountText = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
    var exp = opts.expiresAt || new Date(Date.now() + 24 * 60 * 60 * 1000);
    var expText = two(exp.getDate()) + two(exp.getMonth() + 1) + exp.getFullYear() + two(exp.getHours()) + two(exp.getMinutes());
    var particulars = String(opts.particulars || '').replace(/[^A-Za-z0-9 ._-]/g, '').slice(0, 30);

    var p = tlv('00', '02') + tlv('01', '12') + tlv('02', '00') + tlv('04', iban) + tlv('05', amountText);
    if (particulars) p += tlv('06', particulars);
    p += tlv('07', expText);
    var data = p + '1004';
    return data + crc16(data);
  };

  DDPay.qrDataUrl = function (payload) {
    if (typeof qrcode !== 'function') return '';
    var qr = qrcode(0, 'M');
    qr.addData(payload, 'Byte');
    qr.make();
    return qr.createDataURL(6, 4);
  };

  // ---------- The "pay now" panel ----------
  function copyBtn(text) {
    return '<button type="button" class="ddp-copy" data-copy="' + esc(text) + '">Copy</button>';
  }
  function row(label, value, copyValue) {
    return '<div class="ddp-row"><span class="ddp-label">' + esc(label) + '</span><span class="ddp-value">' + esc(value) + '</span>' +
           (copyValue ? copyBtn(copyValue) : '') + '</div>';
  }
  function qrBlock(iban, order, payNow) {
    try {
      var payload = DDPay.buildRaastQr({ iban: iban, amount: payNow, particulars: order.orderNumber });
      var img = DDPay.qrDataUrl(payload);
      if (!img) return '';
      return '<div class="ddp-qr"><img src="' + img + '" alt="Payment QR code" width="200" height="200">' +
             '<div class="ddp-qr-note">Scan with any Pakistani banking or wallet app (Raast QR). On the same phone? ' +
             '<a href="' + img + '" download="payment-' + esc(order.orderNumber) + '.png">Save this QR image</a> ' +
             'and use “Scan from gallery / Upload QR” in your app. The amount is pre-filled — check it reads <b>' +
             esc(money(payNow)) + '</b> before you confirm.</div></div>';
    } catch (e) { return ''; }
  }

  function methodCard(key, order, payNow) {
    var c = DDPay.config, h = '';
    if (key === 'jazz') {
      h += '<div class="ddp-card"><div class="ddp-card-title">JazzCash</div>' +
           row('Send to', c.jazzcash.number, c.jazzcash.number.replace(/\D/g, '')) +
           row('Account name', c.jazzcash.title) +
           (DDPay.isValidIban(c.jazzcash.iban) ? qrBlock(c.jazzcash.iban, order, payNow) : '') + '</div>';
    } else if (key === 'easy') {
      h += '<div class="ddp-card"><div class="ddp-card-title">Easypaisa</div>' +
           row('Send to', c.easypaisa.number, c.easypaisa.number.replace(/\D/g, '')) +
           row('Account name', c.easypaisa.title) +
           (DDPay.isValidIban(c.easypaisa.iban) ? qrBlock(c.easypaisa.iban, order, payNow) : '') + '</div>';
    } else if (key === 'bank') {
      h += '<div class="ddp-card"><div class="ddp-card-title">Bank transfer — ' + esc(c.bank.bankName) + '</div>' +
           row('Account name', c.bank.title);
      if (c.bank.accountNumber) h += row('Account no.', c.bank.accountNumber, c.bank.accountNumber.replace(/\s/g, ''));
      if (DDPay.hasIban()) {
        h += row('IBAN', c.bank.iban, c.bank.iban.replace(/\s/g, ''));
        h += qrBlock(c.bank.iban, order, payNow);
      }
      h += '</div>';
    }
    return h;
  }

  // order: { orderNumber, payment, total, payNow, paymentStatus, txnId, status }
  DDPay.panelHtml = function (order) {
    var payNow = Number(order.payNow) || 0;
    if (payNow <= 0) return '';
    if (order.status === 'cancelled') return '';
    if (order.paymentStatus === 'paid') {
      return '<div class="ddp ddp-ok">✅ Payment of ' + esc(money(payNow)) + ' received. Thank you!</div>';
    }

    var isCod = order.payment === COD;
    var intro = isCod
      ? 'To confirm your order, please pay a <b>' + esc(money(payNow)) + '</b> advance. We ask for this on higher-value orders to filter out fake orders. ' +
        'It is deducted from your bill — you pay the remaining <b>' + esc(money(Math.max(0, order.total - payNow))) + '</b> on delivery.'
      : 'Please pay <b>' + esc(money(payNow)) + '</b> to confirm your order.';

    var keys;
    if (order.payment === 'JazzCash') keys = ['jazz'];
    else if (order.payment === 'Easypaisa') keys = ['easy'];
    else if (order.payment === 'Bank Transfer') keys = ['bank'];
    else keys = DDPay.available().filter(function (m) { return m.key !== 'cod'; }).map(function (m) { return m.key; });

    var cards = keys.map(function (k) { return methodCard(k, order, payNow); }).join('');
    if (!cards) cards = '<div class="ddp-card">Please contact us on WhatsApp for payment details.</div>';

    var submitted = order.txnId
      ? '<div class="ddp-pending">⏳ We received your transaction ID <b>' + esc(order.txnId) + '</b> and are verifying it. ' +
        'We will confirm your order once the payment shows in our account. Entered it wrong? You can send it again below.</div>'
      : '';

    return '<div class="ddp" data-order="' + esc(order.orderNumber) + '">' +
      '<div class="ddp-head">💳 Pay ' + esc(money(payNow)) + ' now</div>' +
      '<div class="ddp-intro">' + intro + '</div>' + submitted + cards +
      '<div class="ddp-form"><div class="ddp-form-title">After paying, enter your transaction ID</div>' +
      '<input type="text" class="ddp-input" data-f="txn" maxlength="40" placeholder="Transaction ID (from your payment SMS / receipt)">' +
      '<input type="text" class="ddp-input" data-f="payer" maxlength="50" placeholder="Name or number you paid from (optional)">' +
      '<button type="button" class="ddp-submit" data-act="submit">Submit payment details</button>' +
      '<div class="ddp-msg" data-f="msg"></div></div>' +
      '<div class="ddp-warn">⚠️ Only pay to the accounts shown here. We never ask for payments on any other number.</div>' +
      '</div>';
  };

  // Puts the panel into `container` and wires the buttons.
  // submitFn(txnId, payerRef) must return a Promise.
  DDPay.mountPanel = function (container, order, submitFn) {
    container.innerHTML = DDPay.panelHtml(order);
    var root = container.querySelector('.ddp');
    if (!root) return;

    root.addEventListener('click', function (e) {
      var t = e.target;
      if (t.classList && t.classList.contains('ddp-copy')) {
        var text = t.getAttribute('data-copy');
        var done = function () { t.textContent = 'Copied ✓'; setTimeout(function () { t.textContent = 'Copy'; }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done);
        else {
          var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
          ta.select(); try { document.execCommand('copy'); } catch (x) {} document.body.removeChild(ta); done();
        }
      }
      if (t.getAttribute && t.getAttribute('data-act') === 'submit') {
        var msg = root.querySelector('[data-f="msg"]');
        var txn = root.querySelector('[data-f="txn"]').value.trim();
        var payer = root.querySelector('[data-f="payer"]').value.trim();
        msg.className = 'ddp-msg';
        if (!/^[A-Za-z0-9-]{6,40}$/.test(txn)) {
          msg.className = 'ddp-msg ddp-err';
          msg.textContent = 'Please enter a valid transaction ID (6–40 letters/numbers, no spaces).';
          return;
        }
        t.disabled = true; msg.textContent = 'Saving…';
        submitFn(txn, payer).then(function () {
          order.txnId = txn;
          DDPay.mountPanel(container, order, submitFn);
          var m2 = container.querySelector('[data-f="msg"]');
          if (m2) { m2.className = 'ddp-msg ddp-okmsg'; m2.textContent = 'Thank you! We will verify your payment shortly.'; }
        }).catch(function (err) {
          console.error(err);
          t.disabled = false; msg.className = 'ddp-msg ddp-err';
          msg.textContent = 'Could not save. Please try again, or send the transaction ID to us on WhatsApp.';
        });
      }
    });
  };

  // ---------- Styles (injected once) ----------
  var css =
    '.ddp{background:#fff;border:2px solid #cc0000;border-radius:12px;padding:18px;margin:18px 0;text-align:left;font-family:Nunito,sans-serif;color:#1a1a1a}' +
    '.ddp-ok{border-color:#00a651;background:#f0fff6;font-weight:800;text-align:center}' +
    '.ddp-head{font-size:1.15rem;font-weight:900;color:#cc0000;margin-bottom:8px}' +
    '.ddp-intro{font-size:.88rem;line-height:1.5;margin-bottom:12px}' +
    '.ddp-pending{background:#fff8e1;border:1px solid #ffe08a;border-radius:8px;padding:10px 12px;font-size:.82rem;margin-bottom:12px;font-weight:600}' +
    '.ddp-card{background:#f8f8f8;border:1.5px solid #e8d8d8;border-radius:10px;padding:12px 14px;margin-bottom:10px}' +
    '.ddp-card-title{font-weight:900;font-size:.9rem;margin-bottom:6px}' +
    '.ddp-row{display:flex;align-items:center;gap:8px;padding:4px 0;font-size:.85rem;flex-wrap:wrap}' +
    '.ddp-label{color:#888;font-weight:700;min-width:96px}' +
    '.ddp-value{font-weight:800;word-break:break-all;flex:1}' +
    '.ddp-copy{border:1.5px solid #cc0000;background:#fff;color:#cc0000;border-radius:6px;font-weight:800;font-size:.7rem;padding:3px 10px;cursor:pointer}' +
    '.ddp-qr{text-align:center;margin-top:10px}' +
    '.ddp-qr img{border:1px solid #e8d8d8;border-radius:8px;background:#fff;max-width:100%;height:auto}' +
    '.ddp-qr-note{font-size:.76rem;color:#555;margin-top:6px;line-height:1.45}' +
    '.ddp-form{margin-top:14px;border-top:1px solid #e8d8d8;padding-top:12px}' +
    '.ddp-form-title{font-weight:800;font-size:.85rem;margin-bottom:8px}' +
    '.ddp-input{width:100%;padding:10px 12px;border:1.5px solid #e8d8d8;border-radius:8px;font:inherit;font-size:.88rem;margin-bottom:8px}' +
    '.ddp-submit{background:#cc0000;color:#fff;border:none;border-radius:8px;padding:11px 20px;font:inherit;font-weight:800;cursor:pointer;width:100%}' +
    '.ddp-submit:disabled{opacity:.6;cursor:default}' +
    '.ddp-msg{font-size:.8rem;font-weight:700;margin-top:8px}.ddp-err{color:#cc0000}.ddp-okmsg{color:#00a651}' +
    '.ddp-warn{font-size:.72rem;color:#888;margin-top:12px;font-weight:600}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
})();
