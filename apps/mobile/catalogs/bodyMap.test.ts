import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("../runtimeEnvironment", () => ({
  scopedStorageKey: (key: string) => `test:${key}`,
}));

import {
  BODY_FIT_VIEW, BODY_MAX_ZOOM, bodyPointAt, bodyRegionAt, bodyRegionFilter, bodyRegionFromFilter,
  bodyViewBox, muscleFilterLabel, muscleFilterOptions, muscleGroupsForFilter, panBodyView, zoomBodyView,
} from "./bodyMap";
import { BODY_DRAWINGS } from "./bodyMapShapes";

const size = { width: 360, height: 420 };
const front = BODY_DRAWINGS.male.front;
const drawings = Object.values(BODY_DRAWINGS).flatMap((sides) => Object.values(sides));

describe("filtros de músculo", () => {
  it("agrupa los nombres repetidos, suma sus ejercicios y deja al final lo que no está en el cuerpo", () => {
    expect(muscleFilterOptions([
      { value: "cardio", count: 17 }, { value: "hombro", count: 38 }, { value: "Hombros", count: 104 }, { value: "pecho", count: 149 },
    ])).toEqual([
      { value: "region:chest", label: "Pecho", count: 149 },
      { value: "region:deltoids", label: "Hombros", count: 142 },
      { value: "cardio", label: "Cardio", count: 17 },
    ]);
  });

  it("traduce cada filtro a sus nombres del catálogo", () => {
    expect(muscleGroupsForFilter("all")).toEqual([]);
    expect(muscleGroupsForFilter("cardio")).toEqual(["cardio"]);
    expect(muscleGroupsForFilter("region:lower-back")).toEqual(["zona lumbar", "espalda baja"]);
    expect(muscleFilterLabel("region:chest")).toBe("Pecho");
    expect(muscleFilterLabel("cardio")).toBe("Cardio");
    expect(muscleFilterLabel("all")).toBeNull();
    expect(bodyRegionFromFilter("cardio")).toBeNull();
    expect(bodyRegionFromFilter(bodyRegionFilter("biceps"))).toBe("biceps");
  });

  it("no pierde ejercicios del catálogo real y solo deja fuera del cuerpo los grupos conocidos", () => {
    const directory = join(dirname(fileURLToPath(import.meta.url)), "../../../ejercicios");
    const counts = new Map<string, number>();
    for (const file of readdirSync(directory).filter((name) => name.endsWith(".json"))) {
      const group = JSON.parse(readFileSync(join(directory, file), "utf8")).muscle_group;
      if (typeof group === "string") counts.set(group, (counts.get(group) ?? 0) + 1);
    }
    const options = muscleFilterOptions([...counts].map(([value, count]) => ({ value, count })));
    expect(options.reduce((sum, option) => sum + option.count, 0)).toBe([...counts.values()].reduce((a, b) => a + b, 0));
    expect(options.filter((option) => !bodyRegionFromFilter(option.value)).map((option) => option.value).sort())
      .toEqual(["cardio", "cuerpo completo", "flexores de cadera", "pierna"]);
  });
});

describe("cuerpo", () => {
  it("todas las zonas con ejercicios se pueden tocar en las dos figuras", () => {
    for (const sides of Object.values(BODY_DRAWINGS)) {
      const regions = new Set(Object.values(sides).flatMap((drawing) => drawing.shapes.map((shape) => shape.region)));
      regions.delete(null);
      expect(regions.size).toBe(16);
    }
  });

  it("acierta dentro del músculo y elige el más cercano si el dedo cae al lado", () => {
    for (const drawing of drawings) {
      for (const shape of drawing.shapes) {
        if (!shape.region) continue;
        const near = bodyRegionAt({ x: shape.outline[0], y: shape.outline[1] }, drawing, 3);
        expect(near).toBe(shape.region);
      }
    }
    expect(bodyRegionAt({ x: 283, y: 800 }, front, 0)).toBe("quadriceps");
    expect(bodyRegionAt({ x: 20, y: 120 }, front, 30)).toBeNull();
  });

  it("amplía manteniendo fijo el punto bajo los dedos", () => {
    const focus = { x: 200, y: 190 };
    const before = bodyPointAt(focus, BODY_FIT_VIEW, front.box, size);
    const zoomed = zoomBodyView(BODY_FIT_VIEW, 3, focus, front.box, size);
    const after = bodyPointAt(focus, zoomed, front.box, size);
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 5);
  });

  it("limita el zoom y no deja arrastrar el cuerpo fuera de la vista", () => {
    const focus = { x: 0, y: 0 };
    expect(zoomBodyView(BODY_FIT_VIEW, 99, focus, front.box, size).zoom).toBe(BODY_MAX_ZOOM);
    expect(zoomBodyView({ zoom: 2, x: 50, y: 80 }, 0.1, focus, front.box, size)).toEqual(BODY_FIT_VIEW);
    expect(panBodyView(BODY_FIT_VIEW, 500, 500, front.box, size)).toEqual(BODY_FIT_VIEW);
    const dragged = panBodyView({ zoom: 4, x: 0, y: 0 }, 9999, 9999, front.box, size);
    const [x, y] = bodyViewBox(dragged, front.box, size).split(" ").map(Number);
    expect(x).toBeGreaterThanOrEqual(front.box[0] - 0.01);
    expect(y).toBeGreaterThanOrEqual(front.box[1] - 0.01);
  });
});
