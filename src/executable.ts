import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const workspace = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
const inside = (root: string, path: string) => {
  const part = relative(root, path);
  return part === "" || (!isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`));
};

/** Resolve only installed native tools; never use cwd or repository-local PATH entries. */
export function resolveExecutable(
  tool: "git" | "docker" | "tirion" | "gh",
  path = process.env.PATH ?? "",
  cwd = process.cwd(),
): string {
  const local = realpathSync(cwd);
  const roots = [workspace, local];
  for (let dir = local; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) roots.push(dir);
    if (dirname(dir) === dir) break;
  }
  const unsafe = (value: string) =>
    value.split(/[\\/]/u).some((part) => part.toLowerCase() === "node_modules") ||
    roots.some((root) => inside(root, value));
  for (const entry of path.split(delimiter)) {
    if (!isAbsolute(entry) || unsafe(entry)) continue;
    try {
      const directory = realpathSync(entry);
      if (unsafe(directory)) continue;
      const candidate = realpathSync(
        join(directory, process.platform === "win32" ? `${tool}.exe` : tool),
      );
      if (unsafe(candidate) || !statSync(candidate).isFile()) continue;
      accessSync(candidate, process.platform === "win32" ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch {
      // Missing, inaccessible or non-native tools are unavailable; continue with installed tools.
    }
  }
  throw Error(`${tool} unavailable: no trusted executable on PATH`);
}
