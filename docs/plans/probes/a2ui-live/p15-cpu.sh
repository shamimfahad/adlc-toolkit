#!/bin/sh
# P15 live CPU sampler (probe-only). Samples the newest `claude` process's %CPU
# once a second for N seconds and prints the mean and max.
#   sh p15-cpu.sh [seconds=30] [pid]
SECS=${1:-30}
PID=${2:-$(pgrep -n -x claude || pgrep -n claude)}
[ -z "$PID" ] && { echo "no claude process found; pass its pid as the 2nd argument"; exit 1; }
echo "sampling pid $PID for ${SECS}s ..."
i=0; : > /tmp/p15-cpu.$$
while [ $i -lt "$SECS" ]; do ps -o %cpu= -p "$PID" >> /tmp/p15-cpu.$$ || break; sleep 1; i=$((i+1)); done
awk '{s+=$1; if($1>m)m=$1} END {printf "pid '"$PID"' · %d samples · mean %.1f%% · max %.1f%%\n", NR, s/NR, m}' /tmp/p15-cpu.$$
rm -f /tmp/p15-cpu.$$
