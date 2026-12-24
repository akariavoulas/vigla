#!/bin/sh
set -eu
# Enrollment places .watch.json at the checkout root. Service managers can
# start us from any working directory.
CDPATH='' cd -P "$(dirname "$0")/../.."
exec node apps/watchdog/dist/index.js
