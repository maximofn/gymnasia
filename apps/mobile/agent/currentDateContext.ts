/**
 * Fecha de hoy para los asistentes (GYM-270, ticket para que Coach lea un
 * periodo de fechas de una vez, y GYM-268, ticket para que Coach sepa la fecha
 * de hoy). Sin ella, el modelo interpreta «ayer» o «este mes» con la fecha que
 * cree recordar de su entrenamiento y guarda o consulta un día equivocado.
 *
 * Las instrucciones llevan la fecha civil local y la zona horaria del
 * dispositivo, que cambian como mucho una vez al día o al viajar. La hora no va
 * ahí: cambiaría en cada petición y, al estar delante del historial, rompería la
 * caché de prompts entera. Va en cada mensaje del usuario, que lleva delante la
 * fecha y la hora en que se escribió: esa marca no cambia nunca, así que el
 * historial sigue siendo un prefijo estable, y la del último mensaje es la hora
 * actual.
 */
import { localDateKey } from "../measurements/measurementContract";

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"] as const;
const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
] as const;

/** Los desfases reales van de UTC-12:00 a UTC+14:00. */
const MAX_UTC_OFFSET_MINUTES = 14 * 60;

/** Nombre IANA de la zona del dispositivo («Europe/Madrid»), o null si el motor no lo da. */
export function deviceTimeZone(): string | null {
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : null;
  } catch {
    return null;
  }
}

/** Minutos que la hora local va por delante de UTC en ese instante (Madrid en invierno: 60). */
export function utcOffsetMinutes(date: Date): number {
  // `getTimezoneOffset` devuelve -0 en UTC; se normaliza a 0.
  return -date.getTimezoneOffset() || 0;
}

export function isValidUtcOffsetMinutes(value: unknown): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && Math.abs(value) <= MAX_UTC_OFFSET_MINUTES;
}

export function formatUtcOffset(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const absolute = Math.abs(offsetMinutes);
  const hours = `${Math.floor(absolute / 60)}`.padStart(2, "0");
  const minutes = `${absolute % 60}`.padStart(2, "0");
  return `UTC${sign}${hours}:${minutes}`;
}

function spokenDate(weekday: number, day: number, month: number, year: number): string {
  return `${WEEKDAYS[weekday]}, ${day} de ${MONTHS[month]} de ${year}`;
}

export function createCurrentDateContext(
  now: Date = new Date(),
  timeZone: string | null = deviceTimeZone(),
): string {
  const offset = formatUtcOffset(utcOffsetMinutes(now));
  const zone = timeZone ? `${timeZone} (${offset})` : offset;
  return [
    "## Fecha de hoy",
    "",
    `Hoy es ${spokenDate(now.getDay(), now.getDate(), now.getMonth(), now.getFullYear())} (${localDateKey(now)}) para el usuario. ` +
      `Zona horaria del dispositivo: ${zone}.`,
    "",
    "Usa esta fecha para interpretar «hoy», «ayer», «el martes», «esta semana», «el mes pasado», «hace dos semanas» " +
      "y cualquier otra fecha relativa, y para calcular las fechas que pases a las herramientas. " +
      "Cada mensaje del usuario empieza con la fecha y la hora locales en que lo escribió, entre corchetes; " +
      "la del último mensaje es la hora actual. Interpreta las fechas relativas de cada mensaje respecto al día en que se escribió, " +
      "no respecto a hoy. Esas marcas las pone la app: no las copies en tus respuestas. " +
      "Un día de la semana dicho en pasado («el viernes», «el viernes pasado») es el más reciente anterior a hoy, " +
      "salvo que coincida con el día de la semana de hoy: «el martes» dicho un martes puede ser hoy o hace una semana. " +
      "En ese caso, y siempre que una fecha relativa pueda referirse de verdad a más de un día, " +
      "pregunta a qué día se refiere antes de guardar o consultar nada.",
  ].join("\n");
}

/** Añade la fecha de hoy tras las instrucciones fijas, que siguen siendo un prefijo estable. */
export function appendCurrentDateContext(
  basePrompt: string,
  now: Date = new Date(),
  timeZone: string | null = deviceTimeZone(),
): string {
  const base = basePrompt.trim();
  const context = createCurrentDateContext(now, timeZone);
  return base ? `${base}\n\n${context}` : context;
}

/**
 * Etiqueta «[Escrito el 7 de diciembre de 2026 a las 10:42]» de un
 * mensaje del usuario, o null si su fecha no se puede leer.
 *
 * Se calcula en la zona en que se escribió el mensaje, si se guardó su desfase;
 * si no (mensajes anteriores a GYM-268), en la zona actual del dispositivo.
 * Cuando el desfase guardado no coincide con el de la zona actual, la etiqueta
 * lo incluye para que el modelo vea que el usuario cambió de huso. Fuera de ese
 * caso, la etiqueta de un mensaje es siempre la misma y no rompe la caché.
 */
export function messageDateLabel(
  createdAt: string | undefined,
  storedUtcOffsetMinutes: number | undefined,
): string | null {
  if (typeof createdAt !== "string") return null;
  const instant = Date.parse(createdAt);
  if (!Number.isFinite(instant)) return null;
  const hasStoredOffset = isValidUtcOffsetMinutes(storedUtcOffsetMinutes);
  const offset = hasStoredOffset ? storedUtcOffsetMinutes : utcOffsetMinutes(new Date(instant));
  // Desplazar el instante y leerlo en UTC da la fecha y la hora civiles en esa zona.
  const local = new Date(instant + offset * 60_000);
  const time = `${`${local.getUTCHours()}`.padStart(2, "0")}:${`${local.getUTCMinutes()}`.padStart(2, "0")}`;
  // Se compara con el desfase que tenía la zona actual en ese instante, no con
  // el de ahora: así el cambio de hora de verano no parece un viaje ni cambia
  // la marca dos veces al año.
  const zone = hasStoredOffset && offset !== utcOffsetMinutes(new Date(instant)) ? ` (${formatUtcOffset(offset)})` : "";
  // Sin día de la semana: con «martes» en la marca, un modelo daba por resuelto
  // «el martes» dicho un martes en vez de preguntar (evals de GYM-268).
  const date = `${local.getUTCDate()} de ${MONTHS[local.getUTCMonth()]} de ${local.getUTCFullYear()}`;
  return `[Escrito el ${date} a las ${time}${zone}]`;
}

const MESSAGE_DATE_LABEL = /^\[Escrito el [^\]\n]*\]\s*/u;

/** Quita la marca de fecha que puso la app, para quien necesite el texto tal como lo escribió el usuario. */
export function stripMessageDateLabel(content: string): string {
  return content.replace(MESSAGE_DATE_LABEL, "");
}

type DatableMessage = {
  role: "user" | "assistant" | "system";
  content: string;
  created_at?: string;
  utc_offset_minutes?: number;
  googleInput?: Array<Record<string, unknown> & { type: string }>;
};

/**
 * Antepone a cada mensaje del usuario la fecha y la hora en que se escribió.
 * Las respuestas del asistente no cambian.
 */
export function withMessageDate<T extends DatableMessage>(message: T): T {
  if (message.role !== "user") return message;
  const label = messageDateLabel(message.created_at, message.utc_offset_minutes);
  if (!label) return message;
  return {
    ...message,
    content: `${label} ${message.content}`,
    ...(message.googleInput
      ? { googleInput: [{ type: "text", text: label }, ...message.googleInput] }
      : {}),
  };
}
