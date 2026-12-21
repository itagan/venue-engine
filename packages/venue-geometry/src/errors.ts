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
  INVALID_DOCUMENT: "文档校验失败",
  INVALID_ARGUMENT: "参数无效",
  UNKNOWN_FLOOR: "楼层不存在",
  UNKNOWN_ENTITY: "空间对象不存在",
  UNKNOWN_SEAT: "座位不存在或不可见",
  ENTITY_LOCKED: "空间对象已锁定",
  PART_LOCKED: "组件已锁定",
  SEAT_LOCKED: "座位已锁定",
  REVISION_MISMATCH: "几何修订不匹配",
  SNAPSHOT_INVALID: "快照无效",
  EXTENSION_INVALID: "扩展配置无效",
  DISPOSED: "实例已释放",
  CONFLICT: "状态冲突",
  SOLVER_ERROR: "排座求解失败",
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
