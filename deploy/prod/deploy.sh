#!/bin/sh
# Deploy the committed `prod` branch (not the working tree) to tonite.in on the hrms server:
# export it with git archive, build the image there (arm64), restart. Usage: deploy/prod/deploy.sh [ref]
set -e
cd "$(dirname "$0")/../.."
HOST=hrms; DIR=tonite-prod; REF=${1:-prod}
git rev-parse --verify --quiet "$REF" >/dev/null || { echo "no such ref: $REF"; exit 1; }
echo "deploying $REF ($(git rev-parse --short "$REF")) to $HOST:~/$DIR"
ssh $HOST "test -f ~/$DIR/.env || { echo 'missing ~/$DIR/.env: run deploy/prod/make-env.sh first'; exit 1; }
  mkdir -p ~/$DIR/data && rm -rf ~/$DIR/src.new && mkdir ~/$DIR/src.new"
git archive --format=tar "$REF" | ssh $HOST "tar -x -C ~/$DIR/src.new && rm -rf ~/$DIR/src && mv ~/$DIR/src.new ~/$DIR/src"
git show "$REF:deploy/prod/compose.yml" | ssh $HOST "cat > ~/$DIR/compose.yml"
git show "$REF:deploy/prod/build.env" | ssh $HOST "cat > ~/$DIR/build.env"
# The nightly event sync (cron: /etc/cron.d/tonite-prod-events-sync).
git show "$REF:deploy/prod/events-sync-cron.sh" | ssh $HOST "cat > ~/$DIR/events-sync-cron.sh && chmod +x ~/$DIR/events-sync-cron.sh"
ssh $HOST "set -e; cd ~/$DIR
  docker compose --env-file build.env build && docker compose --env-file build.env up -d && docker image prune -f >/dev/null
  sleep 5; docker compose --env-file build.env logs --tail 20 web"
