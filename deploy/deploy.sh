#!/bin/sh
# Deploy the working tree to the hrms server: rsync the source, build the image there (arm64), restart.
# Usage: deploy/deploy.sh        (run from anywhere inside the repo)
set -e
cd "$(dirname "$0")/.."
HOST=hrms; DIR=tonite
ssh $HOST "mkdir -p ~/$DIR/src ~/$DIR/data"
rsync -az --delete \
  --exclude node_modules --exclude .next --exclude data --exclude test-results --exclude playwright-report \
  --exclude email-previews --exclude '.env*' --exclude .git --exclude '*.tsbuildinfo' \
  ./ $HOST:~/$DIR/src/
scp -q deploy/compose.yml deploy/build.env deploy/events-sync-cron.sh $HOST:~/$DIR/
ssh $HOST "chmod +x ~/$DIR/events-sync-cron.sh"
ssh $HOST "set -e; cd ~/$DIR && test -f .env || { echo 'missing ~/$DIR/.env: run deploy/make-env.sh first'; exit 1; }
  docker compose --env-file build.env build && docker compose --env-file build.env up -d && docker image prune -f >/dev/null
  sleep 5; docker compose --env-file build.env logs --tail 20 web"
