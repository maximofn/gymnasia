import { readFileSync } from "node:fs";

import fc from "fast-check";
import { afterEach, describe, expect, it } from "vitest";

import { AI_TRANSPARENCY_POLICY, composeAiSystemPrompt } from "./aiTransparency";
import { normalizeChatMessage } from "./chatModel";
import {
  appendCurrentDateContext,
  createCurrentDateContext,
  formatUtcOffset,
  messageDateLabel,
  stripMessageDateLabel,
  utcOffsetMinutes,
  withMessageDate,
} from "./currentDateContext";

const ORIGINAL_TZ = process.env.TZ;

/** Node vuelve a leer la zona cuando cambia `process.env.TZ`. */
function inZone<T>(timeZone: string, run: () => T): T {
  process.env.TZ = timeZone;
  try {
    return run();
  } finally {
    process.env.TZ = ORIGINAL_TZ;
  }
}

afterEach(() => {
  process.env.TZ = ORIGINAL_TZ;
});

describe("fecha de hoy para los asistentes", () => {
  it("da la fecha civil local en texto y en formato YYYY-MM-DD, con la zona del dispositivo", () => {
    inZone("Europe/Madrid", () => {
      const context = createCurrentDateContext(new Date(2026, 10, 23, 10, 0), "Europe/Madrid");
      expect(context).toContain("Hoy es lunes, 23 de noviembre de 2026 (2026-11-23) para el usuario.");
      expect(context).toContain("Zona horaria del dispositivo: Europe/Madrid (UTC+01:00).");
      expect(context).toContain("ayer");
      expect(context).toContain("hace dos semanas");
    });
  });

  it("si el motor no da el nombre de la zona, envía solo el desfase", () => {
    inZone("America/New_York", () => {
      expect(createCurrentDateContext(new Date(2026, 6, 1, 12), null))
        .toContain("Zona horaria del dispositivo: UTC-04:00.");
    });
  });

  it("pide preguntar cuando una fecha relativa es ambigua", () => {
    const context = createCurrentDateContext(new Date(2026, 10, 23, 10), "Europe/Madrid");
    expect(context).toContain("pregunta a qué día se refiere antes de guardar o consultar nada");
  });

  it("cambia de día justo a medianoche local, no a medianoche UTC, en una zona lejos de UTC", () => {
    inZone("Pacific/Auckland", () => {
      // A las 00:01 de Auckland todavía es el día anterior en UTC.
      const justAfter = new Date(2026, 10, 24, 0, 1);
      expect(justAfter.toISOString().slice(0, 10)).toBe("2026-11-23");
      expect(createCurrentDateContext(justAfter, "Pacific/Auckland"))
        .toContain("martes, 24 de noviembre de 2026 (2026-11-24)");
      expect(createCurrentDateContext(new Date(2026, 10, 23, 23, 59), "Pacific/Auckland"))
        .toContain("lunes, 23 de noviembre de 2026 (2026-11-23)");
    });
    inZone("America/Los_Angeles", () => {
      // A las 23:59 de Los Ángeles ya es el día siguiente en UTC.
      const justBefore = new Date(2026, 11, 31, 23, 59);
      expect(justBefore.toISOString().slice(0, 10)).toBe("2027-01-01");
      expect(createCurrentDateContext(justBefore, "America/Los_Angeles"))
        .toContain("jueves, 31 de diciembre de 2026 (2026-12-31)");
    });
    expect(createCurrentDateContext(new Date(2028, 1, 29, 12, 0), null)).toContain("martes, 29 de febrero de 2028 (2028-02-29)");
  });

  it("las instrucciones nunca llevan la hora, que rompería la caché en cada petición", () => {
    fc.assert(fc.property(
      fc.date({ min: new Date(2000, 0, 1), max: new Date(2100, 0, 1), noInvalidDate: true }),
      (now) => {
        const context = createCurrentDateContext(now, "Europe/Madrid");
        // Fuera del desfase «UTC+01:00» no aparece ninguna hora.
        return !/\d{1,2}:\d{2}/.test(context.replace(/UTC[+-]\d{2}:\d{2}/g, ""));
      },
    ));
  });

  it("property: para cualquier instante y zona, la fecha enviada es la fecha local del dispositivo", () => {
    const zones = ["UTC", "Europe/Madrid", "America/Los_Angeles", "Pacific/Auckland", "Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Kolkata"];
    fc.assert(fc.property(
      fc.date({ min: new Date(2000, 0, 1), max: new Date(2100, 0, 1), noInvalidDate: true }),
      fc.constantFrom(...zones),
      (now, zone) => inZone(zone, () => {
        const expected = new Intl.DateTimeFormat("en-CA", {
          timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
        }).format(now);
        return createCurrentDateContext(now, zone).includes(`(${expected}) para el usuario.`);
      }),
    ));
  });

  it("formatea el desfase horario con signo, horas y minutos", () => {
    expect(formatUtcOffset(0)).toBe("UTC+00:00");
    expect(formatUtcOffset(60)).toBe("UTC+01:00");
    expect(formatUtcOffset(-300)).toBe("UTC-05:00");
    expect(formatUtcOffset(330)).toBe("UTC+05:30");
    expect(formatUtcOffset(-570)).toBe("UTC-09:30");
    expect(formatUtcOffset(840)).toBe("UTC+14:00");
    expect(inZone("UTC", () => Object.is(utcOffsetMinutes(new Date()), 0))).toBe(true);
  });

  it("va tras las instrucciones fijas y antes del bloque de transparencia, que sigue cerrando el prompt", () => {
    const prompt = composeAiSystemPrompt(appendCurrentDateContext("Instrucciones fijas.", new Date(2026, 10, 23, 12), "Europe/Madrid"));
    expect(prompt.startsWith("Instrucciones fijas.\n\n## Fecha de hoy\n")).toBe(true);
    expect(prompt.endsWith(AI_TRANSPARENCY_POLICY)).toBe(true);
  });

  it("contrato: el cliente de Coach añade la fecha al prompt que comparten los tres proveedores", () => {
    const source = readFileSync(new URL("./providerToolClient.ts", import.meta.url), "utf8");
    expect(source.match(/appendCurrentDateContext\(/g)).toHaveLength(1);
    expect(source).toMatch(/const systemPrompt = composeAiSystemPrompt\(\s*appendCurrentDateContext\(/);
    // OpenAI, compatibles, Anthropic y Google leen la misma variable.
    expect(source.match(/systemPrompt\b/g)!.length).toBeGreaterThanOrEqual(6);
    expect(source.match(/composeAiSystemPrompt\(/g)).toHaveLength(1);
  });

  it("contrato: los dos asistentes de comida también reciben la fecha, y el clasificador sanitario no", () => {
    const estimator = readFileSync(new URL("./foodEstimatorClient.ts", import.meta.url), "utf8");
    expect(estimator).toMatch(/const systemPrompt = composeAiSystemPrompt\(\s*appendCurrentDateContext\(/);
    const text = readFileSync(new URL("./providerChatClient.ts", import.meta.url), "utf8");
    expect(text).toMatch(/surface === "personal-food-assistant"\s*\?\s*appendCurrentDateContext\(/);
  });

  it("contrato: Coach y los asistentes de comida fechan el historial que envían", () => {
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    expect(app).toContain("selectCoachContext(allHistory).map((message) => toDatedChatInput(message))");
    expect(app).toContain("excludeLocalDisclosureMessages(mcMessages).map((message) => toDatedChatInput(message))");
    expect(app).toContain("excludeLocalDisclosureMessages(nextMessages).map((message) => toDatedChatInput(message))");
    expect(app).not.toMatch(/\.map\(toChatInput\)/);
  });
});

describe("fecha y hora de cada mensaje del usuario", () => {
  it("los mensajes de hoy llevan la fecha y la hora en que se escribieron", () => {
    inZone("Europe/Madrid", () => {
      const now = new Date(2026, 11, 7, 20, 0);
      expect(messageDateLabel(new Date(2026, 11, 7, 0, 5).toISOString(), 60))
        .toBe("[Escrito el 7 de diciembre de 2026 a las 00:05]");
    });
  });

  it("el cambio de hora de verano no parece un viaje: la marca no lleva zona", () => {
    inZone("Europe/Madrid", () => {
      // Junio en Madrid es UTC+02:00 aunque hoy, en invierno, sea UTC+01:00.
      expect(messageDateLabel(new Date(2026, 5, 15, 9, 30).toISOString(), 120))
        .toBe("[Escrito el 15 de junio de 2026 a las 09:30]");
    });
  });

  it("regresión: «ayer» escrito un lunes llega con la fecha de ese lunes, no con la de hoy", () => {
    inZone("Europe/Madrid", () => {
      const monday = new Date(2026, 11, 7, 9, 30);
      const now = new Date(2026, 11, 13, 18, 0);
      const dated = withMessageDate(
        { role: "user" as const, content: "Ayer pesé 80 kg", created_at: monday.toISOString(), utc_offset_minutes: 60 },
      );
      expect(dated.content).toBe("[Escrito el 7 de diciembre de 2026 a las 09:30] Ayer pesé 80 kg");
    });
  });

  it("usa la zona en que se escribió y la muestra si el usuario cambió de huso", () => {
    inZone("Europe/Madrid", () => {
      // 02:00 del día 8 en Madrid son las 20:00 del día 7 en Nueva York.
      const createdAt = new Date(Date.UTC(2026, 11, 8, 1, 0)).toISOString();
      const now = new Date(2026, 11, 13, 12);
      expect(messageDateLabel(createdAt, -300)).toBe("[Escrito el 7 de diciembre de 2026 a las 20:00 (UTC-05:00)]");
      expect(messageDateLabel(createdAt, 60)).toBe("[Escrito el 8 de diciembre de 2026 a las 02:00]");
    });
  });

  it("los mensajes antiguos sin desfase guardado se fechan en la zona actual, sin mostrarla", () => {
    inZone("Europe/Madrid", () => {
      const createdAt = new Date(Date.UTC(2026, 11, 8, 1, 0)).toISOString();
      expect(messageDateLabel(createdAt, undefined))
        .toBe("[Escrito el 8 de diciembre de 2026 a las 02:00]");
    });
  });

  it("solo marca al usuario y deja intactas las respuestas del asistente y las fechas ilegibles", () => {
    const now = new Date(2026, 11, 13, 12);
    const old = new Date(2026, 11, 1, 12).toISOString();
    const assistant = { role: "assistant" as const, content: "Anotado.", created_at: old };
    expect(withMessageDate(assistant)).toBe(assistant);
    const broken = { role: "user" as const, content: "hola", created_at: "no es una fecha" };
    expect(withMessageDate(broken)).toBe(broken);
  });

  it("en Google, la marca va también como primera parte del contenido guardado", () => {
    inZone("Europe/Madrid", () => {
      const now = new Date(2026, 11, 13, 12);
      const dated = withMessageDate({
        role: "user" as const,
        content: "foto",
        created_at: new Date(2026, 11, 10, 12).toISOString(),
        utc_offset_minutes: 60,
        googleInput: [{ type: "image", data: "AAA", mime_type: "image/jpeg" }],
      });
      expect(dated.googleInput).toEqual([
        { type: "text", text: "[Escrito el 10 de diciembre de 2026 a las 12:00]" },
        { type: "image", data: "AAA", mime_type: "image/jpeg" },
      ]);
    });
  });

  it("el proveedor simulado ve el texto tal como lo escribió el usuario", () => {
    expect(stripMessageDateLabel("[Escrito el 7 de diciembre de 2026 a las 09:30] Ayer pesé 80 kg")).toBe("Ayer pesé 80 kg");
    expect(stripMessageDateLabel("[nota] sin marca")).toBe("[nota] sin marca");
  });

  it("property: la marca es la fecha y la hora civiles del instante en su zona", () => {
    inZone("Europe/Madrid", () => {
      fc.assert(fc.property(
        fc.date({ min: new Date(2020, 0, 1), max: new Date(2030, 0, 1), noInvalidDate: true }),
        fc.integer({ min: -12 * 60, max: 14 * 60 }).map((minutes) => minutes - (minutes % 15)),
        (created, offset) => {
          const label = messageDateLabel(created.toISOString(), offset);
          const shifted = new Date(created.getTime() + offset * 60_000);
          const time = shifted.toISOString().slice(11, 16);
          return label !== null
            && label.startsWith(`[Escrito el ${shifted.getUTCDate()} de `)
            && label.includes(`${shifted.getUTCFullYear()} a las ${time}`);
        },
      ));
    });
  });

  it("el desfase se conserva al recargar y se descarta si no es válido", () => {
    const base = { id: "m", role: "user", content: "hola", created_at: "2026-12-13T10:00:00.000Z" };
    expect(normalizeChatMessage({ ...base, utc_offset_minutes: -300 } as never, 0).utc_offset_minutes).toBe(-300);
    expect(normalizeChatMessage({ ...base, utc_offset_minutes: 5000 } as never, 0).utc_offset_minutes).toBeUndefined();
    expect(normalizeChatMessage({ ...base, utc_offset_minutes: "60" } as never, 0).utc_offset_minutes).toBeUndefined();
    expect(normalizeChatMessage(base as never, 0)).not.toHaveProperty("utc_offset_minutes");
  });
});
