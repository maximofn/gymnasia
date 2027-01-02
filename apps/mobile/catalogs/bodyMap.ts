import { normalizeExerciseCatalogSearch } from "./exerciseCatalogRuntime";
import type { BodyBox, BodyDrawing, BodyRegionId } from "./bodyMapShapes";

export type { BodyFigure, BodyRegionId } from "./bodyMapShapes";

export type MuscleGroupCount = { value: string; count: number };
export type MuscleFilterOption = { value: string; label: string; count: number };

/**
 * Zonas del cuerpo que se pueden tocar y nombres del catálogo que agrupa cada una.
 * El catálogo llama de varias formas al mismo músculo («hombro», «hombros»…).
 * Los nombres que no están aquí («cardio», «cuerpo completo»…) no tienen un sitio
 * claro en el cuerpo y solo se eligen desde la lista.
 */
const REGIONS: ReadonlyArray<{ id: BodyRegionId; label: string; groups: readonly string[] }> = [
  { id: "chest", label: "Pecho", groups: ["pecho", "pecho superior", "serrato anterior"] },
  { id: "upper-back", label: "Espalda", groups: ["espalda", "espalda alta", "espalda superior", "dorsales", "romboides"] },
  { id: "deltoids", label: "Hombros", groups: ["hombros", "hombro", "hombro posterior", "deltoides", "deltoides posteriores", "manguito rotador"] },
  { id: "biceps", label: "Bíceps", groups: ["bíceps"] },
  { id: "triceps", label: "Tríceps", groups: ["tríceps"] },
  { id: "forearm", label: "Antebrazos", groups: ["antebrazos", "antebrazo", "extensores del antebrazo", "muñecas"] },
  { id: "abs", label: "Abdomen", groups: ["abdomen", "abdominales", "core"] },
  { id: "obliques", label: "Oblicuos", groups: ["oblicuos"] },
  { id: "trapezius", label: "Trapecio", groups: ["trapecio", "trapecios", "elevador de la escápula"] },
  { id: "lower-back", label: "Zona lumbar", groups: ["zona lumbar", "espalda baja"] },
  { id: "gluteal", label: "Glúteos", groups: ["glúteos"] },
  { id: "quadriceps", label: "Cuádriceps", groups: ["cuádriceps"] },
  { id: "hamstring", label: "Isquiotibiales", groups: ["isquiotibiales"] },
  { id: "adductors", label: "Aductores", groups: ["aductores"] },
  { id: "calves", label: "Gemelos", groups: ["gemelos", "tobillos"] },
  { id: "tibialis", label: "Tibiales", groups: ["tibiales"] },
];

const REGION_PREFIX = "region:";
const regionByGroup = new Map(
  REGIONS.flatMap((region) => region.groups.map((group) => [normalizeExerciseCatalogSearch(group), region.id] as const)),
);

export function bodyRegionFilter(id: BodyRegionId): string {
  return `${REGION_PREFIX}${id}`;
}

export function bodyRegionFromFilter(filter: string): BodyRegionId | null {
  return REGIONS.find((region) => bodyRegionFilter(region.id) === filter)?.id ?? null;
}

/** Nombres del catálogo que abarca un filtro del selector; vacío significa «todos». */
export function muscleGroupsForFilter(filter: string): readonly string[] {
  if (!filter || filter === "all") return [];
  return REGIONS.find((region) => bodyRegionFilter(region.id) === filter)?.groups ?? [filter];
}

const capitalize = (value: string) => value.charAt(0).toLocaleUpperCase("es") + value.slice(1);

/** Nombre visible del filtro, aunque el catálogo no tenga ejercicios para él; null es «todos». */
export function muscleFilterLabel(filter: string): string | null {
  if (!filter || filter === "all") return null;
  return REGIONS.find((region) => bodyRegionFilter(region.id) === filter)?.label ?? capitalize(filter);
}

/** Una opción por zona con ejercicios y, detrás, los nombres que no están en el cuerpo. */
export function muscleFilterOptions(groups: readonly MuscleGroupCount[]): MuscleFilterOption[] {
  const totals = new Map<BodyRegionId, number>();
  const others: MuscleFilterOption[] = [];
  for (const { value, count } of groups) {
    const region = regionByGroup.get(normalizeExerciseCatalogSearch(value));
    if (region) totals.set(region, (totals.get(region) ?? 0) + count);
    else others.push({ value, label: capitalize(value), count });
  }
  return [
    ...REGIONS.filter((region) => totals.has(region.id)).map((region) => ({
      value: bodyRegionFilter(region.id), label: region.label, count: totals.get(region.id) ?? 0,
    })),
    ...others,
  ];
}

export const BODY_MAX_ZOOM = 4;
/** x, y: desplazamiento del centro de la vista en unidades del dibujo. */
export type BodyView = { zoom: number; x: number; y: number };
export type BodyStageSize = { width: number; height: number };
type Point = { x: number; y: number };
export const BODY_FIT_VIEW: BodyView = { zoom: 1, x: 0, y: 0 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Píxeles de pantalla por unidad del dibujo. */
export function bodyScale(box: BodyBox, size: BodyStageSize, zoom: number): number {
  return Math.min(size.width / box[2], size.height / box[3]) * zoom;
}

function clampView(view: BodyView, box: BodyBox, size: BodyStageSize): BodyView {
  const zoom = clamp(view.zoom, 1, BODY_MAX_ZOOM);
  const scale = bodyScale(box, size, zoom);
  const maxX = Math.max(0, (box[2] - size.width / scale) / 2);
  const maxY = Math.max(0, (box[3] - size.height / scale) / 2);
  // «+ 0» evita un cero negativo cuando no hay margen.
  return { zoom, x: clamp(view.x, -maxX, maxX) + 0, y: clamp(view.y, -maxY, maxY) + 0 };
}

export function bodyViewBox(view: BodyView, box: BodyBox, size: BodyStageSize): string {
  const scale = bodyScale(box, size, view.zoom);
  const width = size.width / scale;
  const height = size.height / scale;
  return [box[0] + box[2] / 2 + view.x - width / 2, box[1] + box[3] / 2 + view.y - height / 2, width, height]
    .map((value) => value.toFixed(2)).join(" ");
}

export function bodyPointAt(point: Point, view: BodyView, box: BodyBox, size: BodyStageSize): Point {
  const scale = bodyScale(box, size, view.zoom);
  return {
    x: box[0] + box[2] / 2 + view.x + (point.x - size.width / 2) / scale,
    y: box[1] + box[3] / 2 + view.y + (point.y - size.height / 2) / scale,
  };
}

export function panBodyView(view: BodyView, dx: number, dy: number, box: BodyBox, size: BodyStageSize): BodyView {
  const scale = bodyScale(box, size, view.zoom);
  return clampView({ ...view, x: view.x - dx / scale, y: view.y - dy / scale }, box, size);
}

/** Amplía sin mover lo que hay bajo `focus` (los dedos, el ratón o el centro). */
export function zoomBodyView(view: BodyView, zoom: number, focus: Point, box: BodyBox, size: BodyStageSize): BodyView {
  const next = { ...view, zoom: clamp(zoom, 1, BODY_MAX_ZOOM) };
  const before = bodyPointAt(focus, view, box, size);
  const after = bodyPointAt(focus, next, box, size);
  return clampView({ ...next, x: next.x + before.x - after.x, y: next.y + before.y - after.y }, box, size);
}

/** Zona bajo el punto o, si cae fuera, la más cercana dentro de la tolerancia. */
export function bodyRegionAt(point: Point, drawing: BodyDrawing, tolerance: number): BodyRegionId | null {
  let nearest: BodyRegionId | null = null;
  let nearestDistance = tolerance;
  for (const { region, outline } of drawing.shapes) {
    if (!region) continue;
    let inside = false;
    let distance = Number.POSITIVE_INFINITY;
    for (let i = 0, j = outline.length - 2; i < outline.length; j = i, i += 2) {
      const ax = outline[j], ay = outline[j + 1], bx = outline[i], by = outline[i + 1];
      if ((ay > point.y) !== (by > point.y) && point.x < ((bx - ax) * (point.y - ay)) / (by - ay) + ax) inside = !inside;
      const length = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = length ? clamp(((point.x - ax) * (bx - ax) + (point.y - ay) * (by - ay)) / length, 0, 1) : 0;
      distance = Math.min(distance, Math.hypot(point.x - ax - t * (bx - ax), point.y - ay - t * (by - ay)));
    }
    if (inside) return region;
    if (distance <= nearestDistance) {
      nearest = region;
      nearestDistance = distance;
    }
  }
  return nearest;
}
