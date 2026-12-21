import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { resolveExecutable } from "./executable.ts";
import { safePath } from "./discovery.ts";
import { object, quality, localBase } from "./catalog.ts";
import { readProject } from "./inspection.ts";

const image =
  "sonarsource/sonar-scanner-cli@sha256:8bb84373f00346f9a579adb7ccb2999f8cd050ab7167fa9ae08a16069de03c84";

// Minimal regular-file archive for docker cp. No git metadata, user settings, links or host mount.
export function sources(
  root: string,
  files: Record<string, string>,
  language: "web" | "python" = "web",
) {
  const chunks: Buffer[] = [];
  for (const [path, text] of Object.entries(files)) {
    const accepted =
      language === "python"
        ? path.endsWith(".py")
        : path.startsWith("src/") && /[.][cm]?[jt]sx?$/i.test(path);
    if (!accepted) continue;
    const file = root ? root + "/" + path : path;
    if (!safePath(file) || file.length > 99) throw Error("Unsupported scanner path");
    const data = Buffer.from(text);
    const block = Buffer.alloc(512);
    const field = (n: number, len: number) => n.toString(8).padStart(len, "0");
    block.write(file, 0);
    block.write(
      "0000644\0" +
        "0001750\0" +
        "0001750\0" +
        field(data.length, 11) +
        "\0" +
        "00000000000\0" +
        "        0",
      100,
    );
    block.write("ustar\x0000", 257);
    block.write(
      field(
        block.reduce((sum, b) => sum + b, 0),
        6,
      ) + "\0 ",
      148,
    );
    chunks.push(block, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  if (!chunks.length) throw Error("No supported sources");
  return Buffer.concat([...chunks, Buffer.alloc(1024)]);
}
export async function localScan(
  key: string,
  root: string,
  revision: string,
  files: Record<string, string>,
  language: "web" | "python" = "web",
) {
  const token = process.env.NIGHTOPS_LOCAL_TOKEN;
  if (
    !token ||
    process.env.NIGHTOPS_LOCAL_SONAR !== "1" ||
    !/^nightops_[a-zA-Z0-9_-]{1,90}$/.test(key) ||
    !/^[a-f0-9]{40}$/.test(revision)
  )
    throw Error("Local scanner is not configured");
  const input = sources(root, files, language);
  const name = "nightops-scan-" + randomUUID();
  const docker = resolveExecutable("docker");
  function call(args: string[], stdin?: Buffer): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = execFile(
        docker,
        args,
        { timeout: 360000, windowsHide: true, maxBuffer: 3000000, env: { SONAR_TOKEN: token } },
        (err, out, stderr) => {
          if (err) {
            // The scanner process may include credentials in diagnostic output.
            reject(Error("Local scanner failed during " + args[0]));
          } else resolve(out + stderr);
        },
      );
      child.stdin?.on("error", () => {}).end(stdin);
    });
  }
  const args = [
    "create",
    "--name",
    name,
    "--network",
    "nightops-quality",
    "--memory=2500m",
    "--cpus=2",
    "--security-opt=no-new-privileges",
    "--cap-drop=ALL",
    "--env",
    "SONAR_TOKEN",
    "--env",
    "SONAR_HOST_URL=http://nightops-sq:9000",
    image,
    "-Dsonar.projectKey=" + key,
    "-Dsonar.scm.revision=" + revision,
    "-Dsonar.sources=.",
    ...(language === "python" ? ["-Dsonar.python.version=3.12"] : []),
    "-Dsonar.sourceEncoding=UTF-8",
    "-Dsonar.scm.disabled=true",
    "-Dsonar.scanner.skipJreProvisioning=true",
    "-Dsonar.qualitygate.wait=false",
  ];
  try {
    await call(args);
    await call(["cp", "-", name + ":/usr/src/"], input);
    const output = await call(["start", "-a", name]);
    const id = /api\/ce\/task\?id=([A-Za-z0-9_-]+)/.exec(output)?.[1];
    if (!id) throw Error("Missing local analysis task");
    for (let attempt = 0; attempt < 90; attempt++) {
      await sleep(2000);
      const task = object(object(await readProject(localBase + "ce/task?id=" + id)).task);
      if (task.status === "SUCCESS") {
        const result = await quality("local:" + key, "", revision, readProject);
        if (!result.analysis || result.analysis !== task.analysisId)
          throw Error("Analysis changed during verification");
        return result;
      }
      if (task.status !== "PENDING" && task.status !== "IN_PROGRESS")
        throw Error("Local analysis rejected");
    }
    throw Error("Local analysis timeout");
  } finally {
    await call(["rm", "--force", "--volumes", name]).catch(() => {});
  }
}
