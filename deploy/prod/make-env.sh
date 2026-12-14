#!/bin/sh
# One-time: create ~/tonite-prod/.env on hrms (chmod 600). A fresh AUTH_SECRET is generated on the server;
# the email keys (for the contact form) are copied from staging's .env on the server. Nothing is printed
# but the key names. Refuses to overwrite. Starts in coming-soon mode with payments off.
set -e
HOST=hrms; DIR=tonite-prod
ssh $HOST "set -e; mkdir -p ~/$DIR/data; test ! -e ~/$DIR/.env || { echo '~/$DIR/.env already exists; edit it on the server'; exit 1; }
  umask 077
  { grep -E '^(RESEND_API_KEY|EMAIL_FROM)=' ~/tonite/.env || true
    printf '%s\n' SITE_MODE=coming-soon PAYMENT_PROVIDER=none APP_HOST=tonite.in TRUSTED_IP_HEADER=cf-connecting-ip
    echo AUTH_SECRET=\$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')
  } > ~/$DIR/.env
  sudo chown 1000:1000 ~/$DIR/data
  sed 's/=.*/=…/' ~/$DIR/.env"
