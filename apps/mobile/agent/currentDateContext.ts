/**
 * Fecha de hoy para los asistentes (GYM-270, ticket para que Coach lea un
 * periodo de fechas de una vez, y GYM-268, ticket para que Coach sepa la fecha
 * de hoy). Sin ella, el modelo interpreta «ayer» o «este mes» con la fecha que
 * cree recordar de su entrenamiento y guarda o consulta un día equivocado.
 *
 * Se envía la fecha civil local y la zona horaria del dispositivo, nunca la
 * hora: la hora cambiaría en cada petición y rompería la caché de prompts. La
 * zona sí cambia poco, y sirve para que el modelo no se líe cuando el usuario
 * viaja entre husos. Se calcula en cada petición, así que una conversación que
 * cruza la medianoche recibe la fecha nueva.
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
      "Los mensajes del usuario escritos otro día empiezan con esa fecha entre corchetes: interpreta sus fechas relativas " +
      "respecto al día en que se escribieron, no respecto a hoy. " +
      "Un día de la semana dicho en pasado («el viernes», «el viernes pasado») es el más reciente anterior a hoy. " +
      "Solo si una fecha relativa puede referirse de verdad a más de un día (por ejemplo, «el martes» dicho un martes: hoy o hace una semana), " +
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
 * Etiqueta «[Escrito el lunes, 7 de diciembre de 2026]» para un mensaje de otro
 * día, o null si se escribió hoy o su fecha no se puede leer.
 *
 * El día se calcula en la zona en que se escribió el mensaje, si se guardó su
 * desfase; si no (mensajes anteriores a GYM-268), en la zona actual del
 * dispositivo. Cuando el desfase guardado no coincide con el de ahora, la
 * etiqueta lo incluye para que el modelo vea que el usuario cambió de huso.
 */
export function messageDateLabel(
  createdAt: string | undefined,
  storedUtcOffsetMinutes: number | undefined,
  now: Date = new Date(),
): string | null {
  if (typeof createdAt !== "string") return null;
  const instant = Date.parse(createdAt);
  if (!Number.isFinite(instant)) return null;
  const hasStoredOffset = isValidUtcOffsetMinutes(storedUtcOffsetMinutes);
  const offset = hasStoredOffset ? storedUtcOffsetMinutes : utcOffsetMinutes(new Date(instant));
  // Desplazar el instante y leerlo en UTC da la fecha civil en esa zona.
  const local = new Date(instant + offset * 60_000);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();
  const key = `${`${year}`.padStart(4, "0")}-${`${month + 1}`.padStart(2, "0")}-${`${day}`.padStart(2, "0")}`;
  if (key === localDateKey(now)) return null;
  const zone = hasStoredOffset && offset !== utcOffsetMinutes(now) ? `, ${formatUtcOffset(offset)}` : "";
  return `[Escrito el ${spokenDate(local.getUTCDay(), day, month, year)}${zone}]`;
}

type DatableMessage = {
  role: "user" | "assistant" | "system";
  content: string;
  created_at?: string;
  utc_offset_minutes?: number;
  googleInput?: Array<Record<string, unknown> & { type: string }>;
};

/**
 * Antepone la fecha a los mensajes del usuario escritos otro día. Los de hoy y
 * las respuestas del asistente no cambian, así que el historial solo varía
 * cuando cambia el día, igual que el bloque de la fecha de hoy.
 */
export function withMessageDate<T extends DatableMessage>(message: T, now: Date = new Date()): T {
  if (message.role !== "user") return message;
  const label = messageDateLabel(message.created_at, message.utc_offset_minutes, now);
  if (!label) return message;
  return {
    ...message,
    content: `${label} ${message.content}`,
    ...(message.googleInput
      ? { googleInput: [{ type: "text", text: label }, ...message.googleInput] }
      : {}),
  };
}
