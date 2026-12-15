/**
 * Textos de la pestaña Memoria para el tipo, las fechas y el origen de cada
 * dato. Sin React, para poder probarlos.
 */

import {
  personalDataKind,
  type PersonalDataField,
  type PersonalDataKind,
  type PersonalDataPastValue,
} from "../agent/personalData";

export const MEMORY_KIND_OPTIONS: ReadonlyArray<{ kind: PersonalDataKind; label: string; hint: string }> = [
  { kind: "stable", label: "Rasgo", hint: "Algo que sigue siendo cierto con el tiempo, como una lesión crónica o tu objetivo." },
  { kind: "event", label: "Hecho puntual", hint: "Algo que pasó un día concreto, como una molestia de ayer." },
  { kind: "preference", label: "Preferencia", hint: "Cómo te gusta que sean las cosas, como respuestas cortas." },
  { kind: "instruction", label: "Instrucción", hint: "Una orden que le diste tú al coach, como «avísame si me salto la proteína»." },
];

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];

/** «2026-12-12» → «12 dic 2026». Si no es una fecha, la devuelve tal cual. */
export function formatMemoryCivilDate(civilDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(civilDate);
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  if (!match || !month) return civilDate;
  return `${Number(match[3])} ${month} ${match[1]}`;
}

/** Instante ISO → día en la zona del dispositivo, o `null` si no se puede leer. */
export function formatMemoryInstant(instant: string | undefined): string | null {
  if (!instant) return null;
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return null;
  return formatMemoryCivilDate(civilDateFromLocalDate(date));
}

/** El día que marca el calendario del dispositivo, no el de UTC. */
export function civilDateFromLocalDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function memoryKindHint(field: Pick<PersonalDataField, "kind">): string {
  const kind = personalDataKind(field);
  return MEMORY_KIND_OPTIONS.find((option) => option.kind === kind)?.hint ?? "";
}

/** Quién escribió el valor actual y cuándo. `null` en los datos anteriores a guardarlo. */
export function memoryProvenanceText(field: Pick<PersonalDataField, "origin" | "recordedAt">): string | null {
  const when = formatMemoryInstant(field.recordedAt);
  const who = field.origin === "user"
    ? "Lo escribiste tú"
    : field.origin === "coach"
      ? "Lo guardó el coach"
      : field.origin === "consolidation"
        ? "Lo resumió el coach"
        : null;
  if (who && when) return `${who} el ${when}.`;
  if (who) return `${who}.`;
  if (when) return `Guardado el ${when}.`;
  return null;
}

/** Aviso cuando la conversación de la que salió el dato ya no existe. */
export function memorySourceText(field: Pick<PersonalDataField, "source">): string | null {
  return field.source?.status === "deleted"
    ? "La conversación de la que salió se ha borrado. El dato se conserva."
    : null;
}

export function memoryPastValueText(entry: PersonalDataPastValue): string {
  const until = formatMemoryInstant(entry.supersededAt);
  return until ? `«${entry.value}», hasta el ${until}` : `«${entry.value}»`;
}
