import { inspect } from "../src/inspection.ts";
import { projectRead, repairProject, scanPackage } from "../src/external.ts";
import { candidates } from "../src/targets.ts";
const [repo, root = "", action = "inspect", key = "", id = "", ...rest] = process.argv.slice(2);
if (!repo || rest.length || !["inspect", "scan", "patch", "draft"].includes(action))
  throw Error(
    "Expected owner/repo, root, inspect|scan|patch|draft, optional Sonar key and finding ID",
  );
const profile = await inspect(repo, key, projectRead);
const log = (message: string) => console.error(message);
if (action === "scan" || action === "inspect") {
  const page = action === "scan" ? await scanPackage(profile, root, log) : profile;
  console.log(JSON.stringify({ ...page, findings: candidates(page, root) }, null, 2));
} else {
  const issueId = id || candidates(profile, root)[0]?.id;
  if (!issueId) throw Error("No supported finding for this package and revision");
  console.log(
    JSON.stringify(
      await repairProject({ profile, root, issueId, draft: action === "draft" }, log),
      null,
      2,
    ),
  );
}
