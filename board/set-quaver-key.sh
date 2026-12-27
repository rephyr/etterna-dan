#!/bin/sh
# Asks for the Quaver application's client secret, checks it with Quaver, and gives it to the Worker.
cd "$(dirname "$0")" || exit 1
if [ ! -t 0 ]; then echo "Run this in a normal terminal, so you can type into it."; exit 1; fi
printf 'Client Secret (stays hidden while you paste): '; stty -echo; read -r secret; stty echo; echo
[ -n "$secret" ] || { echo "The secret was empty. Nothing was saved."; exit 1; }
code=$(printf 'x-client-secret: %s' "$secret" | curl -s -o /dev/null -w '%{http_code}' -H @- https://api.quavergame.com/v2/download/map/1766)
[ "$code" = 200 ] || { echo "Quaver didn't accept it ($code). Nothing was saved."; exit 1; }
printf %s "$secret" | npx wrangler secret put QUAVER_SECRET && echo "Done: Quaver accepted the key and it's saved."
