// Public, non-secret settings for the KBfit storefront.
// Change the price here AND in your Stripe Price object so they stay in sync.

export const CONFIG = Object.freeze({
  brand: 'KBfit',
  price: {
    display: '$9',
    amount: 9,
    currency: 'USD'
  },
  // WeChat Pay is collected into the owner's WeChat collection code and fulfilled manually.
  // Replace qrImage if the code changes. Set enabled:false to hide this payment option.
  wechatPay: {
    enabled: true,
    display: '¥39',
    amount: 39,
    currency: 'CNY',
    qrImage: 'img/wechat-pay-qr.webp?v=2',
    orderTtlDays: 7
  },
  limits: {
    freeBatch: 3,
    proBatch: 50,
    maxFileMB: 25,
    maxPixels: 60_000_000
  },
  target: {
    minKb: 2,
    maxKb: 10000,
    defaultKb: 200,
    bytesPerKb: 1000,
    presets: [20, 50, 100, 200, 500, 1000]
  },
  storage: {
    prefs: 'kbfit-prefs-v1',
    license: 'kbfit-license-v1',
    lang: 'kbfit-lang',
    wechatOrder: 'kbfit-wechat-order-v1'
  },
  // Automated mode uses /api/checkout (Stripe Checkout through server.mjs).
  // Optional fallback: a Stripe Payment Link or other checkout URL.
  // In that mode, issue keys manually with `npm run license:issue`.
  paymentLink: '',
  checkoutEndpoint: '/api/checkout',
  licenseEndpoint: '/api/license',
  // Support: when supportUrl is set it wins (handy before a domain email exists);
  // otherwise the email is used as a mailto: link. Keep site-config.json in sync —
  // tools/build-pages.mjs reads the same fields from there.
  supportEmail: 'hello@kbfit.app',
  supportUrl: 'https://github.com/xuer9239-maker/xuer9239-maker.github.io/issues',
  supportLabel: 'GitHub Issues'
});
