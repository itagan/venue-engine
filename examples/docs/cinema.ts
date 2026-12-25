import { toVenueDocument, type Plan } from "@itagan/venue-engine";
import { block } from "@itagan/venue-engine/layout";
import { createSceneViewer } from "@itagan/venue-engine/profiles";
import { createSceneSync, type SeatOverlay } from "@itagan/venue-engine/scene";

export async function cinema(host: HTMLElement) {
  const plan: Plan = {
    version: 1,
    id: "cinema-hall-6",
    name: "6号激光巨幕厅",
    metersPerUnit: 0.05,
    bands: [
      { id: "vip", name: "贵宾区", color: "#d97706" },
      { id: "std", name: "特惠区", color: "#2563eb" },
    ],
    areas: [
      {
        id: "hall",
        name: "主厅",
        elevation: 0,
        blocks: [
          block("stage", "6号激光厅银幕", 0, -140, "std", { w: 260, h: 24 }),
          block("rows", "中央观影区", 0, 20, "vip", { rows: 6, cols: 10 }),
        ],
      },
    ],
  };

  const doc = toVenueDocument(plan);
  let backend = "";
  const viewer = createSceneViewer(doc, {
    profile: "balanced",
    renderBackend: "auto",
    overlayLabelMode: "external",
    onRenderBackendChange(info) {
      backend = info.backend;
    },
  });

  const sync = createSceneSync(viewer);
  try {
    await viewer.mount(host);
    viewer.fit({ bottomInset: 120, padding: 16 });
    const metrics = viewer.getViewportMetrics({
      bottomInset: 120,
      padding: 16,
    });
    // 小厅完整落入可用视口时可按需锁定平移缩放，超屏时保持开启
    const allowPanZoom = metrics.overflows || metrics.scale > metrics.baseScale * 1.02;
    viewer.setCameraOptions({ pan: allowPanZoom, zoom: allowPanZoom });

    const seat = doc.seats[15];
    viewer.select([seat.id]);
    viewer.focusSeat(seat.id, {
      minScale: 2,
      bottomInset: 120,
      durationMs: 0,
    });

    const overlays = new Map<string, SeatOverlay>([
      [
        seat.id,
        {
          ringColor: "#10b981",
          label: "已选",
        },
      ],
    ]);
    sync.update({ seatOverlays: overlays });

    const rail = viewer.projectRowRail({
      formatRowLabel: (s) => `${s.rowLabel}排`,
    });

    return {
      backend: backend || viewer.getRenderBackend(),
      railCount: rail.length,
      metrics,
      close() {
        sync.reset();
        viewer.destroy();
      },
    };
  } catch (error) {
    viewer.destroy();
    throw error;
  }
}
