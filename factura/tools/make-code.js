// Generates a Pro activation code and its SHA-256 hash.
// Usage: node tools/make-code.js [count]
// Give the CODE to the customer, put the HASH into config.js → proCodeHashes.
const crypto = require('node:crypto');
const n = Math.max(1, parseInt(process.argv[2] || '1', 10));
for (let i = 0; i < n; i++) {
  const raw = crypto.randomBytes(9).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, 'X');
  const code = `FL-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  const hash = crypto.createHash('sha256').update(code).digest('hex');
  console.log(`${code}\t${hash}`);
}
