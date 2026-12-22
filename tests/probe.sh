#!/bin/sh
# Probe several rooms at once: tests/probe.sh "6 2 6" "7 1" ...   (0-based index, selves, wait step)
for a in "$@"; do (timeout 50 node tests/solve.ts $a 2>/dev/null || echo "[$a] no answer in 50 s") & done; wait
