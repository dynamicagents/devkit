/**
 * The key generator: what it accepts, and that what it prints is a key.
 *
 * The bin is run as a process, because its output is what somebody pastes into
 * a secret, and a line that does not parse is found out only after a deploy.
 */
import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { generateSigningKey, keygenOptions } from "../src/lib/keygen.mjs";
import { repositories } from "./helpers.mjs";

const BIN = fileURLToPath(new URL("../src/keygen.mjs", import.meta.url));
const runIn = (cwd, ...args) =>
  spawnSync(process.execPath, [BIN, ...args], { cwd, encoding: "utf8" });
const run = (...args) => runIn(undefined, ...args);
const { repo, clean } = repositories();
afterEach(clean);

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
      keygenOptions([
        "--secret",
        "GATE_JWT_PRIVATE_KEY",
        "--kid",
        "gw-3",
        "--write-env"
      ]),
      {
        help: false,
        secret: "GATE_JWT_PRIVATE_KEY",
        kid: "gw-3",
        writeEnv: true
      }
    );
  });

  it("chooses a fresh kid even for two immediate calls", () => {
    const args = ["--secret", "A2A_SIGNING_KEY"];
    const first = keygenOptions(args);
    const second = keygenOptions(args);
    assert.match(first.kid, /^key-[a-f0-9-]{36}$/);
    assert.notEqual(first.kid, second.kid);
    assert.equal(first.writeEnv, false);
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

describe("devkit-keygen --write-env", () => {
  const fill = (cwd, secret = "MY_KEY") =>
    runIn(cwd, "--secret", secret, "--write-env");

  it("fills only the named line, preserves the rest of the file, and reports no private key", () => {
    const before =
      '\uFEFF# Keys\r\n  export MY_KEY = ""  # primary\r\nOTHER_KEY=\r\nNAME=one';
    const cwd = repo({ ".env": before });
    const result = fill(cwd);
    assert.equal(result.status, 0, result.stderr);
    const after = readFileSync(path.join(cwd, ".env"), "utf8");
    const key = parseEnv(after.slice(1)).MY_KEY;
    assert.equal(JSON.parse(key).crv, "Ed25519");
    assert.ok(
      after === before.replace('""', key),
      "only the empty value changes"
    );
    assert.match(result.stdout, /Wrote MY_KEY to .env/);
    assert.doesNotMatch(result.stdout + result.stderr, /"d":/);

    assert.equal(fill(cwd, "OTHER_KEY").status, 0);
    const filled = readFileSync(path.join(cwd, ".env"), "utf8");
    const values = parseEnv(filled.slice(1));
    assert.equal(values.MY_KEY, key);
    assert.notEqual(JSON.parse(values.OTHER_KEY).kid, JSON.parse(key).kid);

    const again = fill(cwd);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /MY_KEY is already set/);
    assert.equal(readFileSync(path.join(cwd, ".env"), "utf8"), filled);
  });

  it("keeps existing keys and refuses ambiguous or missing placeholders", () => {
    for (const [contents, status, message] of [
      ["MY_KEY='existing'\n", 0, /already set/],
      ["MY_KEY=existing\nMY_KEY=\n", 1, /multiple MY_KEY/],
      ["MY_KEY=\nMY_KEY=existing\n", 1, /multiple MY_KEY/],
      ["MY_KEY=\nMY_KEY: existing\n", 1, /multiple MY_KEY/],
      ["MY_KEY=\nMY_KEY\n= existing\n", 1, /multiple MY_KEY/],
      ['OTHER="has\nMY_KEY=\ninside"\n', 1, /empty MY_KEY=/],
      ["OTHER=yes\n", 1, /empty MY_KEY=/]
    ]) {
      const cwd = repo({ ".env": contents });
      const result = fill(cwd);
      assert.equal(result.status, status, result.stderr);
      assert.match(result.stdout + result.stderr, message);
      assert.equal(readFileSync(path.join(cwd, ".env"), "utf8"), contents);
      assert.equal(existsSync(path.join(cwd, ".env.keygen.tmp")), false);
    }
  });

  it("ignores assignment-like lines inside other quoted values", () => {
    for (const quote of ["'", '"', "`"]) {
      const other = `OTHER=${quote}first\nMY_KEY=example\nlast${quote}\n`;
      const cwd = repo({ ".env": `${other}MY_KEY=\n` });
      const result = fill(cwd);
      assert.equal(result.status, 0, result.stderr);
      const after = readFileSync(path.join(cwd, ".env"), "utf8");
      const { MY_KEY: key } = parseEnv(after);
      assert.equal(JSON.parse(key).crv, "Ed25519");
      assert.ok(
        after === `${other}MY_KEY=${key}\n`,
        "only the empty value changes"
      );
    }
  });

  it("reports a missing file and leaves an in-progress write alone", () => {
    const cwd = repo({ ".env.example": "MY_KEY=\n" });
    const missing = fill(cwd);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Copy .env.example to .env/);
    assert.equal(existsSync(path.join(cwd, ".env")), false);

    writeFileSync(path.join(cwd, ".env"), "MY_KEY=\n");
    writeFileSync(path.join(cwd, ".env.keygen.tmp"), "in progress");
    const busy = fill(cwd);
    assert.equal(busy.status, 1);
    assert.match(busy.stderr, /Another keygen may be writing/);
    assert.equal(readFileSync(path.join(cwd, ".env"), "utf8"), "MY_KEY=\n");
    assert.equal(
      readFileSync(path.join(cwd, ".env.keygen.tmp"), "utf8"),
      "in progress"
    );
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
