import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {ensureCanadianCart} from '../server/utils/woocommerceSession.mjs';
import {isForeignCurrencyTotal} from '../shared/utils/cartCurrency.mjs';
import {isHtmlContentType, isPageRequestPath} from '../shared/utils/htmlCacheControl.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const addResult = (total) => ({body: {data: {addToCart: {cart: {total}}}}, sessionToken: 't1', sessionWasReset: false});

test('only totals clearly in another currency count as foreign', () => {
  for (const total of ['US$59.94', '59.94 USD', '&euro;51.20', '€51.20', '£20.00', '$300.00&nbsp;MXN'])
    assert.equal(isForeignCurrencyTotal(total), true, total);
  // Unmarked or empty must never block checkout.
  for (const total of ['$21.99&nbsp;CAD', 'CA$21.99', '$21.99', '&#36;21.99', '', null, undefined])
    assert.equal(isForeignCurrencyTotal(total), false, String(total));
});

test('a guest cart priced in USD is moved to Canada and re-read on the newest token', async () => {
  const calls = [];
  const reads = [{customer: {shipping: {postcode: null}}}, {cart: {total: '$21.99&nbsp;CAD'}}];
  const result = await ensureCanadianCart({
    result: addResult('US$59.94'),
    sessionToken: 't1',
    isForeignCurrencyTotal,
    readCart: async (token) => (calls.push(['read', token]), {body: {data: reads.shift()}, issuedToken: null}),
    setCanada: async (token) => (calls.push(['set', token]), {body: {data: {}}, issuedToken: 't2'}),
  });
  assert.equal(result.body.data.addToCart.cart.total, '$21.99&nbsp;CAD');
  assert.equal(result.sessionToken, 't2');
  assert.deepEqual(calls, [
    ['read', 't1'],
    ['set', 't1'],
    ['read', 't2'],
  ]);
});

test('CAD carts make no extra calls, saved addresses are kept, and failures keep the added item', async () => {
  const never = async () => assert.fail('must not be called');
  const cad = addResult('$21.99&nbsp;CAD');
  assert.equal(await ensureCanadianCart({result: cad, sessionToken: 't1', isForeignCurrencyTotal, readCart: never, setCanada: never}), cad);

  const usd = addResult('US$59.94');
  const readSavedAddress = async () => ({body: {data: {customer: {shipping: {postcode: '10001'}}}}, issuedToken: null});
  assert.equal(await ensureCanadianCart({result: usd, sessionToken: 't1', isForeignCurrencyTotal, readCart: readSavedAddress, setCanada: never}), usd);

  const broken = async () => {
    throw new Error('timeout');
  };
  assert.equal(await ensureCanadianCart({result: usd, sessionToken: 't1', isForeignCurrencyTotal, readCart: broken, setCanada: never}), usd);
});

test('page HTML is matched for revalidation; assets and API routes are not', () => {
  for (const p of ['/', '/product/x', '/product/x?y=1', '/apiary']) assert.equal(isPageRequestPath(p), true, p);
  for (const p of ['/_nuxt/entry.js', '/api/add-to-cart', '/api/x?y=1']) assert.equal(isPageRequestPath(p), false, p);
  assert.equal(isHtmlContentType('text/html;charset=utf-8'), true);
  assert.equal(isHtmlContentType('application/json'), false);
});

test('old-build pages are never served first, and foreign carts are stopped before the charge', async () => {
  const config = await readFile(path.join(root, 'nuxt.config.ts'), 'utf8');
  assert.match(config, /integrity: BUILD_ID, swr: false/);
  const checkout = await readFile(path.join(root, 'pages/checkout/index.vue'), 'utf8');
  assert.ok(checkout.indexOf('isForeignCurrencyTotal(cart.value?.total)') < checkout.indexOf('helcimCardRef.value.processPayment()'));
});

test('when the add already saved Canada, one re-read is enough', async () => {
  let reads = 0;
  const result = await ensureCanadianCart({
    result: addResult('US$59.94'),
    sessionToken: 't1',
    canadaAlreadySet: true,
    isForeignCurrencyTotal,
    readCart: async () => (reads++, {body: {data: {cart: {total: '$21.99&nbsp;CAD'}}}, issuedToken: null}),
    setCanada: async () => assert.fail('must not be called'),
  });
  assert.equal(result.body.data.addToCart.cart.total, '$21.99&nbsp;CAD');
  assert.equal(reads, 1);
});
