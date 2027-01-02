#!/bin/bash
# Extend an audited credential-free base; never run against a job's overlay.
set -euo pipefail
umask 077
exec > /var/log/gymnasia-image-install.log 2>&1
trap 'status=$?; if (( status != 0 )); then echo GYMNASIA_IMAGE_FAILED > /dev/ttyS0; tail -n 40 /var/log/gymnasia-image-install.log > /dev/ttyS0; /usr/bin/systemctl --no-block poweroff; fi' EXIT
test "$(id -u)" = 0
test "$(systemd-detect-virt)" = kvm
test ! -e /home/runner/actions/.runner
test ! -e /home/runner/smoke
test ! -e /var/run/docker.sock && test ! -e /dev/kvm && test ! -e /dev/nvidia0
set -a
# shellcheck source=/dev/null
source /etc/gymnasia-toolchain.env
set +a
echo GYMNASIA_IMAGE_PROGRESS componentes-sdk-adicionales > /dev/ttyS0
# Aditivo a propósito: la imagen conserva la plataforma y las build-tools
# anteriores, así que las versiones ya publicadas se pueden seguir recompilando.
sdkmanager 'platforms;android-37.0' 'build-tools;37.0.0'
grep -q '^AndroidVersion.ApiLevel=37.0$' /opt/android/platforms/android-37.0/source.properties
grep -q '^Pkg.Revision=37.0.0$' /opt/android/build-tools/37.0.0/source.properties
grep -q '^Pkg.Revision=36.0.0$' /opt/android/build-tools/36.0.0/source.properties
grep -q '^Pkg.Revision=37.0.1$' /opt/android/platform-tools/source.properties
sed -i 's|/opt/android/build-tools/36.0.0:|/opt/android/build-tools/37.0.0:|' /etc/gymnasia-toolchain.env
echo GYMNASIA_IMAGE_PROGRESS runner-sin-registrar > /dev/ttyS0
# GitHub deja de asignar trabajos a un runner con --disableupdate que no se
# renueva en los 30 días siguientes a cada release. Se sustituye entero.
runner_archive=/var/tmp/runner.download
curl --fail --location --proto '=https' --tlsv1.2 --connect-timeout 30 --max-time 1800 --retry 3 \
  "$(jq -r .runner.url /opt/gymnasia/downloads.json)" -o "$runner_archive"
echo "$(jq -r .runner.sha256 /opt/gymnasia/downloads.json)  $runner_archive" | sha256sum -c -
rm -rf /home/runner/actions
install -d -o runner -g runner -m 0700 /home/runner/actions
tar -xzf "$runner_archive" -C /home/runner/actions
chown -R runner:runner /home/runner/actions
rm -f "$runner_archive"
# El PATH de la toolchain no incluye /usr/sbin: ruta completa.
runner_version="$(cd /home/runner/actions && /usr/sbin/runuser -u runner -- /usr/bin/env -i \
  PATH=/usr/bin:/bin HOME=/home/runner LANG=C.UTF-8 ./bin/Runner.Listener --version)"
test "$runner_version" = "$(jq -r .runner.version /opt/gymnasia/downloads.json)"
rm -rf /home/runner/actions/_diag
test ! -e /home/runner/actions/.runner
chown -R root:root /opt/gymnasia /opt/android /usr/local/lib/gymnasia
chmod -R go-w /opt/gymnasia /opt/android /usr/local/lib/gymnasia
chmod -R a+rX /opt/gymnasia /opt/android
rm -rf /root/.android /root/.cache
echo GYMNASIA_IMAGE_PROGRESS cierre-de-imagen > /dev/ttyS0
systemd-run --no-block --unit=gymnasia-image-seal --property=After=cloud-final.service \
  /bin/bash /opt/gymnasia/seal-image.sh
