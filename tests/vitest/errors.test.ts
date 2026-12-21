import { describe, expect, it } from "vitest";
import { isVenueError, VenueError } from "@itagan/venue-model/viewer";

describe("VenueError", () => {
  it("extends RangeError/Error and freezes context metadata", () => {
    const ctx = { seatId: "s1" };
    const err = new VenueError("UNKNOWN_SEAT", "missing", ctx);
    ctx.seatId = "mutated";

    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(RangeError);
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
});
