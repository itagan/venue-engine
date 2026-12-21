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

/**
 * Structured SDK error extending RangeError for full compatibility with
 * existing RangeError/Error checks while exposing a stable `code` and `context`.
 */
export class VenueError extends RangeError {
  readonly code: VenueErrorCode;
  readonly context?: Readonly<Record<string, unknown>>;

  constructor(
    code: VenueErrorCode,
    message: string,
    context?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "VenueError";
    this.code = code;
    if (context) this.context = Object.freeze({ ...context });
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
