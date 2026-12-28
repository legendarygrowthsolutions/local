#!/bin/sh
# One-time: create ~/tonite/.env on hrms (chmod 600). Generates AUTH_SECRET on the server and copies the
# provider keys from your local .env.local over ssh without printing them. Refuses to overwrite.
set -e
cd "$(dirname "$0")/.."
HOST=hrms; DIR=tonite
ssh $HOST "mkdir -p ~/$DIR/data; test ! -e ~/$DIR/.env" || { echo "~/$DIR/.env already exists; edit it on the server"; exit 1; }
{
  grep -E '^(APITXT_AUTH_KEY|APITXT_TEMPLATE_ID|RESEND_API_KEY|EMAIL_FROM|EMAIL_REPLY_TO|GOOGLE_PLACES_API_KEY)=' .env.local || true
  cat <<CONF
OTP_PROVIDER=apitxt
PAYMENT_PROVIDER=test
SUPERADMIN_PHONES=${SUPERADMIN_PHONES:?set SUPERADMIN_PHONES}
APP_HOST=${APP_HOST:-staging.tonite.in}
TRUSTED_IP_HEADER=cf-connecting-ip
CONF
} | ssh $HOST "umask 077; cat > ~/$DIR/.env; echo AUTH_SECRET=\$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=') >> ~/$DIR/.env; echo CRON_SECRET=\$(openssl rand -hex 32) >> ~/$DIR/.env; sed 's/=.*/=…/' ~/$DIR/.env"
