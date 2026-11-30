// Product settings. Edit these before deploying.
window.FACTURA_CONFIG = {
  productName: 'Factura Léman',
  siteUrl: 'https://factura-leman.ch',
  // Stripe Payment Link for "Pro" (create it in Stripe Dashboard → Payment Links). Leave '' to hide the button.
  proPaymentLink: '',
  proPriceLabel: 'CHF 39 / an',
  // SHA-256 hashes of valid Pro codes. Generate with: node tools/make-code.js
  proCodeHashes: [],
  supportEmail: 'hello@factura-leman.ch'
};
