import { describe, expect, it } from "vitest";
import {
  mountThreeVenue,
  mountThreeVenueWith,
  stepCameraTween3D,
} from "@itagan/venue-three";

describe("@itagan/venue-three turnkey mount exports", () => {
  it("exports mountThreeVenue, mountThreeVenueWith, and stepCameraTween3D", () => {
    expect(typeof mountThreeVenue).toBe("function");
    expect(typeof mountThreeVenueWith).toBe("function");
    expect(typeof stepCameraTween3D).toBe("function");
  });
});
