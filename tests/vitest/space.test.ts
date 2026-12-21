import { describe, expect, it } from "vitest";
import {
  blocksSight,
  canStackOn,
  contactMode,
  isPickable,
  isProtected,
} from "../../packages/venue-engine/src/space";

describe("space policy helpers", () => {
  it("evaluates boolean spatial policy flags with documented defaults", () => {
    expect(isProtected({})).toBe(false);
    expect(isProtected({ protected: true })).toBe(true);
    expect(isPickable({})).toBe(true);
    expect(isPickable({ pickable: false })).toBe(false);
    expect(blocksSight({})).toBe(true);
    expect(blocksSight({ occupiesSpace: false })).toBe(false);
    expect(blocksSight({ blocksSight: false })).toBe(false);
    expect(blocksSight({ occupiesSpace: false, blocksSight: true })).toBe(true);
  });

  it("checks stacking rules between base and top policies", () => {
    expect(canStackOn({ stackable: true }, {})).toBe(true);
    expect(canStackOn({ stackable: false }, {})).toBe(false);
    expect(canStackOn({ stackable: true, protected: true }, {})).toBe(false);
    expect(canStackOn({ stackable: true }, { protected: true })).toBe(false);
  });

  it("resolves contact mode from occupancy, reserveFootprint and protected", () => {
    expect(contactMode({}, {})).toBe("volume");
    expect(contactMode({ occupiesSpace: false }, {})).toBeUndefined();
    expect(contactMode({ reserveFootprint: true }, {})).toBe("footprint");
    expect(contactMode({ protected: true }, {})).toBe("footprint");
    expect(
      contactMode({ protected: true }, { occupiesSpace: false }),
    ).toBeUndefined();
  });
});
