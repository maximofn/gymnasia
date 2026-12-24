export type AlertSoundStatus = Readonly<{ didJustFinish: boolean }>;

export type AlertSoundPlayer = {
  volume: number;
  play(): void;
  pause(): void;
  remove(): void;
  release(): void;
  addListener(
    event: "playbackStatusUpdate",
    listener: (status: AlertSoundStatus) => void,
  ): { remove(): void };
};

export type AlertSoundDependencies<Asset> = Readonly<{
  createPlayer: (asset: Asset) => AlertSoundPlayer;
  configureAudio: () => Promise<void>;
  setAudioActive: (active: boolean) => Promise<void>;
}>;

export type AlertSound<Asset> = Readonly<{
  play: (asset: Asset) => Promise<void>;
  stop: () => void;
}>;

// Los avisos duran pocos segundos. Si en este plazo no llega el final, el sonido
// falló y hay que devolver el volumen a las demás apps de todas formas.
export const ALERT_SOUND_TIMEOUT_MS = 15_000;

/**
 * Reproduce un único aviso cada vez y lo libera al terminar. No precarga ni
 * reutiliza reproductores: un reproductor vivo puede retener el foco de audio de
 * Android y dejar atenuado el podcast o la música hasta el siguiente aviso.
 */
export function createAlertSound<Asset>({
  createPlayer,
  configureAudio,
  setAudioActive,
}: AlertSoundDependencies<Asset>): AlertSound<Asset> {
  let request = 0;
  let releaseCurrent: (() => void) | null = null;

  const stop = () => {
    request += 1;
    releaseCurrent?.();
  };

  const play = async (asset: Asset) => {
    stop();
    const ownRequest = request;
    await setAudioActive(true);
    await configureAudio();
    // Otro aviso o una parada han llegado mientras se preparaba el audio.
    if (ownRequest !== request) return;

    const player = createPlayer(asset);
    let released = false;
    let finished = false;
    let subscription: { remove(): void } | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const release = () => {
      if (released) return;
      released = true;
      if (releaseCurrent === release) releaseCurrent = null;
      if (timeout) clearTimeout(timeout);
      // Pausar antes de quitarlo: expo-audio solo suelta el foco de audio cuando
      // ve que un reproductor registrado deja de sonar. `remove` no libera la
      // memoria nativa en Android; eso lo hace `release`.
      for (const step of [
        () => subscription?.remove(),
        () => player.pause(),
        () => player.remove(),
        () => player.release(),
      ]) {
        try {
          step();
        } catch {
          // Un paso fallido no debe impedir los siguientes.
        }
      }
      // Un sonido que no llegó a sonar nunca notifica que ha parado, así que
      // expo-audio conservaría el foco. Desactivar el audio lo suelta seguro.
      if (!finished) void setAudioActive(false).catch(() => {});
    };
    releaseCurrent = release;

    try {
      subscription = player.addListener("playbackStatusUpdate", (status) => {
        if (!status.didJustFinish) return;
        finished = true;
        release();
      });
      timeout = setTimeout(release, ALERT_SOUND_TIMEOUT_MS);
      player.volume = 1;
      player.play();
    } catch (error) {
      release();
      throw error;
    }
  };

  return { play, stop };
}
