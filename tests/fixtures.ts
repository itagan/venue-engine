import { uid, block, type Plan } from "@itagan/venue-model";

export function sample(): Plan {
  const bands = ["贵宾席", "标准席", "经济席"].map((name, i) => ({
    name,
    id: String(i),
    color: ["#e98549", "#248d86", "#778bd1"][i],
  }));
  function area(name: string, back: boolean) {
    const blocks = [block("stage", "主舞台", 0, -245, "0", { w: 432, h: 80 })];
    for (const side of [-1, 0, 1]) {
      const section = ["左区", "中区", "右区"][side + 1];
      if (back) {
        blocks.push(
          block("rows", section, side * 148, 0, "2", {
            rows: 5,
            cols: side ? 5 : 8,
            curve: 2,
            rotation: -side * 7,
            letters: true,
          }),
        );
        continue;
      }
      blocks.push(
        block("rows", section, side * 195, -90 - Math.abs(side) * 15, "0", {
          rows: 4,
          cols: side ? 8 : 10,
          rotation: -side * 9,
          curve: 3,
          letters: true,
          step: 23,
        }),
      );
      blocks.push(
        block("rows", section, side * 224, 67 - Math.abs(side) * 20, "1", {
          rows: 7,
          cols: side ? 9 : 12,
          rotation: -side * 10,
          curve: 4,
          start: 5,
          letters: true,
          step: 23,
        }),
      );
      if (side) {
        blocks.push(
          block("rows", side < 0 ? "左侧席" : "右侧席", side * 406, -14, "1", {
            cols: 5,
            rows: 6,
            rotation: -side * 29,
            curve: 5,
          }),
        );
        blocks.push(
          block("stage", "", side * 306, 207, "0", {
            w: 28,
            h: 28,
            color: "#c9c8d0",
          }),
        );
      }
    }
    if (!back)
      blocks.push(
        block("rows", "无障碍席", 0, 202, "1", {
          cols: 6,
          gap: 32,
          curve: 6,
          overrides: Object.fromEntries(
            Array.from({ length: 6 }, (_, i) => [
              "0-" + i,
              i % 2 ? { companion: true } : { accessible: true },
            ]),
          ),
        }),
      );
    blocks.push(
      block("text", "门厅", 0, 276, "0", { w: 140, h: 30, color: "#387265" }),
    );
    return { id: uid(), name, elevation: back ? 5 : 0, blocks };
  }
  return {
    version: 1,
    id: uid(),
    name: "星河剧院 · 演出厅",
    metersPerUnit: 0.03,
    bands,
    areas: [area("正厅", false), area("楼座", true)],
  };
}
