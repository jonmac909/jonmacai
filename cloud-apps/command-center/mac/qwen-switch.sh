#!/bin/zsh
# Qwen on/off switch for Jon's MacBook Pro (repo: cloud-apps/command-center/mac/qwen-switch.sh).
# Installed as ~/warmind/qwen-switch.sh, run every 10 s by LaunchAgent com.jonmac.qwen-switch.
# Each run: report what it sees (actual on|off|starting|error, health ok|fail) to jonmac.ai/monitor, read back what
# Jon wants (desired on|off) and apply ONE of two fixed actions. Text from the server is only matched, never run.
# Conf ~/warmind/qwen-switch.conf (chmod 600), KEY=VALUE lines, read line by line (never sourced):
#   URL=https://jonmac.ai/monitor/api/mbp-qwen/device
#   SECRET=<device secret, same as the worker's MBP_QWEN_SECRET>
#   PORT=8080   (optional, llama-server port)
umask 077
PATH=/usr/bin:/bin:/usr/sbin:/sbin
LABEL=com.jonmac.warmind-llama
DOMAIN=gui/$UID
DIR=$HOME/warmind
CONF=$DIR/qwen-switch.conf
PLIST=$HOME/Library/LaunchAgents/$LABEL.plist
LOG=$DIR/logs/qwen-switch.log
LAST=$DIR/.qwen-switch.last
PIDF=$DIR/qwen-direct.pid

log() {
  mkdir -p $DIR/logs
  if [[ -f $LOG ]] && (( $(stat -f %z $LOG) > 131072 )); then mv -f $LOG $LOG.1; fi
  print -r -- "$(date '+%Y-%m-%d %H:%M:%S %Z') $*" >> $LOG
}

URL= SECRET= PORT=8080
[[ -r $CONF ]] || { log "no conf at $CONF"; exit 0; }
while IFS='=' read -r k v; do
  v=${v%$'\r'}
  case $k in
    URL) URL=$v ;;
    SECRET) SECRET=$v ;;
    PORT) [[ $v == <1-65535> ]] && PORT=$v ;;
  esac
done < $CONF
[[ $URL == https://* && ${#SECRET} -ge 32 ]] || { log "conf needs URL=https://... and SECRET= (32+ chars)"; exit 0; }

# llama-server started by this script when launchd would not run the LaunchAgent (pid file written below).
direct_pid() {
  local p
  [[ -r $PIDF ]] || return 1
  p=$(<$PIDF)
  [[ $p == <-> ]] || return 1
  ps -p $p -o comm= 2>/dev/null | grep -q llama-server || return 1
  print -r -- $p
}

probe() {
  local info code
  LOADED=0 RUNNING=0 HEALTH=fail code=
  if info=$(launchctl print $DOMAIN/$LABEL 2>/dev/null); then
    LOADED=1
    [[ $info == *'state = running'* ]] && RUNNING=1
    code=$(print -r -- "$info" | awk -F' = ' '/last exit code/ {print $2; exit}')
  fi
  direct_pid >/dev/null && RUNNING=1
  curl -s -m 3 http://127.0.0.1:$PORT/health 2>/dev/null | grep -q '"ok"' && HEALTH=ok
  if [[ $HEALTH == ok ]]; then ACTUAL=on
  elif (( RUNNING )); then ACTUAL=starting
  elif (( LOADED )) && [[ -n $code && $code != 0 && $code != *never* ]]; then ACTUAL=error
  elif (( LOADED )); then ACTUAL=starting
  else ACTUAL=off
  fi
}

# POST the report; the answer is {"desired":"on"|"off"|null}. The secret goes to curl on stdin (-K -), never argv.
report() {
  local out
  DESIRED=
  out=$(print -r -- "header = \"Authorization: Bearer $SECRET\"" | curl -sS -m 8 -K - -X POST \
    -H 'Content-Type: application/json' -d "{\"actual\":\"$ACTUAL\",\"health\":\"$HEALTH\"}" \
    -w '\n%{http_code}' "$URL" 2>/dev/null) || return 1
  [[ ${out##*$'\n'} == 200 ]] || { log "monitor answered ${out##*$'\n'}"; return 1; }
  case $out in
    *'"desired":"on"'*) DESIRED=on ;;
    *'"desired":"off"'*) DESIRED=off ;;
  esac
  return 0
}

# Fallback when launchd will not run the LaunchAgent (for example its Login Items switch is off): start the same
# ProgramArguments from its plist as this agent's own child (the switch plist sets AbandonProcessGroup).
start_direct() {
  local -a args
  local i=0 a pid
  while a=$(plutil -extract ProgramArguments.$i raw -o - $PLIST 2>/dev/null); do args+=("$a"); (( i++ )); done
  (( ${#args} )) || { log "cannot read ProgramArguments from $PLIST"; return 1; }
  mkdir -p $DIR/logs
  nohup "${args[@]}" >> $DIR/logs/llama-server.log 2>&1 < /dev/null &
  pid=$!
  print -r -- $pid > $PIDF
  log "launchd did not run $LABEL; started llama-server directly, pid $pid"
}

turn_on() {
  launchctl enable $DOMAIN/$LABEL 2>/dev/null
  launchctl print $DOMAIN/$LABEL >/dev/null 2>&1 || launchctl bootstrap $DOMAIN $PLIST 2>/dev/null
  launchctl kickstart $DOMAIN/$LABEL >/dev/null 2>&1
  sleep 3
  if launchctl print $DOMAIN/$LABEL 2>/dev/null | grep -q 'state = running'; then
    log "turned on via launchd"
    return 0
  fi
  launchctl bootout $DOMAIN/$LABEL 2>/dev/null
  start_direct
}

turn_off() {
  local p i
  launchctl print $DOMAIN/$LABEL >/dev/null 2>&1 && launchctl bootout $DOMAIN/$LABEL 2>/dev/null
  launchctl disable $DOMAIN/$LABEL 2>/dev/null  # stays off after a restart until the page says On again
  if p=$(direct_pid); then
    kill $p 2>/dev/null
    for i in {1..10}; do kill -0 $p 2>/dev/null || break; sleep 0.5; done
    kill -0 $p 2>/dev/null && kill -9 $p 2>/dev/null
  fi
  rm -f $PIDF
  log "turned off"
}

probe
report || exit 0
acted=
if [[ $DESIRED == on ]] && (( ! RUNNING )) && [[ $HEALTH != ok ]]; then turn_on; acted=1
elif [[ $DESIRED == off ]] && (( LOADED || RUNNING )); then turn_off; acted=1
fi
if [[ -n $acted ]]; then sleep 1; probe; report; fi
line="desired=${DESIRED:-none} actual=$ACTUAL health=$HEALTH"
[[ -r $LAST && "$(<$LAST)" == "$line" ]] || { log "$line"; print -r -- "$line" > $LAST; }
exit 0
