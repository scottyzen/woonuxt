import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { computed, effectScope, nextTick, ref, shallowRef, watch } from 'vue';

const source = readFileSync(new URL('../woonuxt_base/app/plugins/payment-gateways/stripe.ts', import.meta.url), 'utf8');
const plugin = ts.transpileModule(source.replaceAll('import.meta.client', 'true'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext },
}).outputText;

function deferred() {
  let resolve;
  const promise = new Promise((done) => (resolve = done));
  return { promise, resolve };
}

function checkout(t, { fetchIntent, viewer = null, currency = 'EUR', total = '90.50' } = {}) {
  const cart = ref({ rawTotal: total });
  const isCartMutating = ref(false);
  const route = ref({ path: '/checkout' });
  const stripeGateway = { id: 'stripe' };
  const orderInput = ref({ paymentMethod: stripeGateway, metaData: [] });
  const intents = [];
  const confirmations = [];
  const makeIntent = (request, amount = Number(cart.value.rawTotal) * 100) => ({
    stripePaymentIntent: { clientSecret: `secret-${request}`, currency: currency.toLowerCase(), amount: Math.round(amount) },
  });
  const stripe = {
    confirmPayment: async (options) => {
      confirmations.push(options);
      return {
        paymentIntent: {
          id: 'pi_mock',
          status: 'succeeded',
          amount: Number(cart.value.rawTotal) * 100,
          currency: currency.toLowerCase(),
        },
      };
    },
  };
  let gateway;
  const exports = {};
  const scope = effectScope();
  t.after(() => scope.stop());
  scope.run(() =>
    runInNewContext(plugin, {
      exports,
      require: (id) => {
        if (id === '#gql/default') return { StripePaymentMethodEnum: { Payment: 'PAYMENT' } };
        if (id === '@stripe/stripe-js/pure') return { loadStripe: async () => stripe };
        if (id.endsWith('.vue')) return {};
        throw new Error(`Unexpected dependency: ${id}`);
      },
      defineNuxtPlugin: (setup) => setup(),
      useState: (_key, init) => shallowRef(init()),
      useRoute: () => route.value,
      useRuntimeConfig: () => ({ public: { STRIPE_PUBLISHABLE_KEY: 'mock', CURRENCY_CODE: currency } }),
      usePaymentGateways: () => ({ registerGateway: (plugin) => (gateway = plugin) }),
      useCart: () => ({ cart, paymentGateways: ref({ nodes: [stripeGateway] }), isCartMutating }),
      useAuth: () => ({ customer: ref(null), viewer: ref(viewer) }),
      useCheckout: () => ({ orderInput, checkoutError: ref(null), resolvePaymentMethodId: (method) => method?.id }),
      useWooGraphQL: () => ({
        getStripePaymentIntent: async () => {
          const index = intents.length + 1;
          intents.push(cart.value.rawTotal);
          return fetchIntent ? fetchIntent(index, makeIntent) : makeIntent(index);
        },
      }),
      computed,
      ref,
      shallowRef,
      watch,
      console,
      window: { location: { origin: 'https://store.example' } },
    }),
  );
  const secret = () => gateway.getComponentProps().clientSecret;
  const mount = (key = secret(), submit = async () => ({})) => {
    const elements = { submit };
    gateway.getComponentEvents().updateElement(elements, key);
    return elements;
  };
  return { gateway, cart, isCartMutating, intents, confirmations, secret, mount };
}

test('replaces a €90.50 PaymentIntent after the cart drops to €28 before confirming', async (t) => {
  const c = checkout(t);
  await c.gateway.onSelect();
  await setImmediate();
  const old = c.secret();
  c.mount(old);
  assert.equal(c.gateway.isReady(), true);

  c.isCartMutating.value = true;
  c.cart.value.rawTotal = '28.00';
  await nextTick();
  assert.equal(c.gateway.isReady(), false);
  assert.equal(c.secret(), undefined);
  c.isCartMutating.value = false;
  await setImmediate();

  assert.deepEqual(c.intents, ['90.50', '28.00']);
  assert.notEqual(c.secret(), old);
  c.mount(old);
  assert.equal(c.gateway.isReady(), false);
  const elements = c.mount();
  await c.gateway.processPayment();
  assert.equal(c.confirmations[0].clientSecret, c.secret());
  assert.equal(c.confirmations[0].elements, elements);
});

test('rejects a stale Stripe amount and ignores late replies from previous totals', async (t) => {
  const old = deferred();
  const c = checkout(t, { fetchIntent: (n, make) => (n === 1 ? old.promise : make(n, n === 2 ? 9050 : 2800)) });
  await setImmediate();
  c.cart.value.rawTotal = '28.00';
  await setImmediate();
  assert.equal(c.secret(), undefined);
  assert.equal(c.gateway.isReady(), false);
  assert.equal(c.confirmations.length, 0);

  await c.gateway.getPaymentOptions({ id: 'stripe' }).at(-1).onSelect();
  await setImmediate();
  assert.equal(c.secret(), 'secret-3');
  old.resolve({ stripePaymentIntent: { clientSecret: 'secret-1', amount: 9050, currency: 'eur' } });
  await setImmediate();
  assert.equal(c.secret(), 'secret-3');
});

test('does not confirm if the cart changes while the payment widget is submitting', async (t) => {
  const c = checkout(t);
  const submit = deferred();
  await setImmediate();
  c.mount(c.secret(), () => submit.promise);
  const payment = c.gateway.processPayment();
  await setImmediate();
  c.cart.value.rawTotal = '28.00';
  submit.resolve({});
  await assert.rejects(payment, /Your cart changed/);
  assert.equal(c.confirmations.length, 0);
});

test('saved cards reject stale server amounts and confirm a matching fresh intent', async (t) => {
  const c = checkout(t, {
    viewer: { stripeCustomerId: 'cus_mock', savedPaymentMethods: [{ token: 'pm_mock', customerId: 'cus_mock' }] },
    fetchIntent: (n, make) => make(n, n === 1 ? 9050 : 2800),
    total: '28.00',
  });
  await assert.rejects(c.gateway.processPayment(), /Your cart changed/);
  assert.equal(c.confirmations.length, 0);
  await c.gateway.processPayment();
  assert.equal(c.confirmations[0].confirmParams.payment_method, 'pm_mock');
});

test('uses WooCommerce Stripe charge precision rather than display precision', async (t) => {
  const isk = checkout(t, { currency: 'ISK', total: '28', fetchIntent: (n, make) => make(n, 2800) });
  const kwd = checkout(t, { currency: 'KWD', total: '1.234', fetchIntent: (n, make) => make(n, 1230) });
  await setImmediate();
  isk.mount();
  kwd.mount();
  assert.equal(isk.gateway.isReady(), true);
  assert.equal(kwd.gateway.isReady(), true);
});
