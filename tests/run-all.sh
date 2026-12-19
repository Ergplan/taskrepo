#!/bin/bash
# One full local test round: builds the app, then runs every suite on a fresh copy each. Never touches the live site.
cd /home/claude/tasks-app || exit 1
export BASE=http://localhost:3111
npx next build > /tmp/build.log 2>&1 || { echo "BUILD FAILED"; tail -30 /tmp/build.log; exit 1; }
fresh() { [ -f /tmp/next.pid ] && kill $(cat /tmp/next.pid) 2>/dev/null; sleep 1; rm -rf .data; export SETUP_CODE=$(openssl rand -hex 6); ( env "$@" node node_modules/next/dist/bin/next start -p 3111 > /tmp/next.log 2>&1 & echo $! > /tmp/next.pid ); sleep 4; }
line() { printf '%-10s %s\n' "$1" "$(echo "$2" | tail -1)"; }
fresh X=1; line flow "$(node /home/claude/tests/flow.mjs 2>&1)"
fresh X=1; line folders "$(node /home/claude/tests/fun.mjs 2>&1)"
fresh RESEND_API_KEY=local-test-x MAIL_API_URL=http://127.0.0.1:3222/emails APP_URL=http://localhost:3111; line email "$(node /home/claude/tests/mail.mjs 2>&1)"
fresh X=1; COUNT=12 node /home/claude/tests/seed.mjs >/dev/null; line claude "$(node /home/claude/tests/claude.mjs 2>&1)"
fresh X=1; COUNT=12 node /home/claude/tests/seed.mjs >/dev/null; line board "$(DATA_DIR=$PWD/.data python3 /home/claude/tests/drag.py 2>&1 | tail -1)"
fresh X=1; DATA_DIR=$PWD/.data python3 /home/claude/tests/suite.py > /tmp/suite.out 2>&1; line clicks "$(tail -1 /tmp/suite.out)"
fresh X=1; line persona "$(DATA_DIR=$PWD/.data python3 /home/claude/tests/persona.py 2>&1 | tail -1)"
fresh X=1; COUNT=120 node /home/claude/tests/seed.mjs >/dev/null; line devices "$(python3 /home/claude/tests/devices.py 2>&1 | tail -1)"
fresh X=1; line security "$(DATA_DIR=$PWD/.data node /home/claude/tests/security.mjs 2>&1 | tail -1)"
fresh X=1; COUNT=12 node /home/claude/tests/seed.mjs >/dev/null; line scale "$(DATA_DIR=$PWD/.data node /home/claude/tests/scale.mjs 2>&1 | tail -1)"
kill $(cat /tmp/next.pid) 2>/dev/null; sleep 1; rm -rf .data; export SETUP_CODE=$(openssl rand -hex 6)
( NODE_OPTIONS=--max-old-space-size=512 node node_modules/next/dist/bin/next start -p 3111 > /tmp/next.log 2>&1 & echo $! > /tmp/next.pid ); ( NODE_OPTIONS=--max-old-space-size=512 node node_modules/next/dist/bin/next start -p 3112 > /tmp/next2.log 2>&1 & echo $! > /tmp/next2.pid ); sleep 5
line load "$(DATA_DIR=$PWD/.data SECONDS=${LOAD_SECONDS:-60} node /home/claude/tests/load.mjs 2>&1 | grep -E 'writes in|All checks|FAILED' | tr '\n' ' ')"
kill $(cat /tmp/next2.pid) 2>/dev/null
kill $(cat /tmp/next.pid) 2>/dev/null; rm -rf .data
grep -h "^FAIL" /tmp/suite.out | head -20
