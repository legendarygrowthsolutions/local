#!/bin/sh
# Daily event sync for staging.tonite.in. Lives at ~/tonite/events-sync-cron.sh on hrms (copied there by deploy.sh)
# and runs from /etc/cron.d/tonite-events-sync at 20:30 UTC = 02:00 IST (the server clock is UTC; IST has no DST):
#   30 20 * * * ubuntu /home/ubuntu/tonite/events-sync-cron.sh
# Calls POST /api/cron/events-sync (src/app/api/cron/events-sync) on the container's local port with CRON_SECRET from
# ~/tonite/.env. One line per run goes to ~/tonite/events-sync.log (the last 200 are kept).
DIR=$HOME/tonite
PORT=8150
LOG=$DIR/events-sync.log
SECRET=$(grep '^CRON_SECRET=' "$DIR/.env" | cut -d= -f2-)
{
  printf '%s ' "$(date -u +%FT%TZ)"
  if [ -z "$SECRET" ]; then
    echo "CRON_SECRET missing from $DIR/.env"
  else
    curl -sS --max-time 600 -X POST -H "Authorization: Bearer $SECRET" "http://127.0.0.1:$PORT/api/cron/events-sync" 2>&1
    echo
  fi
} >> "$LOG"
tail -n 200 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
