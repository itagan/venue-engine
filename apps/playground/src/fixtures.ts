import { block, placeFan, type Block } from "@itagan/venue-engine/layout";
import type { Plan } from "@itagan/venue-engine";
export const bands = ["#ec9054", "#169e8f", "#4d88d9", "#8875c9"].map(
  (color, i) => ({ id: String(i), name: "ABCD"[i] + " 区", color }),
);
export function fixture(total: number): Plan {
  const blocks: Block[] = [];
  if (total === 120) {
    blocks.push(
      block("stage", "6号激光厅银幕", 0, -200, "0", {
        w: 320,
        h: 36,
        color: "#21404d",
      }),
    );
    blocks.push(
      block("rows", "中央观影区", 0, 20, "1", {
        cols: 12,
        rows: 10,
        step: 22,
        gap: 24,
        letters: false,
      }),
    );
  } else if (total === 1000) {
    blocks.push(
      block("stage", "主 舞 台    /    STAGE", 0, -258, "0", {
        w: 372,
        h: 67,
        color: "#21404d",
      }),
    );
    // Five adjacent sectors, four tiers of five rows. Explicit widths keep the total exact.
    for (let tier = 0; tier < 4; tier++) {
      const radius = 670 + tier * 133,
        angle = 14;
      for (let i = -2; i <= 2; i++) {
        const section = "ABCD"[tier] + (i + 3);
        const b = block("rows", section, 0, 0, String(tier), {
          layout: "fan",
          fanAngle: angle,
          cols: 10,
          rows: 5,
          rowWidths: Array(5).fill(10),
          step: 21,
          gap: (radius * angle * Math.PI) / 180 / 10,
          letters: true,
          stadiumId: "hall",
        });
        placeFan(b, { x: 0, y: -814 }, -i * 16);
        blocks.push(b);
      }
    }
  } else {
    const across = total === 10000 ? 5 : total === 50000 ? 10 : 16;
    const rows = total / 500 / across;
    for (let n = 0; n < total / 500; n++) {
      const col = n % across,
        row = Math.floor(n / across),
        tier = Math.floor((row / rows) * 4);
      blocks.push(
        block(
          "rows",
          "看台 " + (n + 1),
          (col - (across - 1) / 2) * 530,
          (row - (rows - 1) / 2) * 457,
          String(tier),
          { cols: 25, rows: 20, letters: true, stadiumId: "large" },
        ),
      );
    }
  }
  return {
    version: 1,
    id: "demo-" + total,
    name: "SDK Playground",
    metersPerUnit: 0.03,
    bands,
    areas: [{ id: "hall", name: "主厅", elevation: 0, blocks }],
  };
}
