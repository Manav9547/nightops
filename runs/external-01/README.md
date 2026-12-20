# Company Brain · one-line repair

[Review the GitHub diff](https://github.com/Manav9547/company-brain/pull/1/files) · [Replay verification](https://manav9547.github.io/nightops/console/#external) · [See the remaining issue](https://github.com/Manav9547/company-brain/blob/1cef42c8e82aacd3ee2094988338b90120d6a295/frontend/src/components/KnowledgeExplorerPage.tsx#L76)

The operator connected a separate public repository, selected its Vite frontend and started a local SonarQube scan. Of two S2871 findings, the operator chose line 72 and authorized one draft. Omega coordinated the work. Tirion supplied the single edit. An explicit locale comparator now orders the string set. Locale-specific ordering still merits human review.

| Evidence | What happened |
| --- | --- |
| [Original and retry events](events.json) | The first baseline container failed before returning a test result. Its cause is unresolved. Nothing was published. After the controller restart the operator requested the same finding again. The ledger restored the candidate and the workflow reran verification. Model review text is withheld. |
| [Repair result](repair.json) | The retry ran 63 tests and a production build on each version. The intermediate scan used a candidate fingerprint. The draft commit was created afterward. |
| [Local Sonar results](sonar.json) | A separate third scan fetched the published draft revision from GitHub. Its file digest matched the verified candidate. The finding on line 72 cleared. Line 76 remains. |
| [Draft #1](https://github.com/Manav9547/company-brain/pull/1) | One changed file, one addition, one deletion. No GitHub Actions or SonarCloud result is claimed on this external draft. The human decides whether to merge. |

Run `npm run verify:submission` from current NightOps main to reconcile the public PR, file digest and archived local evidence. The external run is separate from the eight-hour watch and the booking service's draft #14.
