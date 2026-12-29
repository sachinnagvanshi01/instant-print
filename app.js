'use strict';
/* Instant Print frontend — vanilla JS, koi build step nahi */
const $ = (s, el) => (el || document).querySelector(s);
const app = $('#app');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => '₹' + (Number(n) % 1 ? Number(n).toFixed(2) : Number(n));
let CONFIG = { baseUrl: '', regFee: 149, regFeeUpi: 'sachinpal1971-4@okicici' };

async function api(path, opts) {
  const o = opts || {};
  o.headers = o.headers || {};
  const shopToken = localStorage.getItem('ip_shop_token');
  const adminToken = localStorage.getItem('ip_admin_token');
  if (path.startsWith('/api/admin') && adminToken) o.headers.Authorization = 'Bearer ' + adminToken;
  else if (shopToken) o.headers.Authorization = 'Bearer ' + shopToken;
  if (o.body && !(o.body instanceof FormData)) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(o.body); }
  const res = await fetch(path, o);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Kuch gadbad ho gayi. Dobara try karein.');
  return data;
}
function errBox(msg) { return '<div class="err">' + esc(msg) + '</div>'; }
function baseUrl() { return (CONFIG.baseUrl || location.origin).replace(/\/+$/, ''); }
function upiLink(upi, name, amount, note) {
  return 'upi://pay?pa=' + encodeURIComponent(upi) + '&pn=' + encodeURIComponent(name || 'Instant Print') +
    '&am=' + encodeURIComponent(Number(amount).toFixed(2)) + '&cu=INR&tn=' + encodeURIComponent(note || 'Instant Print');
}
function drawQr(el, text, size) {
  el.innerHTML = '';
  if (window.QRCode) new QRCode(el, { text, width: size || 220, height: size || 220, correctLevel: QRCode.CorrectLevel.M });
  else el.innerHTML = '<p class="muted">QR load nahi hua. UPI ID par seedha payment karein.</p>';
}

/* ---------- PWA install ---------- */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('#installBtn').classList.remove('hidden'); });
if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone) $('#installBtn').classList.remove('hidden');
$('#installBtn').addEventListener('click', async () => {
  if (deferredInstall) { deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $('#installBtn').classList.add('hidden'); }
  else alert('iPhone par app lagane ke liye:\n1. Neeche Share button dabayein\n2. "Add to Home Screen" chunein\n3. Add dabayein — app icon ban jayega.');
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
function offlineCheck() { $('#offlineBar').classList.toggle('hidden', navigator.onLine); }
window.addEventListener('online', offlineCheck); window.addEventListener('offline', offlineCheck); offlineCheck();

/* ---------- Landing ---------- */
function viewLanding() {
  app.innerHTML = `
    <h1>QR scan karein,<br>print seedha dukaan par.</h1>
    <p class="muted">Customer aapki dukaan ka QR scan karke document bhejta hai, UPI se payment karta hai, aur order aapke dashboard mein aa jata hai. File download karke print kar dijiye — na WhatsApp par file dhundhna, na bheed mein uljhan.</p>
    <div class="steps">
      <div class="step"><div class="step-n">1</div><p><b>Dukaan register karein</b> — sirf ₹${CONFIG.regFee} ek baar, apni UPI ID aur rates khud set karein.</p></div>
      <div class="step"><div class="step-n">2</div><p><b>Apna QR poster lagayein</b> — dashboard se poster download karke counter par chipka dein.</p></div>
      <div class="step"><div class="step-n">3</div><p><b>Order dashboard mein payein</b> — file, print options aur amount ke saath. Payment confirm karke print bhej dein.</p></div>
    </div>
    <div class="card">
      <h2>Dukaan walon ke liye</h2>
      <p class="muted">Aadhaar card aage-peeche ek page par auto-adjust, photo auto-crop, B&W/Colour rates aapke hisaab se. Customer ka paisa seedha aapki UPI par — koi commission nahi.</p>
      <a class="btn btn-accent btn-block" href="#signup">Apni dukaan register karein — ₹${CONFIG.regFee}</a>
      <a class="btn btn-primary btn-block" href="#login">Shop login</a>
    </div>
    <p class="muted" style="text-align:center">Customer hain? Dukaan par laga QR scan karein.</p>`;
}

/* ---------- Shop signup + ₹149 payment ---------- */
function viewSignup() {
  app.innerHTML = `
    <h2>Apni dukaan register karein</h2>
    <div class="card" id="suCard">
      <label>Dukaan ka naam *</label><input id="suName" placeholder="Jaise: Sharma Print Point">
      <label>Owner ka naam</label><input id="suOwner" placeholder="Aapka naam">
      <label>Mobile number *</label><input id="suMobile" inputmode="numeric" maxlength="10" placeholder="10 digit mobile">
      <label>Dashboard PIN * (kam se kam 4 digit)</label><input id="suPin" inputmode="numeric" type="password" placeholder="Apna PIN chunein">
      <div id="suErr"></div>
      <button class="btn btn-primary btn-block" id="suNext">Aage badhein — payment karein</button>
      <p class="muted">Registration fee sirf ek baar ₹${CONFIG.regFee} hai. Payment ke baad dukaan activate kar di jayegi.</p>
    </div>`;
  $('#suNext').onclick = () => {
    const name = $('#suName').value.trim(), mobile = $('#suMobile').value.trim(), pin = $('#suPin').value.trim();
    if (!name || mobile.length !== 10 || pin.length < 4) { $('#suErr').innerHTML = errBox('Dukaan ka naam, sahi 10 digit mobile aur kam se kam 4 digit PIN bharein.'); return; }
    const owner = $('#suOwner').value.trim();
    $('#suCard').innerHTML = `
      <h3>Registration fee: ${inr(CONFIG.regFee)}</h3>
      <p>Neeche QR scan karke ya UPI app se <b>${esc(CONFIG.regFeeUpi)}</b> par ${inr(CONFIG.regFee)} payment karein.</p>
      <div class="qrbox" id="suQr"></div>
      <a class="btn btn-accent btn-block" href="${upiLink(CONFIG.regFeeUpi, 'Instant Print', CONFIG.regFee, 'Instant Print dukaan registration')}">UPI app se pay karein</a>
      <label>Payment ke baad UTR / Transaction number *</label>
      <input id="suUtr" placeholder="UPI app mein dikhne wala UTR number">
      <div id="suErr2"></div>
      <button class="btn btn-primary btn-block" id="suDone">Payment kar diya — registration poora karein</button>
      <p class="muted">Payment verify hone ke baad aapki dukaan activate kar di jayegi.</p>`;
    drawQr($('#suQr'), upiLink(CONFIG.regFeeUpi, 'Instant Print', CONFIG.regFee, 'Instant Print dukaan registration'), 220);
    $('#suDone').onclick = async () => {
      const utr = $('#suUtr').value.trim();
      if (!utr) { $('#suErr2').innerHTML = errBox('UTR number daalein, bina iske payment verify nahi hoga.'); return; }
      $('#suDone').disabled = true;
      try {
        const r = await api('/api/signup', { method: 'POST', body: { name, owner_name: owner, mobile, pin, utr } });
        app.innerHTML = `<div class="card"><h2>🎉 Registration ho gaya!</h2>
          <p>Aapka shop code hai:</p><p class="token">${esc(r.code)}</p>
          <p>Payment verify hote hi dukaan activate kar di jayegi. Uske baad <a href="#login">Shop login</a> karke apni UPI ID, rates set karein aur QR poster lagayein.</p>
          <p class="muted">Shop code sambhal kar rakhein — login ke liye chahiye hoga.</p></div>`;
      } catch (e) { $('#suErr2').innerHTML = errBox(e.message); $('#suDone').disabled = false; }
    };
  };
}

/* ---------- Shop login ---------- */
function viewLogin() {
  app.innerHTML = `
    <h2>Shop login</h2>
    <div class="card">
      <label>Shop code ya mobile number</label><input id="liId" placeholder="Jaise: INSTANTPRINT">
      <label>PIN</label><input id="liPin" type="password" inputmode="numeric" placeholder="Apna PIN">
      <div id="liErr"></div>
      <button class="btn btn-primary btn-block" id="liBtn">Login karein</button>
      <p class="muted">Nayi dukaan hai? <a href="#signup">Register karein</a></p>
    </div>`;
  $('#liBtn').onclick = async () => {
    try {
      const r = await api('/api/shop/login', { method: 'POST', body: { id: $('#liId').value.trim(), pin: $('#liPin').value.trim() } });
      localStorage.setItem('ip_shop_token', r.token);
      localStorage.setItem('ip_shop', JSON.stringify(r.shop));
      location.hash = '#dashboard';
      route();
    } catch (e) { $('#liErr').innerHTML = errBox(e.message); }
  };
}

/* ---------- Image auto-adjust (best-effort, canvas) ---------- */
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
/* Document/card ke kinare dhoondhkar crop karein (background se alag hissa) */
function autoCropCanvas(img) {
  const maxW = 900;
  const scale = Math.min(1, maxW / img.naturalWidth);
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    const corner = (x, y) => { const i = (y * w + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
    const bg = [corner(2, 2), corner(w - 3, 2), corner(2, h - 3), corner(w - 3, h - 3)];
    let minX = w, minY = h, maxX = 0, maxY = 0, found = 0;
    for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) {
      const i = (y * w + x) * 4;
      const diff = Math.min(...bg.map((b) => Math.abs(data[i] - b[0]) + Math.abs(data[i + 1] - b[1]) + Math.abs(data[i + 2] - b[2])));
      if (diff > 70) { found++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
    if (found > 200 && maxX - minX > w * 0.25 && maxY - minY > h * 0.15 && (maxX - minX < w * 0.98 || maxY - minY < h * 0.98)) {
      const pad = 6;
      minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
      maxX = Math.min(w, maxX + pad); maxY = Math.min(h, maxY + pad);
      const out = document.createElement('canvas');
      const fullScale = img.naturalWidth / w;
      out.width = Math.round((maxX - minX) * fullScale);
      out.height = Math.round((maxY - minY) * fullScale);
      out.getContext('2d').drawImage(img, minX * fullScale, minY * fullScale, out.width, out.height, 0, 0, out.width, out.height);
      return out;
    }
  } catch (e) { /* auto-crop na ho to poori photo */ }
  const full = document.createElement('canvas');
  full.width = img.naturalWidth; full.height = img.naturalHeight;
  full.getContext('2d').drawImage(img, 0, 0);
  return full;
}
function rotateCanvas(src, deg) {
  const out = document.createElement('canvas');
  if (deg % 180 === 0) { out.width = src.width; out.height = src.height; }
  else { out.width = src.height; out.height = src.width; }
  const ctx = out.getContext('2d');
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return out;
}
function canvasBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
}
/* PDF pages ka andaaza (customer badal bhi sakta hai) */
async function pdfPages(file) {
  try {
    const buf = await file.slice(0, 2 * 1024 * 1024).arrayBuffer();
    const text = new TextDecoder('latin1').decode(buf);
    const m = text.match(/\/Type\s*\/Page[^s]/g);
    if (m && m.length) return m.length;
    const c = text.match(/\/Count\s+(\d+)/);
    if (c) return parseInt(c[1], 10);
  } catch (e) { /* ignore */ }
  return 1;
}

/* ---------- Customer page ---------- */
async function viewCustomer(code) {
  app.innerHTML = '<p class="muted">Dukaan ki jaankari load ho rahi hai…</p>';
  let shop;
  try { shop = await api('/api/shop/public/' + encodeURIComponent(code)); }
  catch (e) { app.innerHTML = '<div class="card"><h2>😕 Dukaan nahi mili</h2><p>' + esc(e.message) + '</p></div>'; return; }
  if (shop.status !== 'active') {
    app.innerHTML = `<div class="card"><h2>${esc(shop.name)}</h2><p>Ye dukaan abhi activate nahi hui hai. Print ke liye dukaan par sampark karein.</p></div>`;
    return;
  }
  const state = { mode: 'document', files: [], colour: 'bw', copies: 1, paper: 'A4', sides: 'single', range: '', totalPages: 1, idFront: null, idBack: null };
  app.innerHTML = `
    <h2>${esc(shop.name)}</h2>
    <p class="muted">Document bhejein, payment karein, counter se print le lein. B&W ${inr(shop.bw_rate)}/page • Colour ${inr(shop.colour_rate)}/page</p>
    <div class="card">
      <h3>Kya print karna hai?</h3>
      <div class="chips" id="modeChips">
        <button class="chip on" data-mode="document">📄 Document / Photo</button>
        <button class="chip" data-mode="idcard">🪪 Aadhaar / ID Card (aage-peeche ek page)</button>
      </div>
      <div id="docBox">
        <label>File ya photo chunein (PDF/JPG/PNG, zyada se zyada 10)</label>
        <input type="file" id="fileInput" accept="application/pdf,image/jpeg,image/png" multiple>
        <div class="thumbs" id="thumbs"></div>
        <label>Kul pages (PDF ke pages apne aap gin liye jayenge, galat ho to badal dein)</label>
        <input type="number" id="totalPages" min="1" value="1">
        <label>Page range (khaali chhodein to saare pages) — jaise 1-3,5</label>
        <input id="pageRange" placeholder="Saare pages">
      </div>
      <div id="idBox" class="hidden">
        <label>Card ke AAGE ki photo</label>
        <input type="file" id="idFront" accept="image/*" capture="environment">
        <label>Card ke PEECHE ki photo</label>
        <input type="file" id="idBack" accept="image/*" capture="environment">
        <p class="muted">Photo auto-adjust hogi — kinare crop aur seedhi karke dono ek A4 page par asli card size mein lag jayengi.</p>
        <div id="idPreview"></div>
      </div>
      <h3>Print options</h3>
      <div class="chips" id="colourChips">
        <button class="chip on" data-colour="bw">Black & White — ${inr(shop.bw_rate)}/page</button>
        <button class="chip" data-colour="colour">Colour — ${inr(shop.colour_rate)}/page</button>
      </div>
      <div class="row">
        <div><label>Copies</label><input type="number" id="copies" min="1" max="100" value="1"></div>
        <div><label>Paper size</label><select id="paper"><option>A4</option><option>A3</option><option>Letter</option><option>Legal</option></select></div>
        <div><label>Side</label><select id="sides"><option value="single">Ek side</option><option value="double">Dono side</option></select></div>
      </div>
      <label>Aapka naam</label><input id="custName" placeholder="Naam">
      <label>Mobile number</label><input id="custMobile" inputmode="numeric" maxlength="10" placeholder="10 digit mobile">
      <label>Dukaan ke liye note (agar kuch khaas ho)</label><input id="custNote" placeholder="Jaise: spiral binding karni hai">
      <div id="priceBox" class="card" style="background:#f6f4ec"></div>
      <div id="custErr"></div>
      <button class="btn btn-accent btn-block" id="toPay">Payment karein →</button>
    </div>`;

  const chipWire = (id, attr, fn) => {
    $(id).addEventListener('click', (e) => {
      const btn = e.target.closest('.chip'); if (!btn) return;
      [...$(id).children].forEach((c) => c.classList.remove('on'));
      btn.classList.add('on'); fn(btn.dataset[attr]);
    });
  };
  chipWire('#modeChips', 'mode', (m) => {
    state.mode = m;
    $('#docBox').classList.toggle('hidden', m !== 'document');
    $('#idBox').classList.toggle('hidden', m !== 'idcard');
    updatePrice();
  });
  chipWire('#colourChips', 'colour', (c) => { state.colour = c; updatePrice(); });

  $('#fileInput').addEventListener('change', async (e) => {
    state.files = [...e.target.files].slice(0, 10);
    const thumbs = $('#thumbs'); thumbs.innerHTML = '';
    let pages = 0;
    for (const f of state.files) {
      if (f.type.startsWith('image/')) {
        const img = document.createElement('img'); img.src = URL.createObjectURL(f); thumbs.appendChild(img); pages += 1;
      } else {
        const d = document.createElement('div'); d.className = 'filebox'; d.innerHTML = '📄<br>' + esc(f.name); thumbs.appendChild(d);
        pages += await pdfPages(f);
      }
    }
    state.totalPages = Math.max(1, pages);
    $('#totalPages').value = state.totalPages;
    updatePrice();
  });

  async function idSide(file) {
    const img = await loadImage(file);
    let c = autoCropCanvas(img);
    if (c.height > c.width) c = rotateCanvas(c, 90); // card hamesha chauda (landscape)
    return c;
  }
  async function composeIdCard() {
    if (!state.idFront || !state.idBack) return null;
    const front = await idSide(state.idFront);
    const back = await idSide(state.idBack);
    const A4W = 2480, A4H = 3508, cardW = 1011, cardH = 638; // 300dpi par asli card size 85.6x54mm
    const page = document.createElement('canvas'); page.width = A4W; page.height = A4H;
    const ctx = page.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, A4W, A4H);
    const x = (A4W - cardW) / 2;
    ctx.drawImage(front, x, 420, cardW, cardH);
    ctx.drawImage(back, x, 420 + cardH + 260, cardW, cardH);
    ctx.strokeStyle = '#cccccc'; ctx.lineWidth = 3;
    ctx.strokeRect(x, 420, cardW, cardH); ctx.strokeRect(x, 420 + cardH + 260, cardW, cardH);
    return page;
  }
  async function refreshIdPreview() {
    const page = await composeIdCard();
    const box = $('#idPreview');
    if (!page) { box.innerHTML = ''; return; }
    page.className = 'preview';
    box.innerHTML = '<h3>Preview — aisa print hoga</h3>';
    box.appendChild(page);
    state.idPage = page;
  }
  $('#idFront').addEventListener('change', (e) => { state.idFront = e.target.files[0]; refreshIdPreview(); });
  $('#idBack').addEventListener('change', (e) => { state.idBack = e.target.files[0]; refreshIdPreview(); });

  async function updatePrice() {
    state.copies = Math.max(1, parseInt($('#copies').value, 10) || 1);
    state.totalPages = Math.max(1, parseInt($('#totalPages').value, 10) || 1);
    state.range = $('#pageRange').value.trim();
    try {
      const p = await api('/api/price', { method: 'POST', body: { shop_code: shop.code, mode: state.mode, colour: state.colour, copies: state.copies, total_pages: state.totalPages, page_range: state.range } });
      state.price = p;
      $('#priceBox').innerHTML = `<div class="muted">${p.pages} page × ${p.copies} copy × ${inr(p.rate)}</div><div class="price">Kul: ${inr(p.amount)}</div>`;
    } catch (e) { /* price baad mein */ }
  }
  ['copies', 'totalPages', 'pageRange'].forEach((id) => $('#' + id).addEventListener('input', updatePrice));
  updatePrice();

  $('#toPay').onclick = async () => {
    const err = (m) => { $('#custErr').innerHTML = errBox(m); };
    if (state.mode === 'document' && state.files.length === 0) return err('Pehle file ya photo chunein.');
    if (state.mode === 'idcard' && (!state.idFront || !state.idBack)) return err('Card ke aage aur peeche, dono photo dein.');
    if (!shop.upi_ids.length) return err('Dukaan ne abhi UPI ID set nahi ki hai. Counter par payment karke order dein.');
    await updatePrice();
    const amount = state.price.amount;
    let upi = shop.upi_ids[0];
    app.innerHTML = `
      <div class="card">
        <h2>Payment — ${inr(amount)}</h2>
        <p>${esc(shop.name)} ko UPI se payment karein. Payment ke baad neeche wala button dabayein, order dukaan ko bhej diya jayega.</p>
        ${shop.upi_ids.length > 1 ? '<label>UPI ID chunein</label><div class="chips" id="upiChips">' + shop.upi_ids.map((u, i) => `<button class="chip${i === 0 ? ' on' : ''}" data-upi="${esc(u)}">${esc(u)}</button>`).join('') + '</div>' : '<p>UPI ID: <b>' + esc(upi) + '</b></p>'}
        <div class="qrbox" id="payQr"></div>
        <a class="btn btn-accent btn-block" id="upiBtn" href="#">UPI app se pay karein</a>
        <div id="payErr"></div>
        <button class="btn btn-primary btn-block" id="paidBtn">✅ Payment kar diya — order bhejein</button>
        <button class="btn btn-ghost btn-block" id="backBtn">← Wapas</button>
      </div>`;
    const drawPay = () => {
      drawQr($('#payQr'), upiLink(upi, shop.name, amount, 'Instant Print order'), 230);
      $('#upiBtn').href = upiLink(upi, shop.name, amount, 'Instant Print order');
    };
    drawPay();
    const chips = $('#upiChips');
    if (chips) chips.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip'); if (!btn) return;
      [...chips.children].forEach((c) => c.classList.remove('on')); btn.classList.add('on');
      upi = btn.dataset.upi; drawPay();
    });
    $('#backBtn').onclick = () => viewCustomer(code);
    $('#paidBtn').onclick = async () => {
      $('#paidBtn').disabled = true; $('#paidBtn').textContent = 'Order bheja ja raha hai…';
      try {
        const fd = new FormData();
        fd.append('shop_code', shop.code);
        fd.append('mode', state.mode);
        fd.append('colour', state.colour);
        fd.append('copies', state.copies);
        fd.append('paper_size', $('#paper') ? $('#paper').value : 'A4');
        fd.append('sides', state.sides);
        fd.append('page_range', state.range);
        fd.append('total_pages', state.totalPages);
        fd.append('customer_name', state.custName || '');
        fd.append('customer_mobile', state.custMobile || '');
        fd.append('note', state.custNote || '');
        if (state.mode === 'idcard') {
          const page = state.idPage || (await composeIdCard());
          const blob = await canvasBlob(page);
          fd.append('files', blob, 'aadhaar-front-back.jpg');
        } else {
          for (const f of state.files) {
            if (f.type.startsWith('image/')) {
              const img = await loadImage(f);
              const adjusted = autoCropCanvas(img);
              fd.append('files', await canvasBlob(adjusted), f.name.replace(/\.\w+$/, '') + '.jpg');
            } else fd.append('files', f);
          }
        }
        const order = await api('/api/order', { method: 'POST', body: fd });
        viewStatus(order.token, order.secret, shop.name);
      } catch (e) {
        $('#payErr').innerHTML = errBox(e.message);
        $('#paidBtn').disabled = false; $('#paidBtn').textContent = '✅ Payment kar diya — order bhejein';
      }
    };
    // customer details state mein rakhein (page badalne se pehle)
    state.custName = $('#custName') ? state.custName : state.custName;
  };
  // details capture (payment page par jaane se pehle values save)
  app.addEventListener('input', (e) => {
    if (e.target.id === 'custName') state.custName = e.target.value;
    if (e.target.id === 'custMobile') state.custMobile = e.target.value;
    if (e.target.id === 'custNote') state.custNote = e.target.value;
    if (e.target.id === 'paper') state.paper = e.target.value;
    if (e.target.id === 'sides') state.sides = e.target.value;
  });
}

const STATUS_TEXT = {
  payment_pending: ['⏳ Payment check ho raha hai', 'Dukaan payment confirm karegi, phir print shuru hoga.'],
  payment_confirmed: ['✅ Payment mil gaya', 'Aapka print taiyaar ho raha hai.'],
  printing: ['🖨️ Print ho raha hai', 'Bas kuch minute aur.'],
  ready: ['🎉 Print taiyaar hai!', 'Counter se apna print le lein. Token number batayein.'],
  collected: ['✔️ Print de diya gaya', 'Dhanyavaad!'],
};
function viewStatus(token, secret, shopName) {
  app.innerHTML = `<div class="card" style="text-align:center">
    <p class="muted">Aapka token number</p><p class="token" style="font-size:34px">${esc(token)}</p>
    <div id="statusBox"><p class="muted">Status load ho raha hai…</p></div>
    <p class="muted">${esc(shopName || '')} • Ye page khula rakhein, status apne aap update hoga.</p></div>`;
  const poll = async () => {
    try {
      const s = await api('/api/order/status?token=' + encodeURIComponent(token) + '&secret=' + encodeURIComponent(secret));
      const t = STATUS_TEXT[s.status] || [s.status, ''];
      $('#statusBox').innerHTML = `<h2>${t[0]}</h2><p>${t[1]}</p><p class="muted">Amount: ${inr(s.amount)}</p>`;
      if (s.status !== 'collected') setTimeout(poll, 6000);
    } catch (e) { $('#statusBox').innerHTML = errBox(e.message); }
  };
  poll();
}

/* ---------- Shop dashboard ---------- */
const ORDER_BADGE = {
  payment_pending: ['b-pending', 'Payment check karein'],
  payment_confirmed: ['b-info', 'Payment mil gaya'],
  printing: ['b-info', 'Printing'],
  ready: ['b-ok', 'Ready'],
  collected: ['b-ok', 'De diya'],
};
async function viewDashboard(tab) {
  const shop = JSON.parse(localStorage.getItem('ip_shop') || 'null');
  if (!localStorage.getItem('ip_shop_token') || !shop) { location.hash = '#login'; return route(); }
  app.innerHTML = `
    <h2>${esc(shop.name)} <span class="badge b-ok">${esc(shop.code)}</span></h2>
    <div class="tabs">
      <button class="chip ${tab !== 'settings' && tab !== 'poster' ? 'on' : ''}" data-tab="orders">📥 Orders</button>
      <button class="chip ${tab === 'poster' ? 'on' : ''}" data-tab="poster">🔳 QR Poster</button>
      <button class="chip ${tab === 'settings' ? 'on' : ''}" data-tab="settings">⚙️ Settings</button>
      <button class="chip" id="logoutBtn">Logout</button>
    </div>
    <div id="dashBody"><p class="muted">Load ho raha hai…</p></div>`;
  app.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => viewDashboard(b.dataset.tab));
  $('#logoutBtn').onclick = () => { localStorage.removeItem('ip_shop_token'); localStorage.removeItem('ip_shop'); location.hash = '#login'; route(); };
  if (tab === 'settings') return dashSettings(shop);
  if (tab === 'poster') return dashPoster(shop);
  return dashOrders();
}

async function dashOrders() {
  const body = $('#dashBody');
  try {
    const { orders } = await api('/api/shop/orders');
    if (!orders.length) { body.innerHTML = '<div class="card"><p>Abhi koi order nahi aaya. QR poster counter par lagayein, customer scan karke order bhejenge.</p></div>'; return; }
    body.innerHTML = orders.map((o) => {
      const badge = ORDER_BADGE[o.status] || ['b-info', o.status];
      const when = new Date(o.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      const files = o.files.map((f) => {
        if (f.available === false) {
          return `<div><div class="filebox">🗑️<br>${esc(f.file_name)}<br><small>File delete ho gayi (48 ghante baad)</small></div></div>`;
        }
        const isImg = (f.mime_type || '').startsWith('image/');
        const src = f.url || ('/api/files/' + f.id + '?token=' + encodeURIComponent(localStorage.getItem('ip_shop_token')));
        const dl = f.url || (src + '&download=1');
        return `<div>${isImg ? `<a href="${src}" target="_blank"><img src="${src}" alt=""></a>` : `<a class="filebox" href="${src}" target="_blank">📄<br>${esc(f.file_name)}</a>`}
          <div style="text-align:center"><a href="${dl}" download>⬇ Download</a></div></div>`;
      }).join('');
      const nextBtn = {
        payment_pending: `<button class="btn btn-accent btn-small" data-act="payment_confirmed" data-id="${o.id}">✅ Payment mil gaya</button>`,
        payment_confirmed: `<button class="btn btn-primary btn-small" data-act="printing" data-id="${o.id}">🖨️ Print bhej diya</button>`,
        printing: `<button class="btn btn-primary btn-small" data-act="ready" data-id="${o.id}">🎉 Ready hai</button>`,
        ready: `<button class="btn btn-ghost btn-small" data-act="collected" data-id="${o.id}">✔️ Customer ko de diya</button>`,
        collected: '',
      }[o.status];
      return `<div class="order">
        <div class="order-head"><span class="token">${esc(o.token)}</span><span class="badge ${badge[0]}">${badge[1]}</span></div>
        <p class="muted" style="margin:6px 0">${when} • ${o.mode === 'idcard' ? 'Aadhaar/ID card' : 'Document'} • ${o.colour === 'colour' ? 'Colour' : 'B&W'} • ${o.pages} page × ${o.copies} copy • ${esc(o.paper_size)} • ${o.sides === 'double' ? 'Dono side' : 'Ek side'}${o.page_range ? ' • Pages: ' + esc(o.page_range) : ''}</p>
        <p style="margin:4px 0"><b>${inr(o.amount)}</b>${o.customer_name ? ' • ' + esc(o.customer_name) : ''}${o.customer_mobile ? ' • 📱 ' + esc(o.customer_mobile) : ''}${o.note ? '<br>Note: ' + esc(o.note) : ''}</p>
        <div class="thumbs">${files}</div>
        ${nextBtn}
      </div>`;
    }).join('') + '<button class="btn btn-ghost btn-block" id="refreshOrders">🔄 Naye orders dekhein</button>';
    $('#refreshOrders').onclick = dashOrders;
    body.querySelectorAll('[data-act]').forEach((b) => b.onclick = async () => {
      b.disabled = true;
      try { await api('/api/shop/order/' + b.dataset.id + '/status', { method: 'POST', body: { status: b.dataset.act } }); dashOrders(); }
      catch (e) { alert(e.message); b.disabled = false; }
    });
  } catch (e) {
    if (/Login dobara/.test(e.message)) { localStorage.removeItem('ip_shop_token'); location.hash = '#login'; return route(); }
    body.innerHTML = errBox(e.message);
  }
}

async function dashSettings(shop) {
  const body = $('#dashBody');
  const { shop: s } = await api('/api/shop/settings');
  body.innerHTML = `<div class="card">
    <h3>Dukaan settings</h3>
    <label>Dukaan ka naam</label><input id="setName" value="${esc(s.name)}">
    <label>UPI ID (ek line mein ek, zyada se zyada 5)</label>
    <textarea id="setUpi" rows="3" placeholder="yourshop@okhdfcbank">${esc((s.upi_ids || []).join('\n'))}</textarea>
    <div class="row">
      <div><label>B&W rate (₹/page)</label><input id="setBw" type="number" min="0" step="0.5" value="${s.bw_rate}"></div>
      <div><label>Colour rate (₹/page)</label><input id="setColour" type="number" min="0" step="0.5" value="${s.colour_rate}"></div>
    </div>
    <label>Naya PIN (badalna ho tabhi bharein)</label><input id="setPin" type="password" inputmode="numeric" placeholder="Khaali chhodein to PIN wahi rahega">
    <div id="setMsg"></div>
    <button class="btn btn-primary btn-block" id="setSave">Settings save karein</button>
    <p class="muted">Customer link: <b>${esc(baseUrl() + '/?shop=' + s.code)}</b></p>
  </div>`;
  $('#setSave').onclick = async () => {
    try {
      const r = await api('/api/shop/settings', { method: 'POST', body: {
        name: $('#setName').value.trim(),
        upi_ids: $('#setUpi').value.split('\n').map((x) => x.trim()).filter(Boolean),
        bw_rate: Number($('#setBw').value), colour_rate: Number($('#setColour').value),
        new_pin: $('#setPin').value.trim() || undefined,
      } });
      localStorage.setItem('ip_shop', JSON.stringify(r.shop));
      $('#setMsg').innerHTML = '<div class="good">Settings save ho gayi.</div>';
    } catch (e) { $('#setMsg').innerHTML = errBox(e.message); }
  };
}

function dashPoster(shop) {
  const link = baseUrl() + '/?shop=' + shop.code;
  $('#dashBody').innerHTML = `
    <p class="muted">Ye poster print karke counter par lagayein. Customer QR scan karke seedha aapki dukaan ka print page kholega.</p>
    <div class="poster" id="posterBox">
      <h2 style="margin:4px 0">${esc(shop.name)}</h2>
      <p style="font-size:19px;font-weight:700;margin:6px 0">📱 QR Scan Karke Print Bhejein</p>
      <div class="qrbox" id="posterQr"></div>
      <p class="muted">Document bhejein • UPI payment karein • Counter se print lein</p>
      <p><b>Instant Print</b></p>
    </div>
    <button class="btn btn-primary btn-block" id="printPoster">🖨️ Poster print karein</button>
    <p class="muted">Customer link: ${esc(link)}</p>`;
  drawQr($('#posterQr'), link, 260);
  $('#printPoster').onclick = () => window.print();
}

/* ---------- Admin ---------- */
async function viewAdmin() {
  if (!localStorage.getItem('ip_admin_token')) {
    app.innerHTML = `<h2>Admin panel</h2><div class="card">
      <label>Admin PIN</label><input id="adPin" type="password" inputmode="numeric">
      <div id="adErr"></div>
      <button class="btn btn-primary btn-block" id="adBtn">Login karein</button></div>`;
    $('#adBtn').onclick = async () => {
      try {
        const r = await api('/api/admin/login', { method: 'POST', body: { pin: $('#adPin').value.trim() } });
        localStorage.setItem('ip_admin_token', r.token); viewAdmin();
      } catch (e) { $('#adErr').innerHTML = errBox(e.message); }
    };
    return;
  }
  app.innerHTML = '<h2>Admin panel</h2><div id="adBody"><p class="muted">Load ho raha hai…</p></div>';
  try {
    const { shops } = await api('/api/admin/shops');
    const section = (title, list) => `<h3>${title} (${list.length})</h3>` + (list.length ? list.map((s) => `
      <div class="order">
        <div class="order-head"><span><b>${esc(s.name)}</b> <span class="badge b-info">${esc(s.code)}</span></span>
        <span class="badge ${s.status === 'active' ? 'b-ok' : s.status === 'pending' ? 'b-pending' : 'b-bad'}">${esc(s.status)}</span></div>
        <p class="muted" style="margin:6px 0">${esc(s.owner_name || '')} • 📱 ${esc(s.mobile || '-')} • ${new Date(s.created_at).toLocaleDateString('en-IN')}${s.utr ? '<br>UTR: <b>' + esc(s.utr) + '</b> (₹149 payment check karein)' : ''}${s.fee_exempt ? '<br>Fee exempt (apni dukaan)' : ''}</p>
        ${s.status === 'pending' ? `<button class="btn btn-accent btn-small" data-code="${esc(s.code)}" data-status="active">✅ Approve karein</button>
          <button class="btn btn-ghost btn-small" data-code="${esc(s.code)}" data-status="rejected">Reject</button>` : ''}
        ${s.status === 'active' && s.code !== 'INSTANTPRINT' ? `<button class="btn btn-ghost btn-small" data-code="${esc(s.code)}" data-status="deactivated">Dukaan band karein</button>` : ''}
        ${s.status === 'deactivated' || s.status === 'rejected' ? `<button class="btn btn-ghost btn-small" data-code="${esc(s.code)}" data-status="active">Dobara activate karein</button>` : ''}
      </div>`).join('') : '<p class="muted">Koi nahi.</p>');
    $('#adBody').innerHTML =
      section('⏳ Approval pending dukaanen', shops.filter((s) => s.status === 'pending')) +
      section('✅ Active dukaanen', shops.filter((s) => s.status === 'active')) +
      section('Band / reject dukaanen', shops.filter((s) => s.status !== 'pending' && s.status !== 'active')) +
      '<button class="btn btn-ghost btn-block" id="adLogout">Admin logout</button>';
    $('#adLogout').onclick = () => { localStorage.removeItem('ip_admin_token'); viewAdmin(); };
    $('#adBody').querySelectorAll('[data-code]').forEach((b) => b.onclick = async () => {
      b.disabled = true;
      try { await api('/api/admin/shop/' + b.dataset.code + '/status', { method: 'POST', body: { status: b.dataset.status } }); viewAdmin(); }
      catch (e) { alert(e.message); b.disabled = false; }
    });
  } catch (e) {
    localStorage.removeItem('ip_admin_token');
    app.innerHTML = errBox(e.message) + '<p><a href="#admin" onclick="location.reload()">Dobara login karein</a></p>';
  }
}

/* ---------- Router ---------- */
function route() {
  const params = new URLSearchParams(location.search);
  const shopCode = params.get('shop');
  if (shopCode) return viewCustomer(shopCode.toUpperCase());
  const hash = location.hash.replace('#', '');
  if (location.pathname === '/admin' || hash === 'admin') return viewAdmin();
  if (hash === 'signup') return viewSignup();
  if (hash === 'login') return viewLogin();
  if (hash === 'dashboard') return viewDashboard();
  return viewLanding();
}
window.addEventListener('hashchange', route);
(async () => {
  try { CONFIG = await api('/api/config'); } catch (e) { /* default config */ }
  route();
})();
