/**
 * An Ed25519 signing key, as the one-line private JWK a Worker keeps in a secret.
 *
 * Gates and agents sign with the same kind of key and name the secret
 * differently, so the name is the caller's to give, and there is no default: a
 * key printed under the other side's name is pasted under it.
 *
 * Only the private half is made. Whoever holds it derives the public half and
 * serves that at its JWKS route, so there is nothing else to copy anywhere.
 */
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

export const USAGE = `Usage: devkit-keygen --secret <NAME> [--kid <id>] [--write-env]

  --secret     the secret the key is for, such as A2A_SIGNING_KEY
  --kid        the key's id (defaults to "key-" followed by a random UUID)
  --write-env  fill the secret's empty line in .env; keep an existing value

Without --write-env, prints a new Ed25519 private key.`;

/** What a shell, a `.env` file and Wrangler all accept as a name. */
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * What a `kid` may hold. It is printed inside an unquoted `.env` value, where a
 * `#` starts a comment and cuts the key short, and quotes, spaces and `$` each
 * mean something to one parser or another.
 */
const KID = /^[A-Za-z0-9._-]+$/;

/**
 * What the command line asks for. An option it does not know is an error rather
 * than ignored: a mistyped `--kid` would otherwise print a key under an id
 * nobody chose.
 */
export function keygenOptions(args) {
  const { values } = parseArgs({
    args,
    options: {
      secret: { type: "string" },
      kid: { type: "string" },
      "write-env": { type: "boolean" },
      help: { type: "boolean", short: "h" }
    }
  });
  if (values.help) return { help: true };
  if (!values.secret) throw new Error("--secret is missing.");
  if (!SECRET_NAME.test(values.secret))
    throw new Error(
      `"${values.secret}" is not a secret's name: use letters, digits and _.`
    );
  if (values.kid !== undefined && !KID.test(values.kid))
    throw new Error(
      `"${values.kid}" is not a kid: use letters, digits, ".", "_" and "-".`
    );
  return {
    help: false,
    secret: values.secret,
    kid: values.kid ?? `key-${randomUUID()}`,
    writeEnv: values["write-env"] ?? false
  };
}

/**
 * A new private JWK. The `kid` is part of it because it goes in the header of
 * everything the key signs, and is what the other side caches and pins: a
 * replacement key needs a `kid` of its own.
 */
export function generateSigningKey(kid) {
  const { privateKey } = generateKeyPairSync("ed25519");
  return { ...privateKey.export({ format: "jwk" }), kid };
}
