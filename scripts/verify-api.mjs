#!/usr/bin/env node
/**
 * Read-mostly live contract check for the Luqma Owner dashboard.
 *
 * The API host is not reachable from every environment (the build sandbox
 * refuses the TLS handshake), so this script is the way to re-run the check
 * wherever it *is* reachable — e.g. your laptop or CI:
 *
 *   LUQMA_TOKEN='<Owner bearer token>' npm run verify:api
 *
 * Optional: LUQMA_API_BASE_URL (defaults to https://luqma-api.runasp.net),
 * LUQMA_STORE_ID (otherwise read from the token/orders), LUQMA_CUSTOMER_ID.
 *
 * It never prints tokens, emails, or full customer records; it only reports
 * the shape of each response and whether the dashboard can consume it.
 */

const BASE = (process.env.LUQMA_API_BASE_URL || 'https://luqma-api.runasp.net').replace(/\/+$/, '');
const TOKEN = (process.env.LUQMA_TOKEN || '').trim();

if (!TOKEN) {
  console.error('Missing LUQMA_TOKEN (an Owner access token).');
  process.exit(2);
}

const results = [];
function ok(name, detail) {
  results.push({ name, status: 'PASS', detail });
}
function warn(name, detail) {
  results.push({ name, status: 'WARN', detail });
}
function fail(name, detail) {
  results.push({ name, status: 'FAIL', detail });
}

function uuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-7][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
}

async function call(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${BASE}${path}`, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${TOKEN}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text.trim() ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: response.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

function envelope(json) {
  return json && typeof json === 'object' && typeof json.isSucceeded === 'boolean';
}

function itemsOf(json) {
  const data = json?.data;
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.orders)) return data.orders;
  return null;
}

async function main() {
  console.log(`Checking ${BASE}\n`);

  // 1) GetProfile — the dashboard's Owner gate depends on this shape.
  const profile = await call('/api/Account/GetProfile');
  if (profile.status === 200 && envelope(profile.json) && profile.json.isSucceeded) {
    const data = profile.json.data || {};
    const fields = Object.keys(data);
    if (data.role === 'Owner') ok('GET /Account/GetProfile', `role=Owner, fields: ${fields.join(', ')}`);
    else fail('GET /Account/GetProfile', `role is "${data.role}" — the dashboard only accepts Owner`);
    const phoneConfirmedFields = fields.filter((key) => /phone.*confirm/i.test(key));
    if (phoneConfirmedFields.length) {
      ok('Phone verification field on profile', `present: ${phoneConfirmedFields.join(', ')}`);
    } else {
      warn(
        'Phone verification field on profile',
        'not published — the profile shows "no status" and no confirm action until it is added',
      );
    }
  } else {
    fail('GET /Account/GetProfile', `HTTP ${profile.status}${profile.json?.message ? ` — ${profile.json.message}` : ''}`);
  }

  // 2) Orders — the store scope and the customer list both come from here.
  const orders = await call('/api/Order/GetAll?pageNumber=1&pageSize=50');
  let storeId = (process.env.LUQMA_STORE_ID || '').trim();
  let firstOrder = null;
  if (orders.status === 200 && envelope(orders.json) && orders.json.isSucceeded) {
    const items = itemsOf(orders.json) || [];
    firstOrder = items[0] || null;
    const stores = [...new Set(items.map((item) => item.storeId).filter(uuid))];
    if (!storeId && stores.length === 1) storeId = stores[0];
    ok('GET /Order/GetAll', `${items.length} orders${stores.length ? `, stores: ${stores.join(', ')}` : ''}`);
    if (stores.length > 1) warn('GET /Order/GetAll', 'more than one storeId returned for an Owner token');
    if (firstOrder) {
      const keys = Object.keys(firstOrder);
      const contact = ['customerName', 'userName', 'customerPhone', 'phoneNumber'].filter((k) => k in firstOrder);
      ok('OrderDto keys', keys.join(', '));
      if (contact.length) ok('Contact fields on OrderDto', contact.join(', '));
      else warn('Contact fields on OrderDto', 'none — names/phones rely on GetUserById only');
    }
  } else {
    fail('GET /Order/GetAll', `HTTP ${orders.status}${orders.json?.message ? ` — ${orders.json.message}` : ''}`);
  }

  // 3) GetUserById — name + phone for one of this store's customers.
  const customerId =
    (process.env.LUQMA_CUSTOMER_ID || '').trim() ||
    (firstOrder && (uuid(firstOrder.userId) ? firstOrder.userId : ''));
  if (customerId) {
    const user = await call(`/api/Account/GetUserById/${customerId}`);
    if (user.status === 200 && envelope(user.json) && user.json.isSucceeded) {
      const data = user.json.data || {};
      if (data.id && data.id.toLowerCase() === customerId.toLowerCase()) {
        ok('GET /Account/GetUserById', `fields: ${Object.keys(data).join(', ')}`);
        if (typeof data.email === 'string' && data.email) {
          warn(
            'Customer privacy on GetUserById',
            'the API returns the customer email to the store; the dashboard drops it before the UI',
          );
        }
      } else {
        fail('GET /Account/GetUserById', 'returned a different user id');
      }
    } else {
      fail('GET /Account/GetUserById', `HTTP ${user.status}${user.json?.message ? ` — ${user.json.message}` : ''}`);
    }
  } else {
    warn('GET /Account/GetUserById', 'no customer id available to probe (set LUQMA_CUSTOMER_ID)');
  }

  // 4) ConfirmPhoneNumber — writes real state, so it is opt-in only.
  if (customerId && process.env.LUQMA_CONFIRM_PHONE === '1') {
    const confirmed = await call(`/api/Account/ConfirmPhoneNumber/${customerId}`, { method: 'POST' });
    if (confirmed.status === 200 && (!envelope(confirmed.json) || confirmed.json.isSucceeded)) {
      ok('POST /Account/ConfirmPhoneNumber', 'accepted');
    } else {
      fail(
        'POST /Account/ConfirmPhoneNumber',
        `HTTP ${confirmed.status}${confirmed.json?.message ? ` — ${confirmed.json.message}` : ''}`,
      );
    }
  } else {
    warn(
      'POST /Account/ConfirmPhoneNumber',
      'skipped (set LUQMA_CONFIRM_PHONE=1 to actually confirm a phone number)',
    );
  }

  // 5) Offers — list, single read, and the fields the UI renders.
  const offers = await call('/api/Offer/GetAll?pageNumber=1&pageSize=50');
  let offerList = [];
  if (offers.status === 200 && envelope(offers.json) && offers.json.isSucceeded) {
    offerList = itemsOf(offers.json) || [];
    ok('GET /Offer/GetAll', `${offerList.length} offers`);
    if (offerList[0]) {
      const keys = Object.keys(offerList[0]);
      ok('OfferDto keys', keys.join(', '));
      if (offerList.some((offer) => 'code' in offer)) ok('Offer promo code', 'published on the list');
      else warn('Offer promo code', 'not returned by GetAll — the code is saved but cannot be shown');
    }
    const foreign = offerList.filter((offer) => storeId && uuid(offer.storeId) && offer.storeId !== storeId);
    if (foreign.length) fail('Offer store scoping', `${foreign.length} offers belong to another store`);
  } else {
    fail('GET /Offer/GetAll', `HTTP ${offers.status}${offers.json?.message ? ` — ${offers.json.message}` : ''}`);
  }
  if (offerList[0]?.id) {
    const one = await call(`/api/Offer/GetById/${offerList[0].id}`);
    if (one.status === 200 && envelope(one.json) && one.json.isSucceeded && one.json.data?.id) {
      ok('GET /Offer/GetById', 'returns the offer');
    } else {
      fail('GET /Offer/GetById', `HTTP ${one.status}${one.json?.message ? ` — ${one.json.message}` : ''}`);
    }
  }

  // 6) UpdateStatus is a write — only its contract is reported here.
  warn('PUT /Order/UpdateStatus/{id}', 'write operation — exercised by the dashboard, not by this probe');

  console.log('');
  let failed = 0;
  for (const result of results) {
    if (result.status === 'FAIL') failed += 1;
    console.log(`${result.status === 'PASS' ? '✓' : result.status === 'WARN' ? '!' : '✗'} ${result.name}\n    ${result.detail}`);
  }
  console.log(`\n${results.length - failed}/${results.length} checks passed, ${failed} failed.`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('Probe crashed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
