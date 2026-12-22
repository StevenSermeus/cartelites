#!/bin/sh
set -eu

if [ "${CARDMARKET_WORKER_ENABLED:-false}" != "true" ]; then
  echo '{"event":"worker-idle","enabled":false}'
  exec sleep 31536000
fi

child_pid=''
terminate() {
  if [ -n "$child_pid" ]; then
    kill -TERM -- "-$child_pid" 2>/dev/null || kill -TERM "$child_pid" 2>/dev/null || true
    wait "$child_pid" 2>/dev/null || true
  fi
  exit 0
}
trap terminate TERM INT

if [ -n "${DISPLAY:-}" ]; then
  setsid "$@" &
else
  setsid xvfb-run -a -s '-screen 0 1280x900x24' "$@" &
fi
child_pid=$!
set +e
wait "$child_pid"
status=$?
set -e
child_pid=''
exit "$status"
