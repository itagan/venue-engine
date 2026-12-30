import { createPixiViewer } from "@itagan/venue-engine/viewer";
import {
  createVisualFeed,
  type VenueDocument,
} from "@itagan/venue-engine/scene";
import { contiguousRun } from "@itagan/venue-seating";

export async function show(
  host: HTMLElement,
  doc: VenueDocument,
  scope: string,
) {
  const viewer = createPixiViewer(doc, {
    renderProfile: "auto",
    chunkSize: 128,
  });
  try {
    await viewer.mount(host);
    const feed = createVisualFeed(scope, viewer);
    // 本例只有一行六席。保留原始顺序，右侧三席含一张不可售席。
    const unavailable = doc.seats[4].id;
    feed.push(
      { scope, revision: 0, changes: [[unavailable, { color: "#667788" }]] },
      true,
    );
    const selectable = (id: string) => {
      const seat = viewer.getSeat(id);
      return !!seat && !seat.disabled && id !== unavailable;
    };
    const candidates = doc.seats
      .map(({ id }, i) => ({ id, i }))
      .filter((s) => selectable(s.id));
    const pair = contiguousRun(
      candidates,
      2,
      (a, b) => b.i === a.i + 1 && b.i !== 3,
      (s) => s.i,
    );
    viewer.select(pair.map((s) => s.id));
    const off = viewer.onPick((id) => {
      if (selectable(id)) viewer.select([id]);
    });
    return {
      viewer,
      feed,
      close() {
        off();
        viewer.destroy();
      },
    };
  } catch (error) {
    viewer.destroy();
    throw error;
  }
}
