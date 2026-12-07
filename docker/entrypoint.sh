#!/bin/sh
set -eu

if [ "${1:-}" = "migrate" ]; then
  exec /app/private-chat-backend "$@"
fi

exec /usr/bin/supervisord -n -c /etc/supervisord.conf
