import assert from "node:assert/strict";
import { resolve } from "node:path";

export async function checkTextLabels(page) {
  const result = await page.evaluate(
    async (root) => {
      const { doc, createSceneViewer, waitRaf } = window.__custom;
      const host = document.getElementById("host");
      const check = (ok, msg) => {
        if (!ok) throw Error(msg);
      };
      const roles = [
        "section",
        "autoRow",
        "rowLabel",
        "seatNumber",
        "companion",
      ];
      const text = Object.fromEntries(
        roles.map((role) => [role, { mode: "external" }]),
      );
      text.section.rotation = "screen";
      text.seatNumber.rotation = "seat";
      text.seatNumber.fontSize = 9;
      const seats = Array.from({ length: 6 }, (_, i) => ({
        ...doc.seats[0],
        id: "s" + i,
        disabled: false,
        seatLabel: String(i + 1),
        autoRow: "K",
        rowLabel: i === 4 ? "标" : "K",
        columnIndex: i % 3,
        rowIndex: Math.floor(i / 3),
        rotation: 24,
        companion: i === 0,
        position: { x: (i % 3) - 1, y: 0, z: Math.floor(i / 3) },
      }));
      const entity = {
        ...doc.entities[0],
        rotation: 30,
        appearance: { caption: "左区", mirrored: true },
      };
      const data = {
        ...doc,
        entities: [entity, doc.entities[1]],
        seats: [...seats, doc.seats[1]],
      };
      const summary = [];
      for (const chunkSize of [2, 256]) {
        let name = "林",
          calls = 0,
          changes = 0,
          errors = 0;
        const viewer = createSceneViewer(data, {
          chunkSize,
          diagnostics: true,
          profile: "compact",
          labels: { companion: "伴" },
          theme: { text },
          lod: { seatLabelPolicy: "settle", detailLabelMinScale: 0.1 },
          formatText(input) {
            if (input.role === "seatNumber") {
              if (input.seatId === "s1") {
                calls++;
                return name;
              }
              if (input.seatId === "s2") return null;
              if (input.seatId === "s5") throw Error("fixture");
            }
          },
        });
        let draws = 0;
        const background = viewer.registerLayer("background-test", {
          before: "underlay",
          draw(_layer, frame) {
            draws++;
            check(frame.toDraw(0, 0).x === 0, "world origin");
          },
        });
        const read = () => viewer.projectTextLabels().items;
        check(!read().length, "pre-mount projection");
        viewer.onRenderError(() => errors++);
        const stop = viewer.onTextChange(() => changes++);
        await viewer.mount(host);
        viewer.focusSeat("s1", { minScale: 2.5, durationMs: 0 });
        await waitRaf();
        await waitRaf();
        const items = read();
        const find = (role) => items.find((item) => item.role === role);
        const one = items.find((item) => item.text === "林");
        check(roles.every(find), JSON.stringify(items));
        check(
          items.filter((t) => t.role === "autoRow").length === 2,
          "same name, separate rows",
        );
        check(
          find("companion").text === "伴" && find("rowLabel").text === "标",
          "explicit labels",
        );
        check(
          Math.abs(find("section").rotationDeg) < 1e-5 &&
            find("section").text === "左区" &&
            find("section").y > 150,
          "section anchor",
        );
        check(
          Math.abs(one.rotationDeg - 24) < 1e-5 &&
            Math.abs(one.x - 150) < 1 &&
            Math.abs(one.y - 150) < 1,
          "seat transform",
        );
        check(
          errors === 1 &&
            items.some((t) => t.text === "6") &&
            !items.some((t) => t.text === "3"),
          "formatter fallback or suppression",
        );
        check(
          viewer.projectTextLabels({ roles: ["autoRow"], limit: 1 }).truncated,
          "limit",
        );
        const diag = viewer.getRenderDiagnostics();
        if (chunkSize === 2)
          check(diag.rowRasterChunks > 0, "lost raster path");
        check(
          draws > 0 && viewer.layerOrder()[0] === "background-test",
          "world layer",
        );
        background.dispose();
        const prev = changes;
        name = "周";
        viewer.invalidateText({ seatIds: ["s1"] });
        viewer.invalidateText({ seatIds: ["s1"] });
        await waitRaf();
        check(
          changes === prev + 1 &&
            calls === 2 &&
            errors === 1 &&
            read().length === items.length &&
            read().find((t) => t.key === one.key)?.text === "周",
          "incremental refresh " + [changes, prev, calls],
        );
        viewer.select(["s1"]);
        await waitRaf();
        check(!read().some((t) => t.key === one.key), "selection duplicated");
        viewer.select([]);
        await waitRaf();
        viewer.patchAppearance({
          theme: {
            text: {
              seatNumber: { offset: { x: 3, y: 0 }, color: "#123456" },
              autoRow: { mode: "hidden" },
            },
          },
        });
        await waitRaf();
        const moved = read().find((t) => t.key === one.key);
        check(
          !read().some((t) => t.role === "autoRow") &&
            moved.color === "#123456" &&
            moved.x < one.x &&
            moved.fontSizePx === one.fontSizePx,
          "merge and mirrored offset",
        );
        let rejected = false;
        try {
          viewer.setTheme({
            text: {
              section: { mode: "hidden" },
              seatNumber: { fontSize: NaN },
            },
          });
        } catch {
          rejected = true;
        }
        check(rejected, "invalid size");
        viewer.invalidateText();
        await waitRaf();
        check(
          read().some((t) => t.role === "section"),
          "atomic theme",
        );
        stop();
        const final = changes;
        viewer.switchFloor("f2");
        await waitRaf();
        check(
          changes === final && read().every((t) => t.entityId === "other"),
          "listener or floor leak",
        );
        viewer.destroy();
        check(!read().length, "disposed projection");
        summary.push([chunkSize, items.length, diag.rowRasterChunks]);
      }
      const { VenueEditor, createScene, createEditor } = await import(
        root + "/editor.js"
      );
      const { block } = await import(root + "/layout.js");
      const b = block("rows", "A", 0, 0, "a", {
        rows: 2,
        cols: 3,
        section: "左区",
        rotation: 30,
        letters: true,
      });
      const plan = {
        version: 1,
        id: "p",
        name: "p",
        metersPerUnit: 0.05,
        bands: [{ id: "a", name: "A", color: "#0000ff" }],
        areas: [{ id: "f", name: "F", elevation: 0, blocks: [b] }],
      };
      for (const facade of [false, true]) {
        const options = {
          theme: { text },
          formatText: ({ role }) => (role === "seatNumber" ? "周" : undefined),
          lod: { detailLabelMinScale: 0.1 },
        };
        const core = createEditor(plan);
        const ed = facade
          ? new VenueEditor({ ...options, container: host, data: plan })
          : createScene(core, options);
        if (facade) await ed.ready;
        else await ed.mount(host);
        await waitRaf();
        const read = () => ed.projectTextLabels().items;
        check(
          read().some((t) => t.text === "周") &&
            read().some((t) => t.text === "左区"),
          "editor " + JSON.stringify(read()),
        );
        if (!facade) {
          core.edit(() => {
            core.area.value.blocks[0].section = "右区";
          });
          await waitRaf();
          check(
            read().some((t) => t.text === "右区"),
            "edit",
          );
          core.undo();
          await waitRaf();
          check(
            read().some((t) => t.text === "左区"),
            "undo",
          );
        }
        let notified = 0;
        ed.onTextChange(() => notified++);
        ed.setTheme({ text: { section: { mode: "hidden" } } });
        ed.invalidateText({ entityIds: [b.id] });
        await waitRaf();
        check(
          !read().some((t) => t.role === "section") &&
            notified === 1 &&
            !ed.dirty,
          "editor updates",
        );
        ed.destroy();
      }
      return summary;
    },
    "/@fs" + resolve("packages/venue-engine/dist"),
  );
  assert.equal(result.length, 2);
  console.log("text roles: chunkSize, labels, raster chunks", result);
}
