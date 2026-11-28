import pino, { type DestinationStream, type Logger } from "pino";

const SENSITIVE = ["pin", "phone", "caller_id", "authorization", "x-dialo-secret", "secret", "e164"];

// Redact at the top level, one level down, and inside request headers.
export const REDACT_PATHS = [
  ...SENSITIVE,
  ...SENSITIVE.map((k) => `*.${k}`),
  ...SENSITIVE.map((k) => `*.headers.${k}`),
  'req.headers["x-dialo-secret"]',
];

export function createLogger(dest?: DestinationStream): Logger {
  return pino({ level: process.env.LOG_LEVEL ?? "info", redact: { paths: REDACT_PATHS, censor: "[redacted]" } }, dest);
}

export type { Logger };
