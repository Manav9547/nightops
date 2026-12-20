import { archiveCheck } from "./shift-proof.ts";
const { problems, report } = archiveCheck();
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log(
    report.meta.id,
    report.schedule,
    "192 slots accounted for across both repositories. Use verify:submission for live GitHub and SonarCloud validation.",
  );
}
