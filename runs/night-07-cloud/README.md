# SonarQube Cloud check after night-07

GlobalLaunchAI and DALL-NEXUS had no SonarQube Cloud project during the shift. The owner connected both on December 23, 2026, two days later. SonarCloud then analyzed the two existing drafts at the exact commits NightOps had published.

| Draft | Commit | Quality gate | New issues | Existing findings on main |
| --- | --- | --- | ---: | --- |
| [GlobalLaunchAI #1](https://github.com/Manav9547/GlobalLaunchAI/pull/1/files) | `9b684b5` | [Passed](https://sonarcloud.io/dashboard?id=Manav9547_GlobalLaunchAI&pullRequest=1) | 0 | 7 bugs, 3 vulnerabilities, 0 code smells |
| [DALL-NEXUS #1](https://github.com/Manav9547/DALL-NEXUS/pull/1/files) | `9a2770a` | [Passed](https://sonarcloud.io/dashboard?id=Manav9547_DALL-NEXUS&pullRequest=1) | 0 | 5 bugs, 4 vulnerabilities, 38 code smells |

This check is separate from the shift. NightOps did not run it, and the night-07 receipts still record both repositories as not connected. A passing gate covers only the lines each draft changed. The existing findings on main are not fixed by these drafts.

[results.json](results.json) holds the public API values.
