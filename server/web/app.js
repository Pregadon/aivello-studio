// Вебзастосунок «Посла». Без збірки і без залежностей.
// Ключ людини (Ed25519) створюється в браузері як неекспортований і лежить в IndexedDB:
// сервер бачить лише публічний ключ і підписані документи.

const DOMAINS = {
  feed: 'Стрічка', inbox: 'Вхідні', meetings: 'Зустрічі', posts: 'Пости',
  replies: 'Відповіді', deals: 'Угоди', personal: 'Особисте', legal: 'Юридичне',
};
const LEVELS = ['Дивиться', 'Пропонує', 'Діє сам', 'Тільки людина'];

// ---------- ключ на пристрої ----------

function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('posol', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('device');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbDo(mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('device', mode);
    const req = fn(tx.objectStore('device'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const loadDevice = () => idbDo('readonly', (s) => s.get('me'));
const saveDevice = (d) => idbDo('readwrite', (s) => s.put(d, 'me'));
const forgetDevice = () => idbDo('readwrite', (s) => s.delete('me'));

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const utf8b64url = (text) => b64url(new TextEncoder().encode(text));

// Той самий стабільний JSON, що й у core/src/seal.ts.
function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

let device; // { id, name, privateKey, publicKey }

async function signHuman(payload) {
  const signedAt = new Date().toISOString();
  const bytes = new TextEncoder().encode(canonical({ payload, signer: 'human', signedAt }));
  const sig = await crypto.subtle.sign('Ed25519', device.privateKey, bytes);
  return { payload, signer: 'human', signedAt, sig: b64(sig) };
}
const command = (payload) => signHuman({ embassy: device.id, ...payload });

// ---------- API ----------

async function api(method, path, body, auth = false) {
  const headers = { 'content-type': 'application/json' };
  if (auth) headers.authorization = `Posol ${utf8b64url(JSON.stringify(await command({ op: 'read' })))}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Помилка ${res.status}`);
  return data;
}
const send = async (path, payload) => {
  const r = await api('POST', `/v1/embassies/${device.id}${path}`, await command(payload));
  if (r.embassy) state.embassy = r.embassy;
  return r;
};

// ---------- розмітка без innerHTML ----------

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const $ = (id) => document.getElementById(id);
const fmtTime = (iso) => new Date(iso).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const uah = (n) => `${Number(n).toLocaleString('uk-UA')} CHF`;

function banner(text, ok = false) {
  const b = $('banner');
  b.hidden = !text;
  b.textContent = text || '';
  b.className = ok ? 'banner ok' : 'banner';
  if (text) setTimeout(() => { if (b.textContent === text) b.hidden = true; }, 6000);
}

// Кнопка, що блокується на час дії й показує помилку.
function act(label, fn, cls = 'btn') {
  const b = h('button', { class: cls, type: 'button' }, label);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await fn(); render(); } catch (e) { banner(e.message); } finally { b.disabled = false; }
  });
  return b;
}
function form(fields, submitLabel, onSubmit, cls = 'btn p') {
  const f = h('form', {}, ...fields, h('button', { class: cls, type: 'submit' }, submitLabel));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(f))); render(); } catch (e) { banner(e.message); } finally { btn.disabled = false; }
  });
  return f;
}
const field = (label, name, attrs = {}) => h('label', {}, label, attrs.textarea
  ? h('textarea', { name, ...attrs, textarea: undefined })
  : h('input', { name, ...attrs }));

// ---------- стан і екрани ----------

const state = { tab: 'home', embassy: null, journal: [], catalog: null, query: '' };

// Фонове оновлення не перемальовує екран, поки людина щось вводить, і коли нічого не змінилось.
let lastSnapshot = '';
const typing = () => document.activeElement?.matches?.('input,textarea,select');
async function refresh(background = false) {
  if (!device) return;
  try {
    const [{ embassy }, { entries }] = await Promise.all([
      api('GET', `/v1/embassies/${device.id}`, null, true),
      api('GET', `/v1/embassies/${device.id}/journal`, null, true),
    ]);
    const snapshot = JSON.stringify([embassy, entries.length]);
    if (background && (snapshot === lastSnapshot || typing())) return;
    lastSnapshot = snapshot;
    state.embassy = embassy;
    state.journal = entries;
    render();
  } catch (e) {
    banner(e.message);
  }
}

function render() {
  const main = $('main');
  main.replaceChildren();
  if (!device || !state.embassy) {
    $('tabs').hidden = true;
    $('quiet').hidden = true;
    $('status-text').textContent = 'не підключено';
    main.append(...(device ? [h('p', { class: 'empty' }, 'Завантаження…')] : onboarding()));
    return;
  }
  const e = state.embassy;
  $('tabs').hidden = false;
  $('quiet').hidden = false;
  $('app').classList.toggle('quiet', e.quiet);
  $('status-text').textContent = e.quiet ? 'тиша: посол лише дивиться' : `посол ${e.name} на зв’язку`;
  $('quiet').textContent = e.quiet ? 'Вимкнути тишу' : 'Тиша';
  for (const b of $('tabs').querySelectorAll('button')) {
    if (b.dataset.tab === state.tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  main.append(...SCREENS[state.tab](e));
}

function onboarding() {
  const supported = !!crypto?.subtle;
  return [
    h('h2', {}, 'Відкрий посольство'),
    h('p', { class: 'sub' }, 'Твій посол веде акаунт за мандатом і домовляється з послами інших людей. Важливі рішення лишаються за тобою.'),
    supported ? form([
      field('Ім’я', 'name', { required: true, maxlength: 80, placeholder: 'Олена' }),
      field('Адреса посольства (a-z, 0-9, «-»)', 'id', { required: true, pattern: '[a-z0-9\\-]{3,32}', placeholder: 'olena' }),
    ], 'Створити ключ і посольство', async ({ name, id }) => {
      let keys;
      try {
        keys = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
      } catch {
        throw new Error('Цей браузер не вміє Ed25519. Онови його або відкрий у свіжому Chrome, Safari чи Firefox.');
      }
      const pub = b64url(await crypto.subtle.exportKey('raw', keys.publicKey));
      device = { id, name, privateKey: keys.privateKey, publicKey: keys.publicKey };
      try {
        await api('POST', '/v1/embassies', await signHuman({ embassy: id, op: 'register', name, humanPublicKey: pub }));
      } catch (err) {
        device = undefined;
        throw err;
      }
      await saveDevice(device);
      await refresh();
    }) : h('p', { class: 'empty' }, 'Браузер не підтримує WebCrypto.'),
  ];
}

const SCREENS = {
  home(e) {
    const out = [h('h2', {}, 'Депеша'), h('div', { class: 'card' }, ...e.dispatch.map((l) => h('p', {}, l)))];
    out.push(h('span', { class: 'label' }, 'Чекають на тебе'));
    if (e.proposals.length === 0) out.push(h('p', { class: 'empty' }, 'Нових рішень немає.'));
    for (const p of e.proposals) {
      out.push(h('div', { class: 'card human' },
        h('div', { class: 'row' }, h('span', { class: 'tag h' }, DOMAINS[p.domain] ?? p.domain), h('span', { class: 'time' }, fmtTime(p.createdAt))),
        h('p', {}, p.summary),
        h('div', { class: 'actions' },
          act('Погодити', () => send('/decisions', { proposal: p.id, approve: true }), 'btn h'),
          act('Відхилити', () => send('/decisions', { proposal: p.id, approve: false })),
        ),
      ));
    }
    return out;
  },

  market() {
    const out = [h('h2', {}, 'Ринок'), h('p', { class: 'sub' }, 'Знайди річ, задай межу ціни, і посол поторгується сам.')];
    out.push(form([field('Що шукаєш', 'q', { value: state.query, placeholder: 'велосипед, рюкзак…' })], 'Шукати', async ({ q }) => {
      state.query = q;
      state.catalog = (await api('GET', `/v1/catalog?q=${encodeURIComponent(q)}`)).results;
    }, 'btn'));
    if (state.catalog && state.catalog.length === 0) out.push(h('p', { class: 'empty' }, 'Нічого не знайшлося.'));
    for (const r of state.catalog ?? []) {
      const own = r.embassy === device.id;
      out.push(h('div', { class: 'card' },
        h('div', { class: 'row' }, h('b', {}, r.product.title), h('span', { class: 'price' }, chf(r.product.priceCHF))),
        h('p', { class: 'why' }, `${r.shop} · ${r.product.description}`),
        own ? h('p', { class: 'why' }, 'Це твій товар.') : form([
          h('div', { class: 'two' },
            field('Почати з, CHF', 'target', { type: 'number', min: 1, required: true, value: Math.round(r.product.priceCHF * 0.85) }),
            field('Не більше, CHF', 'limit', { type: 'number', min: 1, required: true, value: r.product.priceCHF }),
          ),
        ], 'Доручити покупку', async ({ target, limit }) => {
          const goal = { role: 'buyer', item: r.product.title, targetCHF: Number(target), limitCHF: Number(limit) };
          if (goal.targetCHF > goal.limitCHF) throw new Error('Стартова ціна більша за межу');
          await send('/buy', { goal, seller: r.embassy });
          banner('Посол почав торг. Результат з’явиться в депеші й журналі.', true);
          await refresh();
        }),
      ));
    }
    return out;
  },

  shop(e) {
    const s = e.shop;
    const out = [h('h2', {}, 'Магазин')];
    const statusText = { inactive: 'вимкнений', draft: 'чернетка', published: 'опублікований' }[s.status] ?? s.status;
    out.push(h('div', { class: 'row' }, h('span', { class: s.status === 'published' ? 'tag' : 'tag h' }, statusText),
      s.feePaid ? h('span', { class: 'time' }, 'публікацію оплачено') : null));
    if (s.status === 'inactive') {
      out.push(h('p', { class: 'sub' }, 'Магазин уже встановлений. Активуй, заповни і опублікуй за разові CHF 5.'));
      out.push(act('Активувати магазин', () => send('/shop', { op: 'activate' }), 'btn p'));
      return out;
    }
    out.push(h('span', { class: 'label' }, 'Профіль'));
    out.push(form([
      field('Назва', 'name', { required: true, value: s.profile?.name ?? '' }),
      field('Опис', 'description', { required: true, textarea: true, value: s.profile?.description ?? '' }),
      field('Місто', 'city', { value: s.profile?.city ?? '' }),
    ], 'Зберегти профіль', async ({ name, description, city }) => {
      await send('/shop', { op: 'profile', profile: { name, description, city: city || undefined } });
      banner('Профіль збережено', true);
    }, 'btn'));
    // textarea не бере value як атрибут
    const ta = out.at(-1).querySelector('textarea');
    if (ta) ta.value = s.profile?.description ?? '';

    out.push(h('span', { class: 'label' }, 'Товари'));
    for (const p of s.products) {
      out.push(h('div', { class: 'card' },
        h('div', { class: 'row' }, h('b', {}, p.title), h('span', { class: 'price' }, chf(p.priceCHF))),
        h('p', { class: 'why' }, `${p.description} · в наявності: ${p.stock}`),
        h('div', { class: 'actions' }, act('Прибрати', () => send('/shop', { op: 'remove', productId: p.id }))),
      ));
    }
    out.push(form([
      field('Назва товару', 'title', { required: true }),
      field('Опис', 'description', { required: true }),
      h('div', { class: 'two' },
        field('Ціна, CHF', 'price', { type: 'number', min: 1, required: true }),
        field('Мінімум для торгу', 'min', { type: 'number', min: 1, placeholder: 'без торгу' }),
      ),
      field('Кількість', 'stock', { type: 'number', min: 1, value: 1, required: true }),
    ], 'Додати товар', async (v) => {
      const product = { title: v.title, description: v.description, priceCHF: Number(v.price), stock: Number(v.stock) };
      if (v.min) product.minPriceCHF = Number(v.min);
      await send('/shop', { op: 'add', product });
    }, 'btn'));

    if (s.missing?.length) out.push(h('p', { class: 'why' }, `Щоб опублікувати, бракує: ${s.missing.join(', ')}`));
    if (s.status === 'published') {
      out.push(act('Зняти з публікації', () => send('/shop', { op: 'unpublish' })));
    } else if (s.feePaid) {
      out.push(act('Опублікувати', () => send('/shop', { op: 'publish' }), 'btn p'));
    } else {
      out.push(act('Опублікувати за CHF 5', async () => {
        const back = `${location.origin}/`;
        const r = await send('/shop/checkout', { op: 'checkout', successUrl: `${back}?paid=1`, cancelUrl: `${back}?paid=0` });
        if (r.checkoutUrl) location.href = r.checkoutUrl;
        else banner('Магазин опубліковано', true);
      }, 'btn p'));
    }
    return out;
  },

  mandate(e) {
    const out = [h('h2', {}, 'Мандат'), h('p', { class: 'sub' }, 'Що посол може робити сам. Кожна зміна підписується твоїм ключем.')];
    for (const [domain, rule] of Object.entries(e.mandate)) {
      const select = h('select', { disabled: rule.locked, 'aria-label': DOMAINS[domain] },
        ...LEVELS.map((name, i) => h('option', { value: i, selected: rule.level === i }, name)));
      select.addEventListener('change', async () => {
        select.disabled = true;
        try {
          await send('/mandate', { domain, rule: { ...rule, level: Number(select.value) } });
          banner(`${DOMAINS[domain]}: ${LEVELS[select.value]}`, true);
        } catch (err) { banner(err.message); }
        render();
      });
      const extra = [
        rule.maxAmountCHF !== undefined ? `ліміт ${chf(rule.maxAmountCHF)}` : null,
        rule.trustedOnly ? 'лише коло довіри' : null,
        rule.locked ? 'закріплено платформою' : null,
      ].filter(Boolean).join(' · ');
      out.push(h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', {}, DOMAINS[domain] ?? domain), select), extra ? h('p', { class: 'why' }, extra) : null));
    }
    out.push(h('span', { class: 'label' }, 'Пристрій'));
    out.push(h('p', { class: 'why' }, `Посольство «${device.id}». Якщо забути ключ, доступ до посольства з цього браузера зникне назавжди.`));
    out.push(act('Забути ключ на цьому пристрої', async () => {
      if (!confirm('Ключ неможливо відновити. Точно забути?')) return;
      await forgetDevice();
      device = undefined;
      state.embassy = null;
    }));
    return out;
  },

  journal() {
    const out = [h('h2', {}, 'Журнал'), h('p', { class: 'sub' }, 'Усе, що зробив посол і ти. Записи не стираються.')];
    if (state.journal.length === 0) out.push(h('p', { class: 'empty' }, 'Поки порожньо.'));
    const list = h('div', { class: 'list' });
    for (const j of [...state.journal].reverse().slice(0, 200)) {
      list.append(h('div', { class: `entry ${j.actor === 'human' ? 'human' : j.kind}` },
        h('div', { class: 'row' }, h('span', {}, j.summary), h('span', { class: 'time' }, fmtTime(j.at))),
        j.reason ? h('div', { class: 'why' }, j.reason) : null,
      ));
    }
    out.push(list);
    return out;
  },
};

// ---------- запуск ----------

$('tabs').addEventListener('click', (ev) => {
  const tab = ev.target.closest('button')?.dataset.tab;
  if (tab) { state.tab = tab; render(); }
});
$('quiet').addEventListener('click', async () => {
  try { await send('/quiet', { quiet: !state.embassy.quiet }); render(); } catch (e) { banner(e.message); }
});

const params = new URLSearchParams(location.search);
if (params.has('paid')) {
  banner(params.get('paid') === '1' ? 'Оплату прийнято. Магазин опублікується за кілька секунд.' : 'Оплату скасовано.', params.get('paid') === '1');
  state.tab = 'shop';
  history.replaceState(null, '', '/');
}

device = await loadDevice().catch(() => undefined);
render();
await refresh();
setInterval(() => { if (device && document.visibilityState === 'visible') refresh(true); }, 10_000);
