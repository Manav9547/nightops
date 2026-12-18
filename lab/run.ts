import { boundary } from "./boundary.ts";
const command = process.argv.slice(2).join(" ");
if (command === "reset")
  console.log("Each case uses a fresh temporary database. No shared lab state.");
else if (command === "run --case boundary") console.log(JSON.stringify(boundary(), null, 2));
else throw new Error("Expected reset or run --case boundary");
