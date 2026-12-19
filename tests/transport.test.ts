import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { classify, parseTransport, transportCandidate } from "../lab/transport.ts";
import type { Transport } from "../lab/transport.ts";

const healthy: Transport = {
  first: 201,
  key: "Zürich",
  retry: 200,
  same: true,
  oneWrite: true,
  oversize: 400,
  control: true,
};
const fragmented: Transport = { ...healthy, key: "Z��rich", retry: 409, same: false };
const source = readFileSync(new URL("../examples/rooms/src/http.ts", import.meta.url), "utf8");
const loop = "        for await (const chunk of request) {";
const append = "body += chunk.toString();";

function reply(old: string, replacement: string): string {
  return JSON.stringify({ old, replacement });
}

// Recover the narrow baseline even when the real application has already been repaired.
function baseline(): string {
  return source
    .replace(/^ *request\.setEncoding\((["'])utf-?8\1\);\r?\n/m, "")
    .replace("body += chunk;", append);
}

test("transport classifier only recognizes complete known outcomes", () => {
  assert.equal(classify(healthy), "healthy");
  assert.equal(classify(fragmented), "fragmented");
  for (const result of [healthy, fragmented]) {
    for (const change of [
      { first: 200 },
      { oneWrite: false },
      { oversize: 413 },
      { control: false },
      { key: "other" },
      { same: !result.same },
      { retry: 500 },
    ])
      assert.equal(classify({ ...result, ...change }), "unknown");
  }
  assert.equal(classify({ ...fragmented, key: "Zürich" }), "unknown");
});

test("transport parser is strict about fields, types and the entire output", () => {
  assert.deepEqual(parseTransport(JSON.stringify(healthy)), healthy);
  assert.deepEqual(parseTransport(` \n${JSON.stringify(fragmented)}\n`), fragmented);
  for (const output of [
    "",
    "null",
    "[]",
    "{}",
    JSON.stringify({ ...healthy, extra: true }),
    JSON.stringify({ ...healthy, first: "201" }),
    JSON.stringify({ ...healthy, first: 201.5 }),
    JSON.stringify({ ...healthy, retry: 600 }),
    JSON.stringify({ ...healthy, same: 1 }),
    JSON.stringify({ ...healthy, key: null }),
    JSON.stringify({ ...healthy, control: undefined }),
    `${JSON.stringify(healthy)}\n{}`,
    `log\n${JSON.stringify(healthy)}`,
  ])
    assert.throws(() => parseTransport(output));
});

test("repair permits only exact streaming decoder variants with unchanged surroundings", () => {
  const before = baseline();
  for (const quote of ['"', "'"]) {
    for (const encoding of ["utf8", "utf-8"]) {
      for (const direct of [false, true]) {
        const block = before.slice(before.indexOf(loop), before.indexOf(append) + append.length);
        let replacement = `        request.setEncoding(${quote}${encoding}${quote});\n${block}`;
        if (direct) replacement = replacement.replace(append, "body += chunk;");
        const after = transportCandidate(before, reply(block, replacement));
        assert.equal(
          after
            .replace(`        request.setEncoding(${quote}${encoding}${quote});\n`, "")
            .replace("body += chunk;", append),
          before,
        );
        assert.ok(after.indexOf("request.setEncoding") < after.indexOf(loop));
        assert.throws(() => transportCandidate(after, reply(loop, `// extra\n${loop}`)));
      }
    }
  }
});

test("repair rejects malformed, ambiguous, unchanged and additional edits", () => {
  const before = baseline();
  const insertion = `        request.setEncoding("utf8");\n${loop}`;
  for (const raw of [
    "bad",
    "{}",
    JSON.stringify({ old: loop, replacement: insertion, tool: true }),
    reply(loop, loop),
    reply("absent", insertion),
    reply(" ", insertion),
    reply(loop, insertion + "\n        process.exit(0);"),
    reply(loop, insertion.replace("utf8", "ascii")),
    reply(append, "body += chunk;"),
  ])
    assert.throws(() => transportCandidate(before, raw));
  const end = before.indexOf(append) + append.length;
  const block = before.slice(before.indexOf(loop), end);
  for (const altered of [
    block.replace("65536", "131072"),
    block.replace("Buffer.byteLength(chunk)", "chunk.length"),
    block.replace("throw new RoomsError", "return new RoomsError"),
  ])
    assert.throws(() =>
      transportCandidate(before, reply(block, `        request.setEncoding("utf8");\n${altered}`)),
    );
  const approved = before.replace(loop, insertion);
  for (const altered of [
    approved.replace('"node:http"', '"node:https"'),
    approved.replace("rooms.reserve(input)", "rooms.reserve({})"),
    `${approved}\nconsole.log('extra');\n`,
  ])
    assert.throws(() => transportCandidate(before, reply(before, altered)));
  assert.throws(() => transportCandidate(before + `\n${loop}`, reply(append, "body += chunk;")));
});

test("repair preserves CRLF source exactly", () => {
  const before = baseline().replaceAll("\r\n", "\n").replaceAll("\n", "\r\n");
  const insertion = `        request.setEncoding('utf-8');\r\n${loop}`;
  assert.equal(transportCandidate(before, reply(loop, insertion)), before.replace(loop, insertion));
  assert.throws(() => transportCandidate(before, reply(loop, insertion.replace("\r\n", "\n"))));
});

test("standalone native TypeScript diagnostic works with only sample sources in isolation", () => {
  const directory = mkdtempSync(join(tmpdir(), "nightops-transport-"));
  try {
    mkdirSync(join(directory, "lab"));
    cpSync(
      new URL("../examples/rooms/src/", import.meta.url),
      join(directory, "examples/rooms/src"),
      { recursive: true },
    );
    cpSync(
      new URL("../lab/transport-oracle.ts", import.meta.url),
      join(directory, "lab/transport-oracle.ts"),
    );
    const env: NodeJS.ProcessEnv = {};
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
    const output = execFileSync(process.execPath, ["lab/transport-oracle.ts"], {
      cwd: directory,
      timeout: 15000,
      encoding: "utf8",
      env,
    });
    const result = parseTransport(output);
    assert.equal(output.trim().split("\n").length, 1);
    if (
      process.env.REQUIRE_HEALTHY_TRANSPORT === "true" ||
      source.includes("request.setEncoding")
    ) {
      assert.equal(classify(result), "healthy");
    } else {
      assert.ok(["healthy", "fragmented"].includes(classify(result)));
    }
    assert.equal(result.oneWrite, true);
    assert.equal(result.control, true);
    assert.equal(result.oversize, 400);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
