import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { Rooms, RoomsError } from "./rooms.ts";

export function createRoomsServer(rooms: Rooms) {
  return createServer(async (request, response) => {
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "GET") {
        switch (url.pathname) {
          case "/health":
            return send(200, { status: "ok" });
          case "/rooms":
            return send(200, rooms.rooms());
          case "/metrics":
            return send(200, rooms.metrics());
          case "/availability": {
            const query = url.searchParams;
            return send(200, {
              available: rooms.availability(
                query.get("room"),
                query.get("start"),
                query.get("end"),
                query.has("capacity") ? Number(query.get("capacity")) : 1,
              ),
            });
          }
        }
      }
      if (request.method === "POST" && url.pathname === "/reservations") {
        let body = "";
        let size = 0;
        request.setEncoding("utf8");
        for await (const chunk of request) {
          size += Buffer.byteLength(chunk);
          if (size > 65536) throw new RoomsError(400, "Body too large");
          body += chunk.toString();
        }
        let input: unknown;
        try {
          input = JSON.parse(body);
        } catch {
          throw new RoomsError(400, "Invalid JSON");
        }
        const result = rooms.reserve(input);
        return send(result.replayed ? 200 : 201, result.reservation);
      }
      send(404, { error: "Not found" });
    } catch (error) {
      send(error instanceof RoomsError ? error.status : 500, {
        error: error instanceof RoomsError ? error.message : "Internal server error",
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rooms = new Rooms(process.env.ROOMS_DB ?? "rooms.sqlite");
  const server = createRoomsServer(rooms);
  server.listen(Number(process.env.PORT ?? 3000), "127.0.0.1");
  const stop = () => server.close(() => rooms.close());
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
