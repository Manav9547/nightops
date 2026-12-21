import type { Reader } from "./catalog.ts";

// Only these sanitized facts cross a transport boundary. Never retain a cause.
export class ReadFailure extends Error {
  readonly status: number | undefined;
  readonly transport: boolean;
  constructor(status?: number, transport = false) {
    super(status === undefined ? "Read transport failed" : "HTTP " + status);
    this.status = status;
    this.transport = transport;
    this.name = "ReadFailure";
  }
}

function transient(error: unknown): boolean {
  if (error instanceof ReadFailure) return error.transport || retryStatus(error.status);
  if (!(error instanceof Error)) return false;
  if (error.name === "TimeoutError") return true;
  if (
    error instanceof TypeError &&
    /^(fetch failed|Failed to fetch|NetworkError when attempting to fetch resource\.)$/.test(
      error.message,
    )
  )
    return true;
  const match = /^HTTP (\d{3})$/.exec(error.message);
  return match !== null && retryStatus(Number(match[1]));
}

function retryStatus(status: number | undefined): boolean {
  return (
    status === 408 || status === 429 || (status !== undefined && status >= 500 && status <= 599)
  );
}

type Timing = {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export function reliable(
  read: Reader,
  onRetry?: (origin: string, attempt: number) => void,
  timing: Timing = {},
): Reader {
  const sleep = timing.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = timing.random ?? Math.random;
  return async (url) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await read(url);
      } catch (error) {
        if (attempt >= 3 || !transient(error)) throw error;
        // Report the origin only: no path, query, userinfo, headers or error text.
        let origin = "unknown";
        try {
          origin = new URL(url).origin;
        } catch {
          origin = "invalid";
        }
        onRetry?.(origin, attempt + 1);
        const sample = random();
        const jitter = Number.isFinite(sample) ? Math.max(0, Math.min(1, sample)) : 0;
        await sleep(250 * 2 ** (attempt - 1) + Math.floor(jitter * 250));
      }
    }
  };
}
