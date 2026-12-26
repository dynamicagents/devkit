/**
 * The key generator: what it accepts, and that what it prints is a key.
 *
 * The bin is run as a process, because its output is what somebody pastes into
 * a secret, and a line that does not parse is found out only after a deploy.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { generateSigningKey, keygenOptions } from "../src/lib/keygen.mjs";

const BIN = fileURLToPath(new URL("../src/keygen.mjs", import.meta.url));
const run = (...args) =>
  spawnSync(process.execPath, [BIN, ...args], { encoding: "utf8" });

describe("a signing key", () => {
  it("is a private Ed25519 JWK carrying its kid", () => {
    const jwk = generateSigningKey("gate-2");

    assert.deepEqual(Object.keys(jwk).sort(), ["crv", "d", "kid", "kty", "x"]);
    assert.equal(jwk.kty, "OKP");
    assert.equal(jwk.crv, "Ed25519");
    assert.equal(jwk.kid, "gate-2");
  });

  it("signs what its own public half verifies", () => {
    const { x, crv, kty, ...rest } = generateSigningKey("k");
    const message = Buffer.from("a message");
    const signature = sign(
      null,
      message,
      createPrivateKey({ key: { x, crv, kty, ...rest }, format: "jwk" })
    );

    const publicHalf = createPublicKey({ key: { x, crv, kty }, format: "jwk" });
    assert.equal(verify(null, message, publicHalf, signature), true);
  });

  it("is new every time", () => {
    assert.notEqual(generateSigningKey("k").d, generateSigningKey("k").d);
  });
});

describe("what it is asked for", () => {
  it("takes the secret's name and the kid", () => {
    assert.deepEqual(
      keygenOptions(["--secret", "GATE_JWT_PRIVATE_KEY", "--kid", "gw-3"]),
      { help: false, secret: "GATE_JWT_PRIVATE_KEY", kid: "gw-3" }
    );
  });

  it("dates the kid when none is given", () => {
    const { kid } = keygenOptions(
      ["--secret", "A2A_SIGNING_KEY"],
      new Date("2030-04-05T23:00:00Z")
    );

    assert.equal(kid, "key-2030-04-05");
  });

  it("lets a later --kid win, so a script's own can be overridden", () => {
    const { kid } = keygenOptions(["--secret", "S", "--kid=a", "--kid=b"]);

    assert.equal(kid, "b");
  });

  for (const [what, args, message] of [
    ["no secret", ["--kid", "k"], /--secret is missing/],
    ["a name no shell takes", ["--secret", "MY-KEY"], /not a secret's name/],
    ["an empty kid", ["--secret", "S", "--kid="], /not a kid/],
    ["a kid .env would cut short", ["--secret", "S", "--kid=k#2"], /not a kid/],
    ["an option it does not know", ["--secret", "S", "--kidd", "k"], /--kidd/]
  ])
    it(`refuses ${what}`, () => {
      assert.throws(() => keygenOptions(args), message);
    });
});

describe("devkit-keygen", () => {
  it("prints one line that is the secret and its key", () => {
    const { status, stdout } = run("--secret", "MY_KEY", "--kid", "k-1");

    assert.equal(status, 0);
    const lines = stdout.split("\n").filter((l) => l.startsWith("MY_KEY="));
    assert.equal(lines.length, 1);
    // Read back as `.env` is, which is where the line is pasted.
    assert.equal(JSON.parse(parseEnv(lines[0]).MY_KEY).kid, "k-1");
    assert.match(stdout, /wrangler secret put MY_KEY/);
  });

  it("prints no key when it only explains itself, or refuses", () => {
    for (const [args, status] of [
      [["--help"], 0],
      [[], 1],
      [["--secret", "S", "--nope"], 1]
    ]) {
      const result = run(...args);

      assert.equal(result.status, status);
      assert.match(result.stdout + result.stderr, /Usage: devkit-keygen/);
      assert.doesNotMatch(result.stdout + result.stderr, /"d":/);
    }
  });
});
