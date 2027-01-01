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
      // The same hooks must work with the low-level scene, facade, and Viewer.
      for (const kind of ["scene", "facade", "viewer", "no-cache"]) {
        const calls = { canvas: 0, vector: 0, selected: 0 };
        let first;
        const renderHooks = {
          drawSeatCanvas({ seat, ctx }) {
            calls.canvas++;
            first ??= seat.id;
            if (seat.columnIndex === 1) return false;
            ctx.fillStyle = "#ff0088";
            ctx.fillRect(seat.x - 6, seat.y - 6, 12, 12);
            return true;
          },
          drawSeat({ seat, graphics }) {
            calls.vector++;
            if (seat.columnIndex === 1) return false;
            graphics.rect(seat.x - 6, seat.y - 6, 12, 12).fill("#ff0088");
            return true;
          },
          drawSelection({ selected, seat, graphics }) {
            check(selected && seat.id === first, "unexpected selection");
            calls.selected++;
            graphics.circle(seat.x, seat.y, 5).fill("#00ff00");
            return true;
          },
        };
        const options = {
          renderHooks,
          camera: { maxScale: 1.5 },
          maxResolution: 1,
          theme: { text },
          lod: {
            overviewMinSeats: 2000,
            overviewMaxScale: 20,
            detailLabelMinScale: 0.1,
          },
          cacheBudget: { rowBytes: kind === "no-cache" ? 0 : 524288 },
        };
        const core = createEditor(plan);
        const facade = kind === "facade",
          isViewer = kind === "viewer";
        const ed = facade
          ? new VenueEditor({ ...options, container: host, data: plan })
          : isViewer
            ? createSceneViewer(
                (await import(root + "/index.js")).toVenueDocument(plan),
                { ...options, chunkSize: 3 },
              )
            : createScene(core, options);
        try {
          if (facade) await ed.ready;
          else await ed.mount(host);
          await waitRaf();
          const debug = () => kind + " " + JSON.stringify(calls);
          if (kind === "no-cache") {
            check(
              !calls.canvas &&
                calls.vector >= 6 &&
                !ed.textureBudget().rowBytes,
              debug(),
            );
            continue;
          }
          check(calls.canvas >= 6, debug());
          if (!isViewer) {
            const bytes = ed.textureBudget().rowBytes;
            check(bytes > 0 && bytes <= 524288, debug());
            const before = calls.canvas;
            ed.setTheme({ seat: { size: 13 } });
            await waitRaf();
            check(calls.canvas > before, "theme did not invalidate " + debug());
            const items = ed.projectTextLabels().items;
            check(
              items.filter((x) => x.role === "autoRow").length === 2 &&
                items.some((x) => x.text === "左区"),
              "row labels " + JSON.stringify(items),
            );
          }
          if (facade) continue;
          const target = isViewer ? ed : core;
          target.select([first]);
          await waitRaf();
          check(calls.selected > 0 && calls.vector > 0, debug());
          if (!isViewer)
            check(
              ed.textureBudget().rowBytes === 0,
              "selected texture retained",
            );
          const before = calls.canvas;
          target.select([]);
          await waitRaf();
          check(calls.canvas > before, "unselect " + debug());
          if (!isViewer) {
            const prev = calls.canvas;
            core.edit(() => {
              core.area.value.blocks[0].rotation = 12;
            });
            await waitRaf();
            check(calls.canvas > prev, "edit " + debug());
            core.undo();
            await waitRaf();
            check(core.area.value.blocks[0].rotation === 30, "undo");
          }
        } finally {
          ed.destroy();
          core.destroy();
        }
      }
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
