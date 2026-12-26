#!/usr/bin/env node
/**
 * Print a new Ed25519 signing key for a gate or an agent.
 *
 * What the key holds, and why the secret's name has no default, live in
 * `lib/keygen.mjs`, which this prints the result of. It reads nothing of the
 * repository it runs in, so it runs from anywhere.
 *
 * ```sh
 * npm run keygen -- --kid my-key-2
 * ```
 */
import { generateSigningKey, keygenOptions, USAGE } from "./lib/keygen.mjs";

let options;
try {
  options = keygenOptions(process.argv.slice(2));
} catch (error) {
  console.error(`✗ ${error.message}\n\n${USAGE}`);
  process.exit(1);
}

if (options.help) {
  console.log(USAGE);
  process.exit(0);
}

const { secret, kid } = options;
console.log(`
A new Ed25519 signing key (kid: ${kid})

Add this line to .env. It is the private half: never commit it.

${secret}=${JSON.stringify(generateSigningKey(kid))}

To deploy it, push the whole file or only this secret:

  npx wrangler deploy --secrets-file .env
  npx wrangler secret put ${secret}

The public half is not configured anywhere: the Worker derives it from this key
and serves it at its JWKS route.
`);
