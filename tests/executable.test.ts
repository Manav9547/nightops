import assert from "node:assert/strict";
import {
  accessSync,
  constants,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { resolveExecutable } from "../src/executable.ts";

const filename = (tool: string) => (process.platform === "win32" ? `${tool}.exe` : tool);

function fixture(t: { after: (cleanup: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "nightops-executable-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "checkout");
  const installed = join(root, "custom-tools");
  mkdirSync(cwd);
  mkdirSync(installed);
  const executable = (dir: string, tool: Parameters<typeof resolveExecutable>[0] = "git") => {
    const path = join(dir, filename(tool));
    writeFileSync(path, "fixture only; never executed");
    chmodSync(path, 0o700);
    // Docker's noexec tmpfs denies X_OK even after chmod. In that case
    // check rejection, then exercise the positive path via a trusted binary.
    if (dir === installed) {
      try {
        accessSync(path, constants.X_OK);
      } catch {
        assert.throws(() => resolveExecutable(tool, installed, cwd), /unavailable/);
        unlinkSync(path);
        symlinkSync(process.execPath, path);
      }
    }
    return realpathSync(path);
  };
  return { root, cwd, installed, executable };
}

test("resolver skips empty, relative, cwd and node_modules shadows for custom installed tools", (t) => {
  const { cwd, installed, executable } = fixture(t);
  const modules = join(cwd, "node_modules", ".bin");
  mkdirSync(modules, { recursive: true });
  executable(cwd);
  executable(modules);
  const expected = executable(installed);
  const path = ["", ".", "relative/bin", cwd, modules, installed].join(delimiter);
  assert.equal(resolveExecutable("git", path, cwd), expected);
  for (const entry of ["", ".", "relative/bin", cwd, modules]) {
    assert.throws(() => resolveExecutable("git", entry, cwd), /unavailable/);
  }
  for (const tool of ["docker", "tirion", "gh"] as const) {
    const expectedTool = executable(installed, tool);
    assert.equal(resolveExecutable(tool, installed, cwd), expectedTool);
  }
});

test("resolver rejects repository ancestors, mixed-case node_modules and canonical local shadows", (t) => {
  const { root, cwd, installed, executable } = fixture(t);
  mkdirSync(join(cwd, ".git"));
  const nested = join(cwd, "nested");
  mkdirSync(nested);
  executable(cwd);
  assert.throws(() => resolveExecutable("git", cwd, nested), /unavailable/);
  const modules = join(root, "Node_Modules");
  mkdirSync(modules);
  executable(modules);
  assert.throws(() => resolveExecutable("git", modules, cwd), /unavailable/);
  const alias = join(root, "alias");
  symlinkSync(cwd, alias, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => resolveExecutable("git", alias, cwd), /unavailable/);
  mkdirSync(join(installed, filename("git")));
  assert.throws(() => resolveExecutable("git", installed, cwd), /unavailable/);
});
