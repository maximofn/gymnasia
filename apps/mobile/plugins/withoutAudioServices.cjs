const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

// expo-audio declara dos servicios en primer plano (controles en la pantalla de
// bloqueo y grabación) que Gymnasia no usa. Google Play exige justificar ese tipo
// de servicio, así que se retiran del manifest fusionado. Los permisos asociados
// se bloquean en `android.blockedPermissions`.
const UNUSED_SERVICES = [
  "expo.modules.audio.service.AudioControlsService",
  "expo.modules.audio.service.AudioRecordingService",
];

module.exports = function withoutAudioServices(config) {
  return withAndroidManifest(config, (config) => {
    config.modResults = AndroidConfig.Manifest.ensureToolsAvailable(config.modResults);
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    application.service = [
      ...(application.service ?? []).filter((service) =>
        !UNUSED_SERVICES.includes(service.$["android:name"])),
      ...UNUSED_SERVICES.map((name) => ({
        $: { "android:name": name, "tools:node": "remove" },
      })),
    ];
    return config;
  });
};
