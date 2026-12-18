# NightOps

An overnight GitHub Actions/SonarCloud failure reproduction and repair desk.
Phase 1 provides configuration validation and the project foundation.

## Setup

Use **Node 24.24.0** (also recorded in `.nvmrc`). This strict TypeScript ESM
project uses native TypeScript stripping for tests and Node's built-in
`node:sqlite`; no third-party SQLite driver is needed.

```sh
nvm install
nvm use
npm ci
npm run check
```

Dependencies are pinned exactly, including the three
`@future-agi/omega-*` packages at 1.5.0. They are not executed in this phase.

## Configuration

`nightops.json` is required and has no implicit defaults. `src/config.ts` exports
`configSchema`, `parseConfig(input)`, `loadConfig(path = "nightops.json")`, and the
inferred `Config` type. Relative paths resolve from the working directory; URL
paths are also accepted. Loading never executes configuration content.

The repository, branch, workflow, SonarCloud key, and editable root are fixed:

| Field | Required value |
| --- | --- |
| `repo` | `Manav9547/nightops` |
| `base` | `main` |
| `workflow` | `ci.yml` |
| `sonarKey` | `Manav9547_nightops` |
| `editableRoot` | `examples/rooms/src/` |

Budgets are positive integers: `maxFiles` ≤ 3, `maxLines` ≤ 100,
`maxAttempts` ≤ 3, and `maxShiftAttempts` ≤ 10. The supplied file uses those
caps; budgets may be reduced, never raised. Unknown keys, missing fields, type
coercion, alternate roots, and arbitrary test commands are rejected. JSON syntax,
filesystem, and Zod validation errors propagate to the caller. Validation defines
the configuration contract; filesystem confinement and budget enforcement during
repairs are future work.

## Development

- `npm run lint`: Biome lint (no automatic changes).
- `npm run typecheck`: strict TypeScript checking without emission.
- `npm run build`: emit JavaScript into `dist/`, rewriting `.ts` imports to `.js`.
- `npm test`: `node --disable-warning=ExperimentalWarning --test "tests/*.test.ts"`.
- `npm run check`: lint, typecheck, build, then tests.

Tests cover fixed targets, all required fields, strict unknown-key rejection,
command rejection, budget boundaries and invalid types, file loading and failure
classes, the checked-in config, and an in-memory `node:sqlite` smoke test.

Tirion built the scaffold and validator. Codex prepared CI, ran checks and reviewed the changes.
