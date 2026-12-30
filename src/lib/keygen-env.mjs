import {
  closeSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { isDeepStrictEqual, parseEnv } from "node:util";
import { generateSigningKey } from "./keygen.mjs";

const ENV = ".env";
const EMPTY_VALUE = /^(?:([ \t]*)(?:''|""|``))?([ \t]*)$/;

// Match complete dotenv assignments before looking for a name. A quoted value
// can span lines, including lines that look like assignments of their own.
const QUOTED_VALUE = ["'", '"', "`"]
  .map((quote) => String.raw`${quote}(?:\\${quote}|[^${quote}])*${quote}`)
  .join("|");
const ASSIGNMENT = new RegExp(
  String.raw`^\s*(?:export\s+)?(?<name>[\w.-]+)(?<separator>\s*=|:\s+?)(?<value>\s*(?:${QUOTED_VALUE})|[^#\r\n]*)\s*(?:#[^\r\n]*)?$`,
  "dgm"
);

function envPath() {
  try {
    const path = realpathSync(ENV);
    if (!statSync(path).isFile())
      throw new Error(".env must be a regular file.");
    return path;
  } catch (error) {
    if (error.code === "ENOENT")
      throw new Error(".env is missing. Copy .env.example to .env first.", {
        cause: error
      });
    throw error;
  }
}

const parse = (contents) => parseEnv(contents.replace(/^\uFEFF/, ""));

function fillPlaceholder(contents, secret, kid) {
  // Wrangler's dotenv parser accepts a colon followed by whitespace or a line
  // break before the equals sign. Either can shadow a normal assignment.
  const definitions = Array.from(contents.matchAll(ASSIGNMENT)).filter(
    ({ groups }) => groups.name === secret
  );
  if (definitions.length > 1)
    throw new Error(
      `.env has multiple ${secret} lines. Keep one before running keygen.`
    );

  const [match] = definitions;
  const values = parse(contents);
  if (!match || values[secret] === undefined)
    throw new Error(`.env needs an empty ${secret}= line.`);
  if (values[secret] !== "") return null;

  const { separator, value } = match.groups;
  const empty = /^[ \t]*=$/.test(separator) && value.match(EMPTY_VALUE);
  if (!empty) throw new Error(`.env needs a standalone empty ${secret}= line.`);

  const key = JSON.stringify(generateSigningKey(kid));
  const [, padding = "", suffix] = empty;
  const [start, end] = match.indices.groups.value;
  const updated = `${contents.slice(0, start)}${padding}${key}${suffix}${contents.slice(end)}`;
  // Check the parsed result before saving so only the intended binding changes.
  values[secret] = key;
  if (!isDeepStrictEqual(parse(updated), values))
    throw new Error(`.env needs a standalone empty ${secret}= line.`);
  return updated;
}

export function fillSigningKey(secret, kid) {
  const path = envPath();
  // One exclusive file both serializes keygen runs and lets the replacement
  // happen atomically. The temporary file holds secrets, so open it privately.
  const temporary = `${path}.keygen.tmp`;
  let fd;
  try {
    fd = openSync(temporary, "wx", 0o600);
  } catch (error) {
    if (error.code === "EEXIST")
      throw new Error("Another keygen may be writing .env. Wait and retry.", {
        cause: error
      });
    throw error;
  }

  let replaced = false;
  try {
    let contents;
    try {
      contents = readFileSync(path, "utf8");
      const updated = fillPlaceholder(contents, secret, kid);
      if (updated === null) return false;
      writeFileSync(fd, updated);
    } finally {
      closeSync(fd);
    }

    if (readFileSync(path, "utf8") !== contents)
      throw new Error(".env changed while keygen was running. Try again.");
    renameSync(temporary, path);
    replaced = true;
    return true;
  } finally {
    if (!replaced) rmSync(temporary, { force: true });
  }
}
