# Qwen On/Off switch: install on Jon's MacBook Pro

The "Qwen on MacBook Pro" card on jonmac.ai/monitor turns Qwen (llama-server, LaunchAgent
`com.jonmac.warmind-llama`) on or off. The Mac side is `qwen-switch.sh`, run every 10 s by the
LaunchAgent `com.jonmac.qwen-switch`. It reports the actual state, reads back on/off and applies one of
two fixed actions. It never runs text from the server.

No secrets in this file. The device secret is on GPU1 at `D:\AgentTeam\secrets\mbp-qwen-switch.secret`.
It is the same value as the Worker secret `MBP_QWEN_SECRET` (see wrangler.jsonc).

The Mac has no python3 or clang (the Xcode licence is not accepted). Use `/bin/zsh`, `curl`, `launchctl`
and `plutil` only. Run the commands below from Git Bash on GPU1:

```
K=C:/Users/jonst/.ssh/macmini_ed25519; M=jonmac@192.168.1.251    # Tailscale fallback: jonmac@100.84.231.59
APP=D:/AgentTeam/worktrees/mbp-qwen-toggle/cloud-apps/command-center   # or any checkout of this app
```

## 1. Read the Qwen plist first (read only, never edit it)

```
ssh -i $K -o ConnectTimeout=10 $M 'plutil -p ~/Library/LaunchAgents/com.jonmac.warmind-llama.plist' | grep -nE '"(ProgramArguments|WorkingDirectory|EnvironmentVariables)"|llama-server|\.sh"|--port' -A1
```

- `ProgramArguments[0]` must be `llama-server`, or a wrapper script that ends in `exec llama-server ...`.
  The switch finds the server by the process listening on the port, and only touches it if that process is
  this user's binary named `llama-server`. If the listener has another name, stop here: the switch would
  report an error and never turn it off.
- Port: the value after `--port` (8080 on Dec 14). If it is not 8080, add `PORT=<port>` to the conf in step 3.
- `EnvironmentVariables`: launchd sets them, but the direct-start fallback (used when Login Items blocks
  launchd) does not copy them. If the plist has any, write down which ones the fallback would miss.
- `WorkingDirectory` is used by the fallback too.

## 2. Copy the script and check it

```
scp -i $K $APP/mac/qwen-switch.sh $M:warmind/qwen-switch.sh
ssh -i $K $M 'zsh -n ~/warmind/qwen-switch.sh && chmod 700 ~/warmind/qwen-switch.sh && echo zsh-n-ok'
```

## 3. Write the conf (mode 600)

The script does nothing while the conf can be read by anyone else, so set mode 600 before the first run.
The secret goes over ssh stdin only, never on a command line, in a log or in chat.

```
URL=https://jonmac-cc-preview-mbpqwen.jon-c95.workers.dev/monitor/api/mbp-qwen/device   # preview
# URL=https://jonmac.ai/monitor/api/mbp-qwen/device                                     # production
{ echo "URL=$URL"; printf 'SECRET=%s\n' "$(cat D:/AgentTeam/secrets/mbp-qwen-switch.secret)"; } \
  | ssh -i $K $M 'umask 077; cat > ~/warmind/qwen-switch.conf; chmod 600 ~/warmind/qwen-switch.conf; stat -f "%Lp %Su" ~/warmind/qwen-switch.conf'
```

Expected output: `600 jonmac`. The Worker the URL points at must have the same value in `MBP_QWEN_SECRET`
(`npx wrangler secret put MBP_QWEN_SECRET [--env preview --name <preview worker>]`, value piped from the file).

## 4. Install the LaunchAgent

```
scp -i $K $APP/mac/com.jonmac.qwen-switch.plist $M:warmind/com.jonmac.qwen-switch.plist.new
ssh -i $K $M 'P=~/Library/LaunchAgents/com.jonmac.qwen-switch.plist; sed "s#/Users/jonmac#$HOME#g" ~/warmind/com.jonmac.qwen-switch.plist.new > $P && rm ~/warmind/com.jonmac.qwen-switch.plist.new && plutil -lint $P && launchctl bootstrap gui/$(id -u) $P && sleep 12 && tail -3 ~/warmind/logs/qwen-switch.log'
```

- The log should end in `desired=... actual=off health=fail fails=0` and the card should show Off (Mac online).
- macOS may show a "Background Items Added" notice. Nothing needs to be clicked.

## Preview or production

The script reads the conf on every run, so you only need to change the `URL=` line and keep mode 600:

```
ssh -i $K $M 'C=~/warmind/qwen-switch.conf; sed -i "" "s#^URL=.*#URL=https://jonmac.ai/monitor/api/mbp-qwen/device#" $C; chmod 600 $C; grep ^URL= $C'
```

Each Worker keeps its own desired state. Set the card on the new target to the state you want before you
switch the URL.

## Update the script

The LaunchAgent and conf stay as they are; copy the new script over and check it. The next run (within 10 s)
uses it. Since the stats cards it also sends CPU, RAM and shared-VRAM numbers (iostat, vm_stat, sysctl,
ioreg; read only, about 1 s per run). An older Worker ignores them.

```
scp -i $K $APP/mac/qwen-switch.sh $M:warmind/qwen-switch.sh.new
ssh -i $K $M 'zsh -n ~/warmind/qwen-switch.sh.new && chmod 700 ~/warmind/qwen-switch.sh.new && mv -f ~/warmind/qwen-switch.sh.new ~/warmind/qwen-switch.sh && echo updated'
```

## Check

- `ssh ... 'tail -5 ~/warmind/logs/qwen-switch.log'` (one line per change, kept under 256 KB).
- `ssh ... 'curl -s 127.0.0.1:8080/health; lsof -nP -iTCP:8080 -sTCP:LISTEN'`.
- When Qwen is Off, launchd keeps `com.jonmac.warmind-llama` disabled, so it stays off after a restart.

## Uninstall

1. Press Turn off on the card and wait until it shows Off. This stops any copy the switch started directly.
2. Remove the switch:

```
ssh -i $K $M 'launchctl bootout gui/$(id -u)/com.jonmac.qwen-switch; rm -f ~/Library/LaunchAgents/com.jonmac.qwen-switch.plist ~/warmind/qwen-switch.sh ~/warmind/qwen-switch.conf ~/warmind/.qwen-switch.state ~/warmind/.qwen-switch.last ~/warmind/logs/qwen-switch.log ~/warmind/logs/qwen-switch.log.1'
```

3. The Qwen plist is unchanged. To let it start at login again: `launchctl enable gui/$(id -u)/com.jonmac.warmind-llama`.
