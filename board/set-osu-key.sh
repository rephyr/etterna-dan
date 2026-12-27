#!/bin/sh
# Asks for the osu! OAuth client, checks it with osu!, and gives it to the Worker.
cd "$(dirname "$0")" || exit 1
if [ ! -t 0 ]; then echo "Run this in a normal terminal, so you can type into it."; exit 1; fi
printf 'Client ID (a number): '; read -r id
printf 'Client Secret (stays hidden while you paste): '; stty -echo; read -r secret; stty echo; echo
case "$id" in ''|*[!0-9]*) echo "The Client ID should be just a number. Nothing was saved."; exit 1;; esac
[ -n "$secret" ] || { echo "The secret was empty. Nothing was saved."; exit 1; }
code=$(printf '{"client_id":%s,"client_secret":"%s","grant_type":"client_credentials","scope":"public"}' "$id" "$secret" |
  curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -H 'accept: application/json' --data-binary @- https://osu.ppy.sh/oauth/token)
[ "$code" = 200 ] || { echo "osu! didn't accept these ($code). Nothing was saved."; exit 1; }
printf %s "$id" | npx wrangler secret put OSU_ID && printf %s "$secret" | npx wrangler secret put OSU_SECRET && echo "Done: osu! accepted the key and it's saved."
