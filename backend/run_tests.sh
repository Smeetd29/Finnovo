#!/usr/bin/env bash
# Runs independent parts of the suite side by side (each has its own in-memory database).
cd "$(dirname "$0")" || exit 1
py=.venv/Scripts/python; [ -x "$py" ] || py=.venv/bin/python
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
parts="finance.tests.test_api finance.tests.test_services assistant"
pids=()
for part in $parts; do "$py" manage.py test "$part" >"$out/$part" 2>&1 & pids+=($!); done
code=0; for pid in "${pids[@]}"; do wait "$pid" || code=1; done
for part in $parts; do echo "== $part"; if grep -q "^OK" "$out/$part"; then grep -E "^(Ran|OK)" "$out/$part"; else cat "$out/$part"; fi; done
exit $code
