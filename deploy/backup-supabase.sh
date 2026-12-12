#!/usr/bin/env bash
# Daily dump of the Supabase database, kept 14 days. Installed to
# /usr/local/bin and run by /etc/cron.d/supabase-backup.
set -euo pipefail
DIR=/root/backups
mkdir -p "$DIR"
chmod 700 "$DIR"
STAMP=$(date +%Y-%m-%d)
docker exec supabase-db pg_dumpall -U supabase_admin --clean --if-exists | gzip > "$DIR/supabase-$STAMP.sql.gz.tmp"
mv "$DIR/supabase-$STAMP.sql.gz.tmp" "$DIR/supabase-$STAMP.sql.gz"
find "$DIR" -name 'supabase-*.sql.gz' -mtime +14 -delete
