import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export class RoomsError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Booking {
  room: string;
  start: string;
  end: string;
  capacity: number;
  idempotencyKey: string;
}

export interface Reservation extends Booking {
  id: string;
}

function invalid(message: string): never {
  throw new RoomsError(400, message);
}

function timestamp(value: unknown): string {
  if (typeof value !== "string") return invalid("Invalid timestamp");
  const match =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return invalid("Timestamp must include a timezone");
  const date = match[1] as string;
  if (
    !Number.isFinite(Date.parse(date)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date ||
    Number(match[2]) > 23 ||
    Number(match[3]) > 59 ||
    Number(match[4]) > 59
  ) {
    return invalid("Invalid timestamp");
  }
  const zone = match[6] as string;
  if (zone !== "Z" && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4)) > 59)) {
    return invalid("Invalid timezone");
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return invalid("Invalid timestamp");
  return new Date(time).toISOString();
}

export class Rooms {
  readonly db: DatabaseSync;

  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, capacity INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reservations (
        id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id),
        starts TEXT NOT NULL, ends TEXT NOT NULL, capacity INTEGER NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE
      );
      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY, reservation_id TEXT NOT NULL UNIQUE REFERENCES reservations(id)
      );
      INSERT OR IGNORE INTO rooms VALUES ('R01', 4), ('R02', 8);
      INSERT OR IGNORE INTO reservations VALUES (
        'seed', 'R01', '2026-12-19T09:00:00.000Z', '2026-12-19T10:00:00.000Z', 1, 'seed'
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  rooms(): { id: string; capacity: number }[] {
    return this.db.prepare("SELECT id, capacity FROM rooms ORDER BY id").all() as {
      id: string;
      capacity: number;
    }[];
  }

  private interval(
    room: unknown,
    start: unknown,
    end: unknown,
    capacity: unknown,
  ): Omit<Booking, "idempotencyKey"> {
    if (typeof room !== "string") return invalid("Invalid room");
    const found = this.rooms().find((item) => item.id === room);
    if (!found) return invalid("Unknown room");
    if (
      typeof capacity !== "number" ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > found.capacity
    ) {
      return invalid("Invalid capacity");
    }
    const starts = timestamp(start);
    const ends = timestamp(end);
    if (starts >= ends) return invalid("End must follow start");
    return { room, start: starts, end: ends, capacity };
  }

  private overlaps(room: string, start: string, end: string): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM reservations WHERE room = ? AND ends > ? AND starts < ? LIMIT 1")
        .get(room, start, end) !== undefined
    );
  }

  availability(room: unknown, start: unknown, end: unknown, capacity: unknown = 1): boolean {
    const input = this.interval(room, start, end, capacity);
    return !this.overlaps(input.room, input.start, input.end);
  }

  reserve(value: unknown): { reservation: Reservation; replayed: boolean } {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return invalid("Invalid booking");
    const input = value as Record<string, unknown>;
    const booking = this.interval(input.room, input.start, input.end, input.capacity);
    const key = input.idempotencyKey;
    if (typeof key !== "string" || key.trim().length === 0 || key.length > 200)
      return invalid("Invalid idempotency key");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const prior = this.db
        .prepare(`SELECT id, room, starts AS start, ends AS end, capacity,
        idempotency_key AS idempotencyKey FROM reservations WHERE idempotency_key = ?`)
        .get(key) as unknown as Reservation | undefined;
      if (prior) {
        if (
          prior.room !== booking.room ||
          prior.start !== booking.start ||
          prior.end !== booking.end ||
          prior.capacity !== booking.capacity
        ) {
          throw new RoomsError(409, "Idempotency key already used");
        }
        this.db.exec("COMMIT");
        return { reservation: { ...prior }, replayed: true };
      }
      if (this.overlaps(booking.room, booking.start, booking.end))
        throw new RoomsError(409, "Room unavailable");
      const reservation = { id: randomUUID(), ...booking, idempotencyKey: key };
      this.db
        .prepare("INSERT INTO reservations VALUES (?, ?, ?, ?, ?, ?)")
        .run(reservation.id, booking.room, booking.start, booking.end, booking.capacity, key);
      this.db.prepare("INSERT INTO audit (reservation_id) VALUES (?)").run(reservation.id);
      this.db.exec("COMMIT");
      return { reservation, replayed: false };
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  metrics(): { reservations: number; audits: number } {
    return {
      reservations: Number(this.db.prepare("SELECT COUNT(*) AS n FROM reservations").get()?.n),
      audits: Number(this.db.prepare("SELECT COUNT(*) AS n FROM audit").get()?.n),
    };
  }
}
