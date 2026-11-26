#!/usr/bin/env bash
# Starts everything WE, HUMANITY needs on this Mac: n8n, the render server and Studio.
# Services already running are left alone. Logs go to $TMPDIR/wehumanity-logs.
#
#   scripts/start.sh            start what is missing, check setup, open Studio
#   scripts/start.sh --no-open  same, without opening the browser
#   scripts/start.sh status     show what is running
#   scripts/start.sh stop       stop the three services (video jobs keep running)
#   scripts/start.sh restart    stop, then start
#   scripts/start.sh logs       follow all logs

set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${TMPDIR:-/tmp/}wehumanity-logs"
STUDIO_URL="http://127.0.0.1:5695"
N8N_BIN="${N8N_BIN:-$HOME/.npm-global/bin/n8n}"
SERVICE_PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.npm-global/bin:$HOME/.local/bin:$HOME/.opencode/bin"

# name | port | command | health URL | seconds to wait | text that identifies our process
SERVICES=(
  "n8n|5678|$N8N_BIN start|http://127.0.0.1:5678/healthz|120|n8n start"
  "render|5690|node scripts/render-server.js|http://127.0.0.1:5690/health|20|scripts/render-server.js"
  "studio|5695|node app/server.js|$STUDIO_URL/api/stories|30|app/server.js"
)

if [[ -t 1 ]]; then OK=$'\e[32m✓\e[0m'; WARN=$'\e[33m!\e[0m'; BAD=$'\e[31m✗\e[0m'; else OK='ok'; WARN='!'; BAD='x'; fi
problems=0
say() { printf '  %s %s\n' "$1" "$2"; }

pid_on() { lsof -tnP -iTCP:"$1" -sTCP:LISTEN 2>/dev/null | head -1; }
healthy() { curl -fs -m 5 -o /dev/null "$1"; }

start_one() {
  IFS='|' read -r name port cmd url wait _ <<<"$1"
  if [[ -n "$(pid_on "$port")" ]]; then
    if healthy "$url"; then say "$OK" "$name already running (port $port)"; else say "$WARN" "$name is on port $port but not answering yet"; fi
    return
  fi
  mkdir -p "$LOG_DIR"
  printf '\n=== %s started %s ===\n' "$name" "$(date)" >>"$LOG_DIR/$name.log"
  cd "$ROOT" || return
  nohup env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" SHELL="${SHELL:-/bin/zsh}" \
    LANG="${LANG:-en_US.UTF-8}" TMPDIR="${TMPDIR:-/tmp/}" PATH="$SERVICE_PATH" \
    $cmd >>"$LOG_DIR/$name.log" 2>&1 </dev/null &
  disown
  printf '  … starting %s' "$name"
  for ((i = 0; i < wait; i++)); do
    if healthy "$url"; then printf '\r'; say "$OK" "$name started (port $port)       "; return; fi
    sleep 1
  done
  printf '\r'; say "$BAD" "$name did not answer within ${wait}s; see $LOG_DIR/$name.log"
  problems=$((problems + 1))
}

stop_one() {
  IFS='|' read -r name port _ _ _ match <<<"$1"
  local pid; pid="$(pid_on "$port")"
  if [[ -z "$pid" ]]; then say "$OK" "$name not running"; return; fi
  if ! ps -o command= -p "$pid" | grep -qF "$match"; then
    say "$WARN" "port $port is used by something else ($(ps -o command= -p "$pid" | cut -c1-60)); left alone"
    return
  fi
  kill "$pid"
  for _ in {1..20}; do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
  if kill -0 "$pid" 2>/dev/null; then kill -9 "$pid"; fi
  say "$OK" "$name stopped"
}

status() {
  for svc in "${SERVICES[@]}"; do
    IFS='|' read -r name port _ url _ _ <<<"$svc"
    if [[ -z "$(pid_on "$port")" ]]; then say "$BAD" "$name not running"
    elif healthy "$url"; then say "$OK" "$name running (port $port)"
    else say "$WARN" "$name on port $port, not answering"; fi
  done
  if pgrep -f '/task-runner/dist/start.js' >/dev/null; then say "$OK" "n8n code runner ready"; else say "$WARN" "n8n code runner not ready (Code nodes will fail)"; fi
  local job; job="$(pgrep -fl 'scripts/video/job.js' | awk '{print $4}' | head -1)"
  if [[ -n "$job" ]]; then say "$OK" "a video is being made ($job)"; fi
}

checks() {
  echo "Setup"
  local major; major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
  if (( major >= 20 )); then say "$OK" "Node $(node -v)"; else say "$BAD" "Node 20 or later is needed"; problems=$((problems + 1)); fi
  [[ -x "$N8N_BIN" ]] || { say "$BAD" "n8n not found at $N8N_BIN (set N8N_BIN)"; problems=$((problems + 1)); }
  [[ -x "${CHROME_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}" ]] || say "$WARN" "Google Chrome not found: slides cannot be rendered (set CHROME_BIN)"
  [[ -f "$ROOT/.env" ]] || say "$WARN" ".env missing: publishing and storage will not work"
  [[ -f "$ROOT/firebase-service-account.json" ]] || say "$WARN" "firebase-service-account.json missing: images and publishing will not work"

  # Story videos
  if [[ ! -d "$ROOT/video/reels/node_modules" ]]; then
    say "…" "installing video packages (one time)"
    if (cd "$ROOT/video/reels" && npm ci --ignore-scripts --no-audit --no-fund >"$LOG_DIR/video-install.log" 2>&1); then say "$OK" "video packages installed"
    else say "$WARN" "video package install failed; see $LOG_DIR/video-install.log"; fi
  fi
  if [[ -d "$ROOT/video/reels/node_modules" && -z "$(ls "$ROOT/video/reels/node_modules/.remotion/chrome-headless-shell" 2>/dev/null)" ]]; then
    say "…" "downloading the video renderer's browser (one time)"
    (cd "$ROOT/video/reels" && npx --no-install remotion browser ensure >"$LOG_DIR/video-install.log" 2>&1) \
      && say "$OK" "video renderer ready" || say "$WARN" "video renderer download failed; see $LOG_DIR/video-install.log"
  fi
  [[ -x /opt/homebrew/bin/ffmpeg || -n "${FFMPEG_BIN:-}" ]] || say "$WARN" "ffmpeg missing (brew install ffmpeg): videos cannot be checked"
  if "$HOME/.local/bin/claude" auth status 2>/dev/null | grep -q '"loggedIn": true'; then say "$OK" "Claude Code signed in (writes videos)"
  else say "$WARN" "Claude Code not signed in: run  claude auth login  before generating videos"; fi
  grep -qE '^VIDEO_OPENCODE_MODEL=.+' "$ROOT/.env" 2>/dev/null || say "$WARN" "no backup video agent (VIDEO_OPENCODE_MODEL in .env)"
  if ! grep -qE '^VIDEO_NARRATION=(off|false|0|no)' "$ROOT/.env" 2>/dev/null && ! grep -qE '^GEMINI_API_KEY=.+' "$ROOT/.env" 2>/dev/null; then
    say "$WARN" "no GEMINI_API_KEY in .env: videos cannot be narrated (or set VIDEO_NARRATION=off)"
  fi
}

start() {
  echo "Services"
  for svc in "${SERVICES[@]}"; do start_one "$svc"; done
  for _ in {1..30}; do pgrep -f '/task-runner/dist/start.js' >/dev/null && break; sleep 1; done
  if pgrep -f '/task-runner/dist/start.js' >/dev/null; then say "$OK" "n8n code runner ready"; else say "$WARN" "n8n code runner not ready yet; wait before starting a pipeline"; fi
  checks
  echo
  if (( problems )); then echo "Finished with $problems problem(s) above."; else echo "Ready."; fi
  echo "  Studio  $STUDIO_URL"
  echo "  n8n     http://127.0.0.1:5678"
  echo "  Logs    $LOG_DIR"
  [[ "${1:-}" != "--no-open" ]] && (( ! problems )) && open "$STUDIO_URL"
  return $(( problems > 0 ))
}

case "${1:-start}" in
  start | --no-open) start "${1:-}" ;;
  status) status ;;
  stop) for ((i = ${#SERVICES[@]} - 1; i >= 0; i--)); do stop_one "${SERVICES[i]}"; done ;;
  restart) for ((i = ${#SERVICES[@]} - 1; i >= 0; i--)); do stop_one "${SERVICES[i]}"; done; start "${2:-}" ;;
  logs) mkdir -p "$LOG_DIR"; touch "$LOG_DIR"/{n8n,render,studio}.log; tail -n 20 -F "$LOG_DIR"/{n8n,render,studio}.log ;;
  *) sed -n '2,10p' "$0"; exit 2 ;;
esac
