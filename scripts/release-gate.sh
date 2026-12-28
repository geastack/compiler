#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
exec node --input-type=module -e "import { runWorkspace } from './workspace-command.mjs'; runWorkspace('gate', process.argv.slice(1))" -- "$@"
