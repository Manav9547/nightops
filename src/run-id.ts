/** Return the allowlisted value, never the unchecked input used to construct paths. */
export function runId(value: string): string {
  const matched = /^[a-zA-Z0-9-]{1,80}$/u.exec(value);
  if (!matched || matched[0] !== value) throw Error("Invalid run ID");
  return matched[0];
}
