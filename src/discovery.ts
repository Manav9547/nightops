export type Project = {
  root: string;
  language: string;
  framework: string;
  manager: string;
  test: string;
  build: string;
  supported: boolean;
};

/** Accept only literal GitHub coordinates, without URL decoding or normalization. */
export function repository(input: string): string {
  if (typeof input !== "string" || input.length > 300 || /[^A-Za-z0-9_.:/-]/.test(input)) {
    throw new Error("Invalid repository");
  }
  const value = input.startsWith("https://github.com/")
    ? input
        .slice("https://github.com/".length)
        .replace(/\/$/, "")
        .replace(/\.git$/, "")
    : input.replace(/\/$/, "");
  const parts = value.split("/");
  const [owner, repo] = parts;
  if (
    parts.length !== 2 ||
    !owner ||
    !repo ||
    !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner) ||
    owner.includes("--") ||
    repo.length > 100 ||
    !/^[A-Za-z0-9_.-]+$/.test(repo) ||
    repo === "." ||
    repo === ".." ||
    repo.toLowerCase() === ".git"
  )
    throw new Error("Invalid repository");
  return `${owner}/${repo}`;
}

/** Conservative public filename subset; never resolve or decode supplied paths. */
export function safePath(input: string): boolean {
  return (
    typeof input === "string" &&
    input.length > 0 &&
    input.length <= 1024 &&
    !/[^A-Za-z0-9_.@/-]/.test(input) &&
    input
      .split("/")
      .every(
        (part) =>
          part.length > 0 &&
          part.length <= 255 &&
          part !== "." &&
          part !== ".." &&
          part.toLowerCase() !== ".git",
      )
  );
}

const ignored = new Set([
  "vendor",
  "vendors",
  "node_modules",
  "bower_components",
  "deps",
  "dependencies",
  "build",
  "dist",
  "target",
  "out",
  "coverage",
  "fixtures",
  "__fixtures__",
  "fixture",
  ".venv",
  "venv",
  "env",
  "__pycache__",
  ".next",
  ".cache",
]);
const markers = new Set([
  "package.json",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "tsconfig.json",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
]);

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function packageData(text: string): Record<string, unknown> {
  try {
    return object(JSON.parse(text));
  } catch {
    return {};
  }
}

const locks: Record<string, string> = {
  "package-lock.json": "npm",
  "yarn.lock": "yarn",
  "pnpm-lock.yaml": "pnpm",
  "bun.lock": "bun",
  "bun.lockb": "bun",
  "npm-shrinkwrap.json": "npm",
};
const frameworks: Record<string, string> = {
  next: "Next.js",
  nuxt: "Nuxt",
  "@angular/core": "Angular",
  "@sveltejs/kit": "SvelteKit",
  vite: "Vite",
  react: "React",
  vue: "Vue",
  svelte: "Svelte",
  express: "Express",
  "@nestjs/core": "NestJS",
};
export const testScripts = new Set([
  "vitest",
  "vitest run",
  "node --test",
  "jest",
  "jest --runInBand",
]);
export const buildScripts = new Set([
  "vite build",
  "tsc",
  "tsc -b && vite build",
  "tsc && vite build",
  "tsc --noEmit && vite build",
]);
function nodeProject(root: string, files: Set<string>, text: string): Project {
  const pkg = packageData(text);
  const dependencies = { ...object(pkg.dependencies), ...object(pkg.devDependencies) };
  const has = (name: string) => Object.hasOwn(dependencies, name);
  const scripts = object(pkg.scripts);
  const script = (name: string) => (typeof scripts[name] === "string" ? scripts[name].trim() : "");
  const managers = Object.entries(locks).filter(([file]) => files.has(file));
  const manager = managers.length > 1 ? "mixed" : (managers[0]?.[1] ?? "npm");
  const test = script("test"),
    build = script("build");
  const prefix = manager === "mixed" ? "" : manager;
  return {
    root,
    manager,
    framework: frameworks[Object.keys(frameworks).find(has) ?? ""] ?? "",
    language: files.has("tsconfig.json") || has("typescript") ? "TypeScript" : "JavaScript",
    test: prefix && test ? prefix + " test" : "",
    build: prefix && build ? prefix + " run build" : "",
    supported:
      manager === "npm" &&
      files.has("package-lock.json") &&
      testScripts.has(test) &&
      (!build || buildScripts.has(build)),
  };
}

/** Filename and manifest inspection only. Commands are fixed labels, never shell input. */
export function discover(paths: string[], manifests: Record<string, string>): Project[] {
  const roots = new Map<string, Set<string>>();
  for (const path of paths) {
    if (!safePath(path)) continue;
    const parts = path.split("/");
    const name = parts.pop();
    if (
      !name ||
      !markers.has(name) ||
      parts.length > 3 ||
      parts.some((part) => ignored.has(part.toLowerCase()))
    )
      continue;
    const root = parts.join("/");
    const files = roots.get(root) ?? new Set<string>();
    files.add(name);
    roots.set(root, files);
  }
  return projectsFor(roots, manifests);
}
function projectsFor(roots: Map<string, Set<string>>, manifests: Record<string, string>) {
  const projects: Project[] = [];
  for (const [root, files] of [...roots].sort(([a], [b]) => a.localeCompare(b))) {
    const text = (name: string): string => {
      const key = root ? `${root}/${name}` : name;
      return Object.hasOwn(manifests, key) && typeof manifests[key] === "string"
        ? manifests[key]
        : "";
    };
    const add = (
      language: string,
      framework: string,
      manager: string,
      test = "",
      build = "",
      supported = false,
    ): void => {
      projects.push({ root, language, framework, manager, test, build, supported });
    };
    if (["package.json", "tsconfig.json", ...Object.keys(locks)].some((name) => files.has(name))) {
      projects.push(nodeProject(root, files, text("package.json")));
    }
    if (files.has("pyproject.toml") || files.has("requirements.txt")) {
      projects.push(pythonProject(root, text("pyproject.toml"), text("requirements.txt")));
    }
    addOther(files, add);
  }
  return projects;
}
function pythonProject(root: string, pyproject: string, requirements: string): Project {
  const python = `${pyproject}\n${requirements}`.replace(/#[^\r\n]*/g, "");
  const dependency = (name: string): boolean =>
    new RegExp(`(?:^|[\\s"'\\[,])${name}(?=[\\s"'\\]><=~!;,\\[]|$)`, "im").test(python);
  const pytest =
    dependency("pytest") ||
    pyproject.split("\n").some((line) => /^\[tool\.pytest(?:\.[^\]]+)?\]/.test(line.trimStart()));
  const framework =
    ["Django", "FastAPI", "Flask"].find((s) => dependency(s.toLowerCase())) ??
    (pytest ? "pytest" : "");
  return {
    root,
    framework,
    language: "Python",
    test: pytest ? "pytest" : "",
    manager: pyproject.includes("[tool.poetry") ? "poetry" : "pip",
    supported: false,
    build: "",
  };
}
function addOther(
  files: Set<string>,
  add: (language: string, framework: string, manager: string, test: string, build: string) => void,
) {
  if (files.has("go.mod")) add("Go", "", "go", "go test ./...", "go build ./...");
  if (files.has("Cargo.toml")) add("Rust", "", "cargo", "cargo test", "cargo build");
  if (files.has("pom.xml")) add("Java", "", "maven", "mvn test", "mvn package");
  if (files.has("build.gradle") || files.has("build.gradle.kts")) {
    add("Java", "", "gradle", "gradle test", "gradle build");
  }
}
