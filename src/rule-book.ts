// Shared, inert metadata. The compiler, sandbox and scanner decide eligibility.
export const rules = {
  S2871:
    "Use a concise two-argument arrow comparator with localeCompare for ascending alphabetical order on the reported line only. The collection must be a Set of strings.",
  S6759:
    "React component props must be read-only. Use the built-in utility type around the parameter type.",
  S7773: "Prefer static Number methods over the global parsing functions.",
  S3498: "Use a shorthand property for the identical identifier.",
  S1116: "Remove the single redundant empty statement without changing surrounding whitespace.",
  S7748: "Remove the trailing decimal zeros from the literal while retaining its numeric value.",
  S4621: "Remove the second identical type from the two-member union.",
  S1110: "Remove one pair of redundant parentheses from the primitive literal.",
  S6509: "Remove the double negation directly in the condition.",
  S1125: "Simplify the strict comparison of a boolean expression to true.",
  S7765: "Use includes instead of comparing the index to -1 for this string literal.",
  S7744: "Remove the unnecessary empty fallback from the object spread.",
  S7735: "Use the positive condition and swap the two simple ternary alternatives.",
  S4137: "Replace the angle bracket assertion on this identifier with an as assertion.",
  S7723: "Use the new operator with the built-in Error constructor.",
  S1438: "Append a semicolon to this variable statement.",
} as const;
export function family(rule: string, path: string): keyof typeof rules | undefined {
  const pair = /^(typescript|javascript):(S[0-9]{4})$/.exec(rule);
  const code = pair?.[2];
  if (!code || !Object.hasOwn(rules, code)) return;
  if (pair?.[1] === "typescript" ? !/\.tsx?$/.test(path) : !/\.jsx?$/.test(path)) return;
  if (["S2871", "S6759", "S4137", "S4621"].includes(code) && pair?.[1] !== "typescript") return;
  if (code === "S6759" && !path.endsWith(".tsx")) return;
  if (code === "S4137" && !path.endsWith(".ts")) return;
  return code as keyof typeof rules;
}
