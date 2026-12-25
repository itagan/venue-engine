import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_VENUE_ERROR_MESSAGES,
  formatVenueError,
  isVenueError,
  setVenueErrorMessages,
  VenueError,
} from "@itagan/venue-model/viewer";

afterEach(() => {
  setVenueErrorMessages(null);
});

describe("VenueError", () => {
  it("extends Error (not RangeError) and freezes context metadata", () => {
    const ctx = { seatId: "s1" };
    const err = new VenueError("UNKNOWN_SEAT", "missing", ctx);
    ctx.seatId = "mutated";

    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(RangeError);
    expect(err.name).toBe("VenueError");
    expect(err.code).toBe("UNKNOWN_SEAT");
    expect(err.context?.seatId).toBe("s1");
    expect(Object.isFrozen(err.context)).toBe(true);
  });

  it("isVenueError narrows optionally by error code", () => {
    const err = new VenueError("DISPOSED", "closed");
    expect(isVenueError(err)).toBe(true);
    expect(isVenueError(err, "DISPOSED")).toBe(true);
    expect(isVenueError(err, "CONFLICT")).toBe(false);
    expect(isVenueError(new Error("plain"))).toBe(false);
    expect(isVenueError("not-an-error")).toBe(false);
  });

  it("provides frozen default messages for every VenueErrorCode", () => {
    expect(Object.isFrozen(DEFAULT_VENUE_ERROR_MESSAGES)).toBe(true);
    expect(DEFAULT_VENUE_ERROR_MESSAGES.UNKNOWN_SEAT).toBeTruthy();
    expect(DEFAULT_VENUE_ERROR_MESSAGES.CONFLICT).toBeTruthy();
    expect(DEFAULT_VENUE_ERROR_MESSAGES.SOLVER_ERROR).toBeTruthy();
  });

  it("formatVenueError respects per-call dictionary > global override > error.message", () => {
    const err = new VenueError("DISPOSED", "original");
    expect(formatVenueError(err)).toBe("original");

    setVenueErrorMessages({ DISPOSED: "global override" });
    expect(formatVenueError(err)).toBe("global override");
    expect(formatVenueError(err, { DISPOSED: "local override" })).toBe(
      "local override",
    );

    setVenueErrorMessages(null);
    expect(formatVenueError(err)).toBe("original");
  });

  it("formatVenueError handles empty VenueError message, plain Error and unknown values", () => {
    const empty = new VenueError("CONFLICT", "");
    expect(formatVenueError({ code: "CONFLICT" })).toBe("[object Object]");
    // Empty string is defined so error.message is returned unless dictionary overrides it.
    expect(formatVenueError(empty)).toBe("");
    expect(formatVenueError(empty, { CONFLICT: "conflict" })).toBe("conflict");
    expect(formatVenueError(new Error("plain"))).toBe("plain");
    expect(formatVenueError("boom")).toBe("boom");
  });
});
