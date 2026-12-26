#!/usr/bin/env bash
# The release gate: `npm run release:gate -- <repository>` from the Mac.
#
# A release of ONE repository is checked against what is already RELEASED of
# every other repository, never against anyone's working tree. Releasing core
# tests the Mac's core against the compiler, targets, examples, ... on their
# `release` branches, even when the Mac's compiler checkout is dirty; releasing
# the compiler tests the Mac's compiler against released core, targets, ...
#
#   npm run release:gate                    # candidate: compiler (the default)
#   npm run release:gate -- core            # candidate: core
#   npm run release:gate -- compiler targets  # several repositories released together
#   npm run release:gate -- compiler targets@main # targets from GitHub main, not the Mac
#   npm run release:gate -- --prepare-only core   # set the workspace up, do not run the check
#   npm run release:gate -- --wait compiler       # re-attach to a gate already running
#
# What it does, in order:
#
#   1. On the machine named by GATE_HOST (an ssh host; WSL_HOST runs it in a
#      Windows machine's WSL instead), in the
#      dedicated release workspace
#      $GATE_ROOT (~/geastack-release-check), every repository the release suite
#      reads is fetched from GitHub and its working tree is put at
#      origin/release -- the published state. examples, demos and benchmarks are
#      not published and have no release branch; they take origin/main, which is
#      pushed, reviewed work, never a local tree. Untracked leftovers from an
#      earlier gate are cleaned out; node_modules is kept and reinstalled below
#      where the lockfile changed.
#   2. Each candidate repository's tree is copied from the Mac on top of its
#      origin/main checkout (tracked and new files; .gitignore'd output,
#      node_modules and .git are not copied). This is the only Mac content in the
#      workspace: the change about to be released.
#   3. scripts/release-setup.mjs installs every package from its lockfile
#      (`npm ci` where the lockfile changed since the last install, so a sibling
#      resolves the PUBLISHED @geastack packages its lockfile names) and builds
#      what the suite imports. The builds it would skip because a dist/ exists
#      are deleted first, so they are rebuilt for the commit now checked out.
#   4. `npm run release:check` runs in the workspace's compiler with
#      GEASTACK_ROOT=$GATE_ROOT on every CPU, in a systemd unit given all of the
#      machine's memory but 2 GB, with the build checks and the compiler suite
#      sized from its CPU count (GEATSC_BUILD_CHECK_JOBS, TEST_JOBS), and this script
#      waits for it, then prints the failures and the exit code. The full log is
#      $GATE_ROOT/release-gate.log on the build machine.
#
# The workspace belongs to this script alone: nobody edits in it, which is why
# step 1 may move its checkouts between commits (detached HEAD). Never point
# GATE_ROOT at ~/geastack (the shared mirror wsl-mirror.sh writes) or at a tree
# anyone works in. Only one gate runs at a time ($GATE_ROOT.lock).
#
# Why: a release check run in the shared mirror tests the Mac's unreleased and
# uncommitted work in every sibling, and stale node_modules from whenever that
# mirror was last installed. On 2026-12-15 a compiler release check failed there
# on an unreleased targets test, an unreleased gea3d package and a stale core in
# targets/node_modules -- none of it the compiler's change.
set -euo pipefail

# GATE_HOST is the ssh host the gate runs on: a plain Linux machine that runs
# nothing else meanwhile. WSL_HOST instead names a Windows machine whose WSL
# distro (GATE_WSL_DISTRO) runs it. One of the two must be set.
HOST=${GATE_HOST:-${WSL_HOST:-}}
[ -n "$HOST" ] || { echo "release-gate: set GATE_HOST (a Linux ssh host) or WSL_HOST (a Windows ssh host running WSL)" >&2; exit 2; }
DISTRO=${GATE_WSL_DISTRO-}
[ -n "${GATE_HOST-}" ] || [ -z "${WSL_HOST-}" ] || DISTRO=${DISTRO:-Ubuntu-24.04}
prepare_only=0
wait_only=0
candidates=()
while [ $# -gt 0 ]; do
  case $1 in
    --prepare-only) prepare_only=1 ;;
    --wait) wait_only=1 ;;
    -h | --help) sed -n '2,45p' "$0"; exit 0 ;;
    -*) echo "release-gate: unknown option $1" >&2; exit 2 ;;
    *) candidates+=("$1") ;;
  esac
  shift
done

# Every checkout scripts/release-suite.mjs reads (release-setup.mjs's list, plus the compiler).
repositories=(compiler core examples node-compat parallel demos cli targets linux simulator native-webgl-angle windows debugger apple benchmarks)
unpublished=" examples demos benchmarks "
[ ${#candidates[@]} -gt 0 ] || candidates=(compiler)
# name@main: the candidate is what a release of it would merge, origin/main on
# GitHub, not the Mac's tree -- for a repository whose Mac checkout holds
# someone else's unfinished work.
mac=()
for candidate in "${candidates[@]}"; do
  case $candidate in *@main) ;; *@*) echo "release-gate: only name@main is understood, not $candidate" >&2; exit 2 ;; *) mac+=("$candidate") ;; esac
done
candidates=("${candidates[@]%@main}")
for candidate in "${candidates[@]}"; do
  case " ${repositories[*]} " in *" $candidate "*) ;; *) echo "release-gate: $candidate is not a repository the release suite reads" >&2; exit 2 ;; esac
done
candidate_list=" ${candidates[*]} "

here=$(cd "$(dirname "$0")/.." && pwd)
geastack=$(cd "$here/.." && pwd)
for candidate in ${mac[@]+"${mac[@]}"}; do
  [ -d "$geastack/$candidate/.git" ] || { echo "release-gate: no $candidate checkout at $geastack/$candidate" >&2; exit 2; }
done

RSYNC=
for c in $(which -a rsync 2>/dev/null) /opt/homebrew/bin/rsync /usr/local/bin/rsync; do
  if [ -x "$c" ] && [[ $("$c" --version 2>/dev/null | head -1) == rsync\ * ]]; then RSYNC=$c; break; fi
done
[ -n "$RSYNC" ] || { echo "release-gate: needs rsync 3.2.3+ (brew install rsync); /usr/bin/rsync is openrsync" >&2; exit 1; }

# The remote shell, and the rsync that runs beside it.
if [ -n "$DISTRO" ]; then shell="wsl -d $DISTRO -- bash" rsync_path="wsl -d $DISTRO -- rsync"
else shell=bash rsync_path=rsync
fi
wsl() { ssh -o ServerAliveInterval=30 -o ServerAliveCountMax=40 "$HOST" "$shell -s"; }
GATE_ROOT=${GATE_ROOT:-$(echo 'echo "$HOME"' | wsl)/geastack-release-check}

echo "release-gate: candidate(s)${candidate_list}(from the Mac: ${mac[*]:-none}); every other repository from its release branch"

if [ $wait_only = 0 ]; then
# 1. Released state everywhere, the candidate's base at origin/main.
wsl <<EOF
set -euo pipefail
root=$GATE_ROOT
mkdir -p "\$root"
exec 9>"\$root.lock"
flock -n 9 || { echo "release-gate: another gate holds \$root.lock" >&2; exit 1; }
for name in ${repositories[*]}; do
  dir="\$root/\$name"
  [ -d "\$dir/.git" ] || git clone -q -c core.autocrlf=false "https://github.com/geastack/\$name.git" "\$dir"
  ref=release
  case "$unpublished" in *" \$name "*) ref=main ;; esac
  case "$candidate_list" in *" \$name "*) ref=main ;; esac
  git -C "\$dir" fetch -q origin "\$ref"
  git -C "\$dir" checkout -q -f --detach FETCH_HEAD
  git -C "\$dir" clean -q -ffd -e node_modules
  printf 'release-gate: %-19s %-8s %s\n' "\$name" "\$ref" "\$(git -C "\$dir" log -1 --format='%h %cd %s' --date=short | cut -c1-80)"
done
EOF

# 2. The candidates, from the Mac. Their own fixtures may carry a tracked
# node_modules (compiler/test/fixtures/commonjs-module-record), so only the
# top-level install and the .gitignore'd output are left out.
for candidate in ${mac[@]+"${mac[@]}"}; do
  "$RSYNC" -a --delete --mkpath --rsync-path="$rsync_path" -e ssh \
    --exclude=.git --exclude=/node_modules --exclude=.DS_Store --filter=':- .gitignore' \
    "$geastack/$candidate/" "$HOST:$GATE_ROOT/$candidate/"
  echo "release-gate: $candidate copied from the Mac ($(git -C "$geastack/$candidate" rev-parse --short HEAD), $(git -C "$geastack/$candidate" status --porcelain | wc -l | tr -d ' ') uncommitted path(s))"
done

# 3 and 4.
if wsl <<EOF
set -euo pipefail
. ~/.nvm/nvm.sh >/dev/null
# The performance lane builds its Rust comparison servers with cargo.
[ -d "\$HOME/.cargo/bin" ] && PATH="\$HOME/.cargo/bin:\$PATH"
root=$GATE_ROOT
exec 9>"\$root.lock"
flock -n 9 || { echo "release-gate: another gate holds \$root.lock" >&2; exit 1; }
rm -rf "\$root/compiler/dist" "\$root/compiler/measurements/.tsbuildinfo" \
  "\$root/core/packages/geatsc-plugin-gea/dist" "\$root/windows/packages/geastack-windows/dist"
cd "\$root/compiler"
GEASTACK_ROOT="\$root" node scripts/release-setup.mjs > "\$root/release-gate-setup.log" 2>&1 ||
  { tail -30 "\$root/release-gate-setup.log"; echo "release-gate: setup failed (\$root/release-gate-setup.log)"; exit 1; }
echo "release-gate: workspace installed and built"
[ $prepare_only = 1 ] && exit 0
unit=geastack-release-gate
# Every CPU, so the release suite opens availableParallelism()/4 lanes beside
# the compiler suite (5 on the build machine's 20; pinning it to 10 halved that
# and stretched the run past two hours). Only the build checks are bounded:
# unbounded, build-checks.mjs starts every check at once, and that alone
# outgrew the memory cap (the first gate run was OOM-killed there).
cpus=\$(nproc)
build_check_jobs=\${GEATSC_BUILD_CHECK_JOBS:-\$((cpus > 8 ? cpus / 2 : 4))}
# The compiler suite (test/run.mjs) sizes its pool from the machine's FREE
# memory, not this unit's cap, and beside the release lanes 14 workers reached
# 16 GB (the second gate run). 8 is what the pinned runs used and fit.
# The machine runs nothing else during a gate, so the suite gets every CPU and
# the unit all of the memory but 2 GB.
test_jobs=\${TEST_JOBS:-\$cpus}
memory=\$(( \$(awk '/^MemTotal/ { print int(\$2 / 1048576) }' /proc/meminfo) - 2 ))
# The unit outlives the session that started it only with lingering on.
loginctl enable-linger "\$USER" 2>/dev/null || true
systemctl --user reset-failed \$unit 2>/dev/null || true
systemd-run --user --unit=\$unit --slice=geastack.slice -p MemoryMax="\${memory}G" -p MemorySwapMax=0 \
  --setenv=GEATSC_BUILD_CHECK_JOBS="\$build_check_jobs" --setenv=TEST_JOBS="\$test_jobs" \
  --setenv=PATH="\$PATH" --setenv=HOME="\$HOME" --setenv=GEASTACK_ROOT="\$root" --working-directory="\$root/compiler" \
  bash -c 'npm run release:check > "\$GEASTACK_ROOT/release-gate.log" 2>&1; echo "EXIT \$?" >> "\$GEASTACK_ROOT/release-gate.log"' >/dev/null 2>&1
echo "release-gate: release:check running, \$build_check_jobs build checks at a time (unit \$unit, log \$root/release-gate.log)"
EOF
then :
else echo "release-gate: could not start the check" >&2; exit 1
fi
fi

# 5. Wait inside ONE open session, reconnecting at once when it drops. The
# check runs detached in its unit, but WSL powers the distro off ~15 s after
# its last wsl.exe session ends, systemd units and all: a waiter that polled
# with short SSH calls a minute apart let it shut down under the run (08:16
# on 2026-12-15). A dropped connection loses only this waiter, so it retries
# within seconds instead of reporting a failure that has not happened.
# `--wait` re-attaches here to a gate that is already running.
fails=0
while :; do
  state=$(ssh -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 "$HOST" "$shell -c "'"while systemctl --user is-active -q geastack-release-gate; do sleep 20; done; systemctl --user is-active geastack-release-gate"' 2>/dev/null </dev/null) || true
  case $state in
    inactive | failed) break ;;
    *) fails=$((fails + 1)); [ $fails -lt 40 ] || { echo "release-gate: lost the build machine" >&2; exit 1; }; sleep 3 ;;
  esac
done
if wsl <<EOF
root=$GATE_ROOT
grep -aE '^\[[0-9]+/[0-9]+\] FAIL|^✖ |^EXIT [0-9]+' "\$root/release-gate.log" | tail -40 | cut -c1-300
if ! grep -aq '^EXIT 0\$' "\$root/release-gate.log"; then
  echo "release-gate: unit geastack-release-gate ended with result \$(systemctl --user show geastack-release-gate -p Result --value)"
  exit 1
fi
EOF
then echo "release-gate: PASSED for${candidate_list}"
else echo "release-gate: FAILED for${candidate_list}(log: $GATE_ROOT/release-gate.log on $HOST)" >&2; exit 1
fi
