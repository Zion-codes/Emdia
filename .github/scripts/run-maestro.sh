#!/usr/bin/env bash
# Instala o APK no emulador e roda todos os fluxos de .maestro/ com resultado JUnit.
set -euo pipefail

: "${APK_PATH:?APK_PATH não definido}"
mkdir -p maestro-output

adb install -r "$APK_PATH"
maestro test .maestro/ \
  --format junit \
  --output maestro-output/report.xml \
  --test-output-dir maestro-output/artifacts
