import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ALERT_SOUND_TIMEOUT_MS,
  createAlertSound,
  type AlertSoundPlayer,
  type AlertSoundStatus,
} from "./alertSound";

function setup({ playError }: { playError?: Error } = {}) {
  const log: string[] = [];
  const listeners = new Map<string, (status: AlertSoundStatus) => void>();
  const configureAudio = vi.fn(async () => { log.push("configure"); });
  const sound = createAlertSound<string>({
    configureAudio,
    setAudioActive: async (active) => { log.push(`active:${active}`); },
    createPlayer: (asset): AlertSoundPlayer => {
      log.push(`create:${asset}`);
      return {
        volume: 0,
        play: () => {
          log.push(`play:${asset}`);
          if (playError) throw playError;
        },
        pause: () => { log.push(`pause:${asset}`); },
        remove: () => { log.push(`remove:${asset}`); },
        release: () => { log.push(`release:${asset}`); },
        addListener: (_event, listener) => {
          listeners.set(asset, listener);
          return { remove: () => { log.push(`unsubscribe:${asset}`); } };
        },
      };
    },
  });
  return { sound, log, listeners, configureAudio };
}

const RELEASED = (asset: string) => [
  `unsubscribe:${asset}`, `pause:${asset}`, `remove:${asset}`, `release:${asset}`,
];

describe("alertSound", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("prepara el audio antes de crear y reproducir el aviso", async () => {
    const { sound, log } = setup();
    await sound.play("bell");
    expect(log).toEqual(["active:true", "configure", "create:bell", "play:bell"]);
  });

  it("libera el reproductor una sola vez al terminar", async () => {
    const { sound, log, listeners } = setup();
    await sound.play("bell");
    listeners.get("bell")?.({ didJustFinish: false });
    expect(log).not.toContain("release:bell");
    log.length = 0;
    listeners.get("bell")?.({ didJustFinish: true });
    listeners.get("bell")?.({ didJustFinish: true });
    sound.stop();
    vi.advanceTimersByTime(ALERT_SOUND_TIMEOUT_MS);
    expect(log).toEqual(RELEASED("bell"));
  });

  it("libera el anterior y reactiva el audio al encadenar avisos", async () => {
    const { sound, log } = setup();
    await sound.play("bell");
    log.length = 0;
    await sound.play("beep");
    expect(log).toEqual([
      ...RELEASED("bell"), "active:false", "active:true", "configure", "create:beep", "play:beep",
    ]);
  });

  it("no reproduce un aviso sustituido mientras se preparaba", async () => {
    const { sound, log } = setup();
    await Promise.all([sound.play("bell"), sound.play("beep")]);
    expect(log.filter((entry) => entry.startsWith("create:"))).toEqual(["create:beep"]);
  });

  it("no reproduce nada si se detiene durante la preparación", async () => {
    const { sound, log } = setup();
    const pending = sound.play("bell");
    sound.stop();
    await pending;
    expect(log).not.toContain("create:bell");
  });

  it("suelta el foco de audio si el aviso nunca termina", async () => {
    const { sound, log } = setup();
    await sound.play("bell");
    log.length = 0;
    vi.advanceTimersByTime(ALERT_SOUND_TIMEOUT_MS);
    expect(log).toEqual([...RELEASED("bell"), "active:false"]);
  });

  it("libera todo y propaga el error si no puede reproducir", async () => {
    const { sound, log } = setup({ playError: new Error("sin audio") });
    await expect(sound.play("bell")).rejects.toThrow("sin audio");
    expect(log.slice(-5)).toEqual([...RELEASED("bell"), "active:false"]);
  });

  it("se recupera después de un fallo al preparar el audio", async () => {
    const { sound, log, configureAudio } = setup();
    configureAudio.mockRejectedValueOnce(new Error("ocupado"));
    await expect(sound.play("bell")).rejects.toThrow("ocupado");
    await sound.play("beep");
    expect(log).toContain("play:beep");
  });
});
