#!/bin/sh
# usage: scripts/test.sh <dir>...
set -e
files=$(find "$@" -name '*.test.ts' | sort)
exec node --import tsx --test --test-concurrency=1 $files
