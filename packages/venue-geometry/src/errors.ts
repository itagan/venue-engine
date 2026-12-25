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

let overrides: VenueErrorMessages | undefined;

/** 设置或清除全局 VenueError 错误码文案覆盖（传 null/undefined 恢复默认）。 */
export function setVenueErrorMessages(
  messages?: VenueErrorMessages | null,
): void {
  overrides = messages ? { ...messages } : undefined;
}

/** 按错误码解析本地化文案，优先使用传入字典，其次全局覆盖，最后回退原 message。 */
export function formatVenueError(
  error: unknown,
  messages?: VenueErrorMessages,
): string {
  if (isVenueError(error)) {
    return (
      messages?.[error.code] ??
      overrides?.[error.code] ??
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
