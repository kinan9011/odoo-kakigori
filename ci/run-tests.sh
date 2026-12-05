#!/usr/bin/env bash
# Usage: ci/run-tests.sh <base|website>
# Installs kakigori_theme + kakigori_theme_ai in a fresh database and runs their tests (Python + HOOT).
# Env: DB_HOST (default kt-db), DB_NETWORK (docker network; "host" in CI), DB_USER/DB_PASSWORD (default odoo).
set -uo pipefail

MODE=${1:?usage: ci/run-tests.sh <base|website>}
case "$MODE" in
  base) APPS=account ;;
  website) APPS=account,website ;;
  *) echo "unknown mode: $MODE" >&2; exit 2 ;;
esac

ROOT=$(cd "$(dirname "$0")/.." && pwd)
DB_HOST=${DB_HOST:-kt-db}
DB_NETWORK=${DB_NETWORK:-kt-net}
DB_USER=${DB_USER:-odoo}
DB_PASSWORD=${DB_PASSWORD:-odoo}
DB=ci_${MODE}_$$
LOG=$(mktemp)
SUMMARY=${GITHUB_STEP_SUMMARY:-/dev/null}

odoo() {
  docker run --rm --network "$DB_NETWORK" -e HOST="$DB_HOST" -e USER="$DB_USER" -e PASSWORD="$DB_PASSWORD" \
    -v "$ROOT":/mnt/extra-addons:ro kakigori-ci odoo -d "$DB" --without-demo=True --http-interface=127.0.0.1 "$@"
}

drop_db() {
  docker run --rm --network "$DB_NETWORK" -e PGPASSWORD="$DB_PASSWORD" --entrypoint dropdb kakigori-ci \
    -h "$DB_HOST" -U "$DB_USER" --if-exists "$DB" >/dev/null 2>&1
}
trap drop_db EXIT

docker build -q -t kakigori-ci "$ROOT/ci" >/dev/null || exit 1

echo "== [$MODE] install $APPS"
odoo -i "$APPS" --stop-after-init >"$LOG" 2>&1 || { tail -30 "$LOG"; echo "FAILED: base install"; exit 1; }

echo "== [$MODE] install kakigori_theme,kakigori_theme_ai and run tests"
odoo -i kakigori_theme,kakigori_theme_ai --test-enable --test-tags /kakigori_theme,/kakigori_theme_ai \
  --stop-after-init 2>&1 | tee "$LOG"
RC=${PIPESTATUS[0]}

RESULT=$(grep -oE '[0-9]+ failed, [0-9]+ error\(s\) of [0-9]+ tests' "$LOG" | tail -1)
SKIPPED=$(grep -c ' skipped ' "$LOG")
HOOT_TESTS=$(grep -oE '\[HOOT\] Passed [0-9]+ tests' "$LOG" | awk '{n += $3} END {print n + 0}')
HOOT_SUITES=$(grep -c '\[HOOT\] Test suite succeeded' "$LOG")
# ERROR/CRITICAL log level covers failed tests, errors and the summary line; INFO-level tracebacks in Odoo are harmless
BAD=$(grep -cE '^[0-9-]+ [0-9:,]+ [0-9]+ (ERROR|CRITICAL) |(FAIL|ERROR): [A-Za-z]' "$LOG")

{
  echo "### kakigori tests ($MODE)"
  echo "- result: ${RESULT:-no summary line found}"
  echo "- skipped: $SKIPPED"
  echo "- HOOT: $HOOT_TESTS JS tests passed in $HOOT_SUITES suites (0 suites = browser tests did not run)"
  echo "- odoo exit code: $RC, failing log lines: $BAD"
} | tee -a "$SUMMARY"

if [ "$RC" -ne 0 ] || [ "$BAD" -ne 0 ] || [ "$RESULT" != "0 failed, 0 error(s) of ${RESULT##* of }" ] || [ -z "$RESULT" ] || [ "$HOOT_SUITES" -lt 2 ]; then
  echo "FAILED"; exit 1
fi
echo "OK"
