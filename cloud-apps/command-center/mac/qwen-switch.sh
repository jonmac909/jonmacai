#!/bin/zsh
# Qwen on/off switch for Jon's MacBook Pro (repo: cloud-apps/command-center/mac/qwen-switch.sh, install: mac/INSTALL.md).
# Installed as ~/warmind/qwen-switch.sh, run every 10 s by LaunchAgent com.jonmac.qwen-switch (/bin/zsh).
# Written in the zsh/bash common subset so test/mbp-qwen-mac.test.mjs can run it under bash with stub tools.
# Each run: look (launchd job, the process LISTENING on the Qwen port, /health), report actual on|off|starting|error to
# jonmac.ai/monitor, read back desired on|off and apply ONE of two fixed actions. Server text is only compared, never run.
# Conf ~/warmind/qwen-switch.conf, mode 600 (while anyone else can read it the script does nothing), KEY=VALUE lines,
# read line by line (never sourced):
#   URL=https://jonmac.ai/monitor/api/mbp-qwen/device
#   SECRET=<device secret, same as the worker's MBP_QWEN_SECRET>
#   PORT=8080   (optional; must be the port in the com.jonmac.warmind-llama plist)
umask 077
PATH=/usr/bin:/bin:/usr/sbin:/sbin
LABEL=com.jonmac.warmind-llama
DOMAIN=gui/$UID
DIR=$HOME/warmind
CONF=$DIR/qwen-switch.conf
PLIST=$HOME/Library/LaunchAgents/$LABEL.plist
LOG=$DIR/logs/qwen-switch.log
SRVLOG=$DIR/logs/llama-server.log
LAST=$DIR/.qwen-switch.last    # last status line logged (log on change only)
STATE=$DIR/.qwen-switch.state  # STARTED (epoch of our last start), FAILS (failed starts in a row), NEXT (no start before)
GRACE=30                       # a start with no listener and no running job after this many seconds has failed
NUM='^[0-9]+$'

size() { local n; n=$(wc -c < "$1" 2>/dev/null); printf '%s' $(( n + 0 )); }

log() {
  mkdir -p "$DIR/logs"
  [[ -f $LOG ]] && (( $(size "$LOG") > 131072 )) && mv -f "$LOG" "$LOG.1"
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')" "$*" >> "$LOG"
}

# Log a status line only when it differs from the last one.
note() {
  [[ -r $LAST && "$(< "$LAST")" == "$1" ]] && return 0
  log "$1"
  printf '%s\n' "$1" > "$LAST"
}

[[ -f $CONF ]] || { note "no conf at $CONF (see mac/INSTALL.md); doing nothing"; exit 0; }
mode=$(stat -f '%Lp %u' "$CONF" 2>/dev/null)
[[ $mode == "600 $UID" || $mode == "400 $UID" ]] || {
  note "conf $CONF must be mine and mode 600 (is: ${mode:-unknown}); doing nothing until chmod 600"; exit 0; }
URL= SECRET= PORT=8080
port_re='^[1-9][0-9]{0,4}$'
while IFS='=' read -r k v || [[ -n $k ]]; do
  v=${v%$'\r'}
  case $k in
    URL) URL=$v ;;
    SECRET) SECRET=$v ;;
    PORT) [[ $v =~ $port_re ]] && (( v <= 65535 )) && PORT=$v ;;
  esac
done < "$CONF"
[[ $URL == https://* && ${#SECRET} -ge 32 ]] || { note "conf needs URL=https://... and SECRET= (32+ chars); doing nothing"; exit 0; }

STARTED=0 FAILS=0 NEXT=0
if [[ -r $STATE ]]; then
  while IFS='=' read -r k v || [[ -n $k ]]; do
    [[ $v =~ $NUM ]] || continue
    case $k in STARTED) STARTED=$v ;; FAILS) FAILS=$v ;; NEXT) NEXT=$v ;; esac
  done < "$STATE"
fi
save_state() { printf 'STARTED=%s\nFAILS=%s\nNEXT=%s\n' "$STARTED" "$FAILS" "$NEXT" > "$STATE"; }

# The server is found by the process LISTENING on PORT, never by a pid file or a process name. A listener is ours
# only if it is this user's llama-server (launchd's copy or a direct one); anything else on the port is never touched.
listeners() {
  local p u c
  OURS= OTHER=
  while read -r p; do
    [[ $p =~ $NUM ]] || continue
    read -r u c <<< "$(ps -p "$p" -o uid= -o comm= 2>/dev/null)"
    if [[ $u == "$UID" && ( $c == llama-server || $c == */llama-server ) ]]; then OURS="$OURS$p"$'\n'
    else OTHER="$OTHER$p "
    fi
  done <<< "$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null)"
}

probe() {
  local info
  LOADED=0 JOBRUN=0 CODE= HEALTH=fail
  if info=$(launchctl print "$DOMAIN/$LABEL" 2>/dev/null); then
    LOADED=1
    [[ $info == *'state = running'* ]] && JOBRUN=1
    CODE=$(printf '%s\n' "$info" | awk -F' = ' '/last exit code/ {print $2; exit}')
  fi
  listeners
  curl -q -s -m 3 "http://127.0.0.1:$PORT/health" 2>/dev/null | grep -q '"ok"' && HEALTH=ok
}

classify() {
  if [[ $HEALTH == ok ]]; then ACTUAL=on
  elif [[ -n $OTHER && -z $OURS ]]; then ACTUAL=error      # port taken by something that is not Qwen
  elif [[ -n $OURS ]] || (( JOBRUN )); then ACTUAL=starting # loading the model
  elif (( FAILS )); then ACTUAL=error                       # failed start, backing off
  elif (( STARTED )); then ACTUAL=starting                  # just started, not listening yet
  elif (( LOADED )) && [[ -n $CODE && $CODE != 0 && $CODE != *never* ]]; then ACTUAL=error
  else ACTUAL=off                                           # includes a loaded job that is idle
  fi
}

# The Mac's own load for the monitor's CPU / RAM / VRAM (shared) tiles, read once per run (the 2nd report reuses it).
# STATS is a JSON fragment of whole numbers only; a value that is missing or not a number is left out.
# cpu: busy % of all cores over the last second (iostat sleeps 1 s, ~0 CPU). ram_used: anonymous - purgeable + wired +
# compressed pages, in bytes. gpu_mem: bytes the GPU holds in the shared memory (Apple Silicon has no separate VRAM).
stats() {
  local v io gpu
  STATS=
  io=$(iostat -n 0 -c 2 -w 1 2>/dev/null | tail -1)
  v=$(printf '%s\n' "$io" | awk '$3 ~ /^[0-9]+$/ && $3 <= 100 {print 100 - $3}')
  [[ $v =~ $NUM ]] && STATS="$STATS,\"cpu\":$v"
  v=$(vm_stat 2>/dev/null | awk 'NR == 1 {ps = $8} /^Anonymous pages:/ {a = $NF} /^Pages purgeable:/ {p = $NF}
    /^Pages wired down:/ {w = $NF} /^Pages occupied by compressor:/ {c = $NF}
    END {u = (a - p + w + c) * ps; if (ps + 0 > 0 && a != "" && u >= 0) printf "%.0f", u}')
  [[ $v =~ $NUM ]] && STATS="$STATS,\"ram_used\":$v"
  v=$(sysctl -n hw.memsize 2>/dev/null)
  [[ $v =~ $NUM ]] && STATS="$STATS,\"ram_total\":$v"
  gpu=$(ioreg -r -d 1 -w 0 -c IOAccelerator 2>/dev/null)
  v=$(printf '%s\n' "$gpu" | grep -o '"In use system memory"=[0-9]*' | head -1 | cut -d= -f2)
  [[ $v =~ $NUM ]] && STATS="$STATS,\"gpu_mem\":$v"
  v=$(printf '%s\n' "$gpu" | grep -o '"Device Utilization %"=[0-9]*' | head -1 | cut -d= -f2)
  [[ $v =~ $NUM ]] && STATS="$STATS,\"gpu_busy\":$v"
  return 0
}

# POST the report; the answer is exactly {"desired":"on"|"off"|null}. The secret goes to curl on stdin (-K -), never
# argv; -q first so ~/.curlrc is ignored.
report() {
  local out code
  DESIRED=
  out=$(printf 'header = "Authorization: Bearer %s"\n' "$SECRET" | curl -q -sS -m 8 -K - -X POST \
    -H 'Content-Type: application/json' -d "{\"actual\":\"$ACTUAL\",\"health\":\"$HEALTH\"$STATS}" \
    -w '\n%{http_code}' "$URL" 2>/dev/null) || { note "monitor unreachable"; return 1; }
  code=${out##*$'\n'}
  [[ $code == 200 ]] || { note "monitor answered HTTP $code"; return 1; }
  case ${out%$'\n'*} in
    '{"desired":"on"}') DESIRED=on ;;
    '{"desired":"off"}') DESIRED=off ;;
  esac
  return 0
}

# Fallback when launchd will not run the job (for example its Login Items switch is off): start the same
# ProgramArguments from its plist as this agent's own child (the switch plist sets AbandonProcessGroup).
start_direct() {
  local -a args
  local i=0 a wd
  while (( i < 64 )) && a=$(plutil -extract ProgramArguments.$i raw -o - "$PLIST" 2>/dev/null); do
    args+=("$a"); i=$(( i + 1 ))
  done
  (( ${#args[@]} )) || { log "cannot read ProgramArguments from $PLIST; not starting"; return 1; }
  wd=$(plutil -extract WorkingDirectory raw -o - "$PLIST" 2>/dev/null) && [[ -d $wd ]] && cd "$wd"
  mkdir -p "$DIR/logs"
  [[ -f $SRVLOG ]] && (( $(size "$SRVLOG") > 8388608 )) && mv -f "$SRVLOG" "$SRVLOG.1"
  nohup "${args[@]}" >> "$SRVLOG" 2>&1 < /dev/null &
  log "launchd did not run $LABEL; started its ProgramArguments directly, pid $!"
}

turn_on() {
  STARTED=$now; save_state
  launchctl enable "$DOMAIN/$LABEL" 2>/dev/null
  launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null
  launchctl kickstart "$DOMAIN/$LABEL" >/dev/null 2>&1
  sleep 3
  probe
  if (( JOBRUN )) || [[ -n $OURS ]]; then log "turned on via launchd"; return 0; fi
  # Direct start only when launchd no longer has the job (else it could start a second copy) and nothing listens.
  if (( LOADED )); then
    launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
    if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
      log "$LABEL is loaded but not running and bootout failed; not starting a second copy"; return 1
    fi
  fi
  [[ -z $OURS$OTHER ]] || { log "port $PORT already has a listener; not starting"; return 1; }
  start_direct
}

turn_off() {
  local p i
  (( LOADED )) && { launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || log "bootout $LABEL failed"; }
  launchctl disable "$DOMAIN/$LABEL" 2>/dev/null  # stays off after a restart until the page says On again
  listeners  # bootout stopped launchd's copy; a llama-server still on PORT is a direct copy
  while read -r p; do
    [[ $p =~ $NUM ]] || continue
    kill "$p" 2>/dev/null
    for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$p" 2>/dev/null || break; sleep 0.5; done
    kill -0 "$p" 2>/dev/null && kill -9 "$p" 2>/dev/null
    log "stopped llama-server pid $p on port $PORT"
  done <<< "$OURS"
  STARTED=0 FAILS=0 NEXT=0; save_state
  log "turned off"
}

probe
now=$(date +%s)
[[ $HEALTH == ok ]] && (( STARTED || FAILS || NEXT )) && { STARTED=0 FAILS=0 NEXT=0; save_state; }
# Our start shows nothing listening and no running job after GRACE: it failed. Back off 30 s, 60 s, 120 s ... 10 min.
if (( STARTED )) && [[ -z $OURS ]] && (( ! JOBRUN && now - STARTED >= GRACE )); then
  FAILS=$(( FAILS + 1 ))
  if (( FAILS >= 6 )); then d=600; else d=$(( 30 << (FAILS - 1) )); fi
  STARTED=0 NEXT=$(( now + d )); save_state
  log "start failed ($FAILS in a row); next try in ${d}s"
fi
classify
stats
report || exit 0
acted=
if [[ $DESIRED == on ]]; then
  if [[ $HEALTH != ok && -z $OURS$OTHER ]] && (( ! JOBRUN && ! STARTED && now >= NEXT )); then turn_on; acted=1; fi
elif [[ $DESIRED == off ]]; then
  if [[ -n $OURS ]] || (( LOADED || JOBRUN || STARTED || FAILS || NEXT )); then turn_off; acted=1; fi
fi
if [[ -n $acted ]]; then sleep 1; probe; classify; report; fi
note "desired=${DESIRED:-none} actual=$ACTUAL health=$HEALTH fails=$FAILS${OTHER:+ port $PORT taken by pid $OTHER}"
exit 0
