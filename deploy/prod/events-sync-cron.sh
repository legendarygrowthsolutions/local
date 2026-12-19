#!/bin/sh
# Daily event sync for tonite.in. Lives at ~/tonite-prod/events-sync-cron.sh on hrms (copied there by deploy/prod/deploy.sh)
# and runs from /etc/cron.d/tonite-prod-events-sync at 20:40 UTC = 02:10 IST (the server clock is UTC; IST has no DST):
#   40 20 * * * ubuntu /home/ubuntu/tonite-prod/events-sync-cron.sh
# Calls POST /api/cron/events-sync (src/app/api/cron/events-sync) on the container's local port with CRON_SECRET from
# ~/tonite-prod/.env. One line per run goes to ~/tonite-prod/events-sync.log (the last 200 are kept).
DIR=$HOME/tonite-prod
PORT=8160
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
