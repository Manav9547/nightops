import { inspect } from "../src/inspection.ts";
const [, , input, key] = process.argv;
if (!input) throw Error("Usage: node lab/inspect.ts owner/repo [sonarKey]");
console.log(JSON.stringify(await inspect(input, key), null, 2));
