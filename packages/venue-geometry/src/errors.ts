export type VenueErrorCode =
  | "INVALID_DOCUMENT"
  | "INVALID_ARGUMENT"
  | "UNKNOWN_FLOOR"
  | "UNKNOWN_ENTITY"
  | "UNKNOWN_SEAT"
  | "ENTITY_LOCKED"
  | "PART_LOCKED"
  | "SEAT_LOCKED"
  | "REVISION_MISMATCH"
  | "SNAPSHOT_INVALID"
  | "EXTENSION_INVALID"
  | "DISPOSED"
  | "CONFLICT"
  | "SOLVER_ERROR";

export type VenueErrorMessages = Partial<Record<VenueErrorCode, string>>;

export const DEFAULT_VENUE_ERROR_MESSAGES: Readonly<
  Record<VenueErrorCode, string>
> = Object.freeze({
  INVALID_DOCUMENT: "Document validation failed",
  INVALID_ARGUMENT: "Invalid argument",
  UNKNOWN_FLOOR: "Unknown floor",
  UNKNOWN_ENTITY: "Unknown entity",
  UNKNOWN_SEAT: "Unknown or hidden seat",
  ENTITY_LOCKED: "Entity is locked",
  PART_LOCKED: "Part is locked",
  SEAT_LOCKED: "Seat is locked",
  REVISION_MISMATCH: "Geometry revision mismatch",
  SNAPSHOT_INVALID: "Invalid snapshot",
  EXTENSION_INVALID: "Invalid extension configuration",
  DISPOSED: "Instance has been disposed",
  CONFLICT: "State conflict",
  SOLVER_ERROR: "Seating solver failed",
});

/** Bind a copy of the caller's translations to an independent formatter. */
export function createVenueErrorFormatter(messages: VenueErrorMessages) {
  const local = { ...messages };
  return (error: unknown) => formatVenueError(error, local);
}

export function formatVenueError(
  error: unknown,
  messages?: VenueErrorMessages,
): string {
  if (isVenueError(error)) {
    return (
      messages?.[error.code] ??
      error.message ??
      DEFAULT_VENUE_ERROR_MESSAGES[error.code]
    );
  }
  return error instanceof Error ? error.message : String(error);
}

/**
 * Structured SDK error extending Error while exposing a stable `code` and `context`.
 */
export class VenueError extends Error {
  declare readonly code: VenueErrorCode;
  declare readonly context?: Readonly<Record<string, unknown>>;

  constructor(
    code: VenueErrorCode,
    message: string,
    context?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "VenueError";
    this.code = code;
    this.context = context ? Object.freeze({ ...context }) : undefined;
  }
}

/** Type guard checking whether an error is a VenueError (optionally matching `code`). */
export function isVenueError(
  value: unknown,
  code?: VenueErrorCode,
): value is VenueError {
  if (!(value instanceof VenueError)) return false;
  return code === undefined || value.code === code;
}
