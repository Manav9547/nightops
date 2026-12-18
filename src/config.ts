import { readFileSync } from "node:fs";
import { z } from "zod";

/** Phase-one targets are fixed; budgets may only be reduced. */
export const configSchema = z.strictObject({
  repo: z.literal("Manav9547/nightops"),
  base: z.literal("main"),
  workflow: z.literal("ci.yml"),
  sonarKey: z.literal("Manav9547_nightops"),
  editableRoot: z.literal("examples/rooms/src/"),
  maxFiles: z.number().int().min(1).max(3),
  maxLines: z.number().int().min(1).max(100),
  maxAttempts: z.number().int().min(1).max(3),
  maxShiftAttempts: z.number().int().min(1).max(10),
});

export type Config = z.infer<typeof configSchema>;

/** Reject unknown properties, including arbitrary command configuration. */
export function parseConfig(input: unknown): Config {
  return configSchema.parse(input);
}

/** Read JSON as data only; filesystem, JSON and validation errors propagate. */
export function loadConfig(path: string | URL = "nightops.json"): Config {
  const input: unknown = JSON.parse(readFileSync(path, "utf8"));
  return parseConfig(input);
}
