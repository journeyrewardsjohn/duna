#!/usr/bin/env bash
# Reruns every TLC check listed in checks.tsv and compares each result with
# the expectation recorded there.  Usage:
#   ./check.sh            run everything, write RESULTS.md
#   ./check.sh Premium    run only the rows whose module matches
# Needs a Java runtime (JAVA, default "java") and the official TLA+ tools jar
# (TLA2TOOLS, default ~/.cache/duna-tla/tla2tools.jar; `make tools` fetches it).
set -u
here="$(cd "$(dirname "$0")" && pwd)"
JAVA="${JAVA:-java}"
TLA2TOOLS="${TLA2TOOLS:-$HOME/.cache/duna-tla/tla2tools.jar}"
work="${TLC_WORKDIR:-${TMPDIR:-/tmp}/duna-tlc}"
filter="${1:-}"
if [ ! -f "$TLA2TOOLS" ]; then
  echo "tla2tools.jar not found at $TLA2TOOLS (run: make tools)" >&2
  exit 2
fi
mkdir -p "$work"
out="$here/RESULTS.md"
tmp="$work/results.$$"
: > "$tmp"
fail=0
cd "$here" || exit 2
while IFS=$'\t' read -r module cfg expect finding note; do
  case "$module" in ''|'#'*) continue ;; esac
  if [ -n "$filter" ] && [ "$module" != "$filter" ]; then continue; fi
  log="$work/$cfg.log"
  rm -rf "$work/meta-$cfg"
  start=$(date +%s)
  "$JAVA" -XX:+UseParallelGC -cp "$TLA2TOOLS" tlc2.TLC -noGenerateSpecTE -workers 2 \
    -metadir "$work/meta-$cfg" -config "cfg/$cfg.cfg" "$module.tla" > "$log" 2>&1
  secs=$(( $(date +%s) - start ))
  states=$(grep -E "distinct states found" "$log" | tail -1 | sed -E 's/.* ([0-9,]+) distinct states found.*/\1/')
  depth=$(grep -E "depth of the complete state graph search is" "$log" | tail -1 | sed -E 's/.* is ([0-9]+).*/\1/')
  if grep -q "Model checking completed. No error has been found." "$log"; then
    got="pass"
  elif grep -qE "Invariant [A-Za-z0-9_]+ is violated" "$log"; then
    got="violates:$(grep -E "Invariant [A-Za-z0-9_]+ is violated" "$log" | head -1 | sed -E 's/.*Invariant ([A-Za-z0-9_]+) is violated.*/\1/')"
  elif grep -qE "Action property [A-Za-z0-9_]+ is violated" "$log"; then
    got="violates:$(grep -E "Action property [A-Za-z0-9_]+ is violated" "$log" | head -1 | sed -E 's/.*Action property ([A-Za-z0-9_]+) is violated.*/\1/')"
  elif grep -qE "Temporal propert(y|ies) .*violated" "$log"; then
    got="violates:$(grep -E "Temporal property [A-Za-z0-9_]+ was violated" "$log" | head -1 | sed -E 's/.*Temporal property ([A-Za-z0-9_]+) was violated.*/\1/')"
  elif grep -qE "Action property [A-Za-z0-9_]+ is violated" "$log"; then
    got="violates:$(grep -E "Action property [A-Za-z0-9_]+ is violated" "$log" | head -1 | sed -E 's/.*Action property ([A-Za-z0-9_]+) is violated.*/\1/')"
  else
    got="error"
  fi
  verdict="as expected"
  if [ "$got" != "$expect" ]; then verdict="UNEXPECTED"; fail=1; fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$module" "$cfg" "${states:-?}" "${depth:--}" "${secs}s" "$got" "$verdict" "$finding" "$note" >> "$tmp"
  printf '%-16s %-34s %-28s %s\n' "$module" "$cfg" "$got" "$verdict"
done < checks.tsv
if [ -z "$filter" ]; then
  {
    echo "# TLC results"
    echo
    echo "Written by \`check.sh\`. Do not edit by hand. \"violates\" rows are the as-built models: the"
    echo "violation is the finding named in the last column (see \`../FINDINGS.md\`). \"fixed\" rows switch"
    echo "on the smallest fix and must pass."
    echo
    echo "| Module | Config | Distinct states | Depth | Time | Result | Versus expectation | Finding | What the config checks |"
    echo "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"
    while IFS=$'\t' read -r a b c d e f g h i; do
      echo "| $a | \`$b\` | $c | $d | $e | $f | $g | $h | $i |"
    done < "$tmp"
  } > "$out"
fi
rm -f "$tmp"
exit $fail
