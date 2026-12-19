import { createConsole } from "./console.ts";
const server = createConsole();
server.listen(4317, "127.0.0.1", () => console.log("NightOps is ready at http://127.0.0.1:4317"));
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => server.close());
