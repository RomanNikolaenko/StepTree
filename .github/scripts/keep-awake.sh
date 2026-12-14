#!/usr/bin/env bash
# Один запит до бази Supabase, щоб безкоштовний проект не ставав на паузу (це стається після
# тижня без активності). Адресу й публічний ключ бере з src/app/auth/supabase.ts.
# Запускається за розкладом з .github/workflows/keep-awake.yml; можна й вручну: bash .github/scripts/keep-awake.sh
set -uo pipefail
cd "$(dirname "$0")/../.."

config=src/app/auth/supabase.ts
url=$(grep -o 'https://[a-z0-9]*\.supabase\.co' "$config" | head -1)
key=$(grep -o 'sb_publishable_[A-Za-z0-9_-]*' "$config" | head -1)
if [ -z "$url" ] || [ -z "$key" ]; then
  echo "::error::Не знайшов адресу або ключ Supabase у $config"
  exit 1
fi

body=$(mktemp)
status=$(curl -sS -m 30 -o "$body" -w '%{http_code}' "$url/rest/v1/projects?select=id&limit=1" -H "apikey: $key") || status=000
echo "HTTP $status: $(head -c 200 "$body" | tr -s '\r\n' ' ')"

# Анонімові доступу до таблиць немає, тож жива база відповідає 401 з кодом Postgres 42501
# («permission denied»): запит дійшов до Postgres, а це й рахується як активність.
# 200 — на випадок, якщо доступ колись з'явиться.
alive=false
case $status in
  200) alive=true ;;
  401 | 403) grep -q '"42501"' "$body" && alive=true ;;
esac
if [ "$alive" = true ]; then
  echo "Supabase працює."
  exit 0
fi

ref=${url#https://}
ref=${ref%%.*}
echo "::error::Supabase не відповідає (HTTP $status). Якщо проект на паузі, відновіть його: https://supabase.com/dashboard/project/$ref"
exit 1
