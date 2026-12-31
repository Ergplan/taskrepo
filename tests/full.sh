#!/bin/bash
# Full local round, one suite at a time with a memory-capped server (no parallel build + browser). Never touches the live site.
cd /home/claude/tasks-app || exit 1
export BASE=http://localhost:3111 DATA_DIR=/home/claude/tasks-app/.data
PG=postgres://postgres@127.0.0.1:5433/hx1
OUT=/tmp/full; rm -rf $OUT; mkdir -p $OUT
pg_isready -h /tmp/pg -p 5433 >/dev/null 2>&1 || { rm -f /tmp/pg/data/postmaster.pid; su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /tmp/pg/data -o '-k /tmp/pg -p 5433' -l /tmp/pg/log start" >/dev/null; sleep 2; }
dropdb() { psql -h /tmp/pg -p 5433 -U postgres hx1 -qc "do \$\$ declare r record; begin for r in select tablename from pg_tables where schemaname='public' loop execute 'drop table '||r.tablename||' cascade'; end loop; end \$\$;" >/dev/null 2>&1; }
fresh() { pkill -f next-server 2>/dev/null; [ -f /tmp/next.pid ] && kill $(cat /tmp/next.pid) 2>/dev/null; pkill -f chrome 2>/dev/null; sleep 1; rm -rf .data; export SETUP_CODE=$(openssl rand -hex 6); ( env NODE_OPTIONS=--max-old-space-size=512 "$@" node node_modules/next/dist/bin/next start -p 3111 > /tmp/next.log 2>&1 & echo $! > /tmp/next.pid ); for i in $(seq 30); do curl -s -o /dev/null localhost:3111/login && break; sleep 1; done; }
run() { name=$1; shift; "$@" > $OUT/$name.log 2>&1; printf '%-12s %s\n' "$name" "$(grep -v '^\s*$' $OUT/$name.log | tail -1 | cut -c1-160)" | tee -a $OUT/summary.txt; }
seed() { COUNT=$1 node /home/claude/tests/seed.mjs >/dev/null 2>&1; }
T=/home/claude/tests
pkill -f mockclaude; (node $T/mockclaude.mjs > /tmp/mock.log 2>&1 &); sleep 1
dropdb; fresh DATABASE_URL=$PG ANTHROPIC_API_KEY=test-key-local ANTHROPIC_API_URL=http://127.0.0.1:3333; seed 12; run proposals python3 $T/proposals.py
pkill -f mockclaude
fresh X=1; run flow node $T/flow.mjs
fresh X=1; run folders node $T/fun.mjs
fresh RESEND_API_KEY=local-test-x MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=http://localhost:3111; run email node $T/mail.mjs
fresh X=1; seed 12; run claude node $T/claude.mjs
fresh X=1; seed 12; run prmcp node $T/prmcp.mjs
fresh X=1; seed 6; run satya python3 $T/satya.py
fresh X=1; seed 12; run board python3 $T/drag.py
fresh X=1; run clicks python3 $T/suite.py
fresh X=1; run persona python3 $T/persona.py
fresh X=1; seed 12; run cancel python3 $T/cancel.py
fresh X=1; seed 12; run clients python3 $T/clients.py
fresh X=1; seed 12; run heat python3 $T/heat.py
dropdb; fresh DATABASE_URL=$PG; seed 12; run chat python3 $T/chat.py
fresh X=1; run dm python3 $T/dm.py
dropdb; fresh DATABASE_URL=$PG; seed 12; run folderchat python3 $T/folderchat.py
dropdb; fresh DATABASE_URL=$PG; seed 10; run haldiram python3 $T/hx.py
dropdb; fresh DATABASE_URL=$PG; seed 10; run access python3 $T/access.py
dropdb; fresh DATABASE_URL=$PG; seed 10; run hx-login python3 /tmp/logint.py
pkill -f mockclaude; (node $T/mockclaude.mjs > /tmp/mock.log 2>&1 &); sleep 1
fresh ANTHROPIC_API_KEY=test-key-local ANTHROPIC_API_URL=http://127.0.0.1:3333; seed 12; run agent python3 $T/agent.py
pkill -f mockclaude
fresh X=1; seed 120; run devices python3 $T/devices.py
fresh X=1; seed 120; run scroll python3 $T/scroll.py
fresh X=1; run security node $T/security.mjs
fresh RESEND_API_KEY=local-test-x MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=http://localhost:3111; run tags node $T/tags.mjs
fresh RESEND_API_KEY=local-test-x MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=http://localhost:3111; run sites node $T/sites.mjs
pkill -f mockdrive; (node $T/mockdrive.mjs > /tmp/mockdrive.log 2>&1 &); sleep 2
fresh GOOGLE_DRIVE_KEY=$(base64 -w0 /tmp/drive-key.json) GOOGLE_DRIVE_ID=testdrive DRIVE_API_URL=http://127.0.0.1:3444; seed 2; run files python3 $T/files.py
pkill -f mockdrive
fresh X=1; seed 2; run sitemcp node $T/sitemcp.mjs
CS=$(openssl rand -hex 12); fresh CRON_SECRET=$CS RESEND_API_KEY=local-test-x MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=http://localhost:3111; CRON_SECRET=$CS run fees node $T/fees.mjs
run studio-unit env APP=/home/claude/tasks-app node --experimental-strip-types $T/studio-unit.mjs
fresh X=1; seed 2; run studio python3 $T/studio.py
fresh X=1; seed 2; run workspace python3 $T/workspace.py
fresh X=1; seed 2; run satyaplan python3 $T/satyaplan.py
fresh ANTHROPIC_API_KEY=test-key-local ANTHROPIC_API_URL=http://127.0.0.1:3333 RESEND_API_KEY=local-test-x MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=http://localhost:3111; seed 2; run teamboard python3 $T/teamboard.py
pkill -f mockvoice; (node $T/mockvoice.mjs > /tmp/mockvoice.log 2>&1 &); sleep 1
fresh OPENAI_API_KEY=test-voice-key VOICE_API_URL=http://127.0.0.1:3555; seed 2; run help python3 $T/help.py
pkill -f mockvoice
fresh X=1; run tidy node $T/tidy.mjs
fresh X=1; run logic node $T/logic.mjs
fresh X=1; seed 8; run formfresh python3 $T/formfresh.py
fresh X=1; seed 6; run alike python3 $T/alike.py
fresh X=1; seed 12; run pickclient python3 $T/pickclient.py
dropdb; fresh DATABASE_URL=$PG; seed 12; run idle python3 $T/idle.py
pkill -f mockclaude; (node $T/mockclaude.mjs > /tmp/mock.log 2>&1 &); sleep 1
dropdb; fresh DATABASE_URL=$PG ANTHROPIC_API_KEY=test-key-local ANTHROPIC_API_URL=http://127.0.0.1:3333; seed 14; run crawl python3 $T/crawl.py
pkill -f mockclaude
dropdb; fresh DATABASE_URL=$PG; seed 10; run browsers python3 $T/browsers.py
fresh X=1; seed 12; run scale node $T/scale.mjs
kill $(cat /tmp/next.pid) 2>/dev/null; sleep 1; rm -rf .data; export SETUP_CODE=$(openssl rand -hex 6)
( NODE_OPTIONS=--max-old-space-size=512 node node_modules/next/dist/bin/next start -p 3111 > /tmp/next.log 2>&1 & echo $! > /tmp/next.pid ); ( NODE_OPTIONS=--max-old-space-size=512 node node_modules/next/dist/bin/next start -p 3112 > /tmp/next2.log 2>&1 & echo $! > /tmp/next2.pid ); sleep 6
SECONDS_=60; run load env SECONDS=60 node $T/load.mjs
kill $(cat /tmp/next2.pid) $(cat /tmp/next.pid) 2>/dev/null; rm -rf .data
echo DONE >> $OUT/summary.txt
