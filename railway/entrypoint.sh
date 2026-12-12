#!/bin/sh
# Railway wrapper for OpenMAIC: checks the variables, writes the model configuration
# from the provider keys, waits for Postgres, sizes the Node heap to the service's
# memory, runs the app as the unprivileged `nextjs` user, and shows a page that says
# what is wrong (with the deploy still up) instead of crash-looping.
set -u

R=/opt/railway
S=/tmp/railway
mkdir -p "$S"
chmod 755 "$S"
log() { echo "[railway] $*"; }

# Railway passes an optional variable left blank as an empty string; OpenMAIC would
# take some of those as real values (an empty base URL, an empty model list).
for v in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=$/\1/p'); do unset "$v"; done

# --- notice page -------------------------------------------------------------------------
child=""
stop_child() {
  if [ -n "$child" ]; then
    kill -TERM "$child" 2>/dev/null
    wait "$child" 2>/dev/null
    child=""
  fi
}
trap 'stop_child; exit 0' TERM INT

# notice STATUS MESSAGE: serve the page in the background (503 = still starting, the
# healthcheck keeps waiting; 200 = the deployer has to fix something, the deploy stays up).
notice() {
  stop_child
  RAILWAY_NOTICE_STATUS="$1" RAILWAY_NOTICE="$2" node "$R/notice.mjs" &
  child=$!
}
# park MESSAGE: a variable is wrong; show it until the deployer changes it (which redeploys).
park() {
  log "$1"
  notice 200 "$1"
  while :; do wait "$child"; sleep 5; notice 200 "$1"; done
}
pause() { sleep "$1" & wait $!; }

# --- memory -------------------------------------------------------------------------------
# Measured on Railway: about 0.3 GB at rest and up to ~0.45 GB while a course is
# generated. Below MIN the app can't hold its own code and a request.
MIN_MB="${OPENMAIC_MIN_MEMORY_MB:-400}"
limit_mb=8192
if [ -r /sys/fs/cgroup/memory.max ]; then
  max=$(cat /sys/fs/cgroup/memory.max)
  if [ "$max" != "max" ]; then
    limit_mb=$((max / 1024 / 1024))
    [ "$limit_mb" -gt 8192 ] && limit_mb=8192
  fi
fi
if [ "$limit_mb" -lt "$MIN_MB" ]; then
  park "This service has ${limit_mb} MB of memory; OpenMAIC needs at least ${MIN_MB} MB (0.5 GB). Raise the memory limit in the service's Settings > Resources and redeploy."
fi

# --- variables ----------------------------------------------------------------------------
code="${ACCESS_CODE:-}"
if [ -z "$code" ]; then
  park "ACCESS_CODE is empty. It is the password of this OpenMAIC: without it anyone who finds the address can use the app, read your courses and spend your model key. The template generates one; set ACCESS_CODE to a long random value (12 characters or more)."
fi
if [ "${#code}" -lt 12 ]; then
  park "ACCESS_CODE is only ${#code} characters long. It is the only thing guarding this OpenMAIC and your model key, so use 12 characters or more (the template generates 32)."
fi

case "${DATABASE_URL:-}" in
  postgres://?*|postgresql://?*) ;;
  "") park "DATABASE_URL is empty. OpenMAIC keeps every course in Postgres; set it to \${{Postgres.DATABASE_URL}} (the template does)." ;;
  *) park "DATABASE_URL must be a Postgres URL (postgresql://user:password@host:5432/database). The template sets it to \${{Postgres.DATABASE_URL}}." ;;
esac

# One library for everyone who has the access code (upstream's Docker default). Set
# OWNER_SINGLE_USER=false for one library per browser instead.
export OWNER_SINGLE_USER="${OWNER_SINGLE_USER:-true}"
[ -n "${OPENMAIC_SECRET_KEY:-}" ] ||
  log "OPENMAIC_SECRET_KEY is not set: keys saved in Model Settings are sealed with a key OpenMAIC keeps on the volume (data/instance-secret.key)."

# --- volume -------------------------------------------------------------------------------
# Railway mounts volumes owned by root; the app runs as nextjs (uid 1001).
grep -q " /app/data " /proc/mounts ||
  log "No volume is mounted at /app/data: uploaded materials will be lost on every redeploy. Add a volume at /app/data."
chown nextjs:nodejs /app/data
find /app/data -xdev ! -user nextjs -exec chown nextjs:nodejs {} + 2>/dev/null
su-exec nextjs sh -c 'touch /app/data/.railway-write-test && rm -f /app/data/.railway-write-test' ||
  park "OpenMAIC cannot write to /app/data. Check the volume attached at /app/data."

# --- model configuration ------------------------------------------------------------------
msg=$(node "$R/config.mjs" "$S/openmaic.yml")
rc=$?
case "$rc" in
  0) export OPENMAIC_CONFIG="$S/openmaic.yml"; log "$msg" ;;
  1) unset OPENMAIC_CONFIG
     log "No model key in the variables (OPENROUTER_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_API_KEY, DEEPSEEK_API_KEY): OpenMAIC uses the providers added in the app under Settings > Model Services, and asks for one until there is." ;;
  *) park "$msg" ;;
esac

# --- Node heap ----------------------------------------------------------------------------
# Next.js plus OpenMAIC's own code is ~0.2 GB outside the JS heap; give the heap a bit
# over half of the rest of the limit (≈260 MB at 0.5 GB, ≈520 MB at 1 GB, 2 GB at most).
heap="${OPENMAIC_HEAP_MB:-}"
if [ -z "$heap" ]; then
  heap=$((limit_mb * 55 / 100))
  [ "$heap" -lt 192 ] && heap=192
  [ "$heap" -gt 2048 ] && heap=2048
fi
case "${NODE_OPTIONS:-}" in
  *max-old-space-size*) ;;
  *) export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=$heap" ;;
esac
log "OpenMAIC ${OPENMAIC_VERSION:-}: memory limit ${limit_mb} MB, Node heap ${heap} MB."

# --- Postgres -----------------------------------------------------------------------------
# Wait while it is starting (503: the healthcheck waits); after 4 minutes, or when it
# refuses the login, show the page with 200 so the deploy stays up, and keep trying.
wait_for_db() {
  waited=0
  shown=""
  while :; do
    out=$(node "$R/dbcheck.mjs")
    rc=$?
    if [ "$rc" = 0 ]; then
      log "$out"
      stop_child
      return 0
    fi
    if [ "$rc" = 2 ] && [ "$waited" -lt 240 ]; then
      text="Waiting for Postgres. $out"
      status=503
      step=3
    else
      text="$out Fix DATABASE_URL (the template sets it to \${{Postgres.DATABASE_URL}}) or check that the Postgres service is running. OpenMAIC keeps trying every 30 seconds."
      status=200
      step=30
    fi
    if [ "$text" != "$shown" ]; then
      log "$out"
      notice "$status" "$text"
      shown="$text"
    fi
    pause "$step"
    waited=$((waited + step))
  done
}

# --- run OpenMAIC; on a crash show why, then try again ---------------------------------
# Railway may set HOSTNAME to the container's name; Next.js would then listen on that.
export HOSTNAME=0.0.0.0
fifo="$S/app.out"
boot="$S/boot.txt"
tries=0
while :; do
  wait_for_db
  rm -f "$fifo" "$boot"
  mkfifo "$fifo"
  # Copy the app's output to the deploy logs and keep its "[boot]" refusal (the
  # configuration error it exits with) for the notice page. Ignores TERM so the app's
  # shutdown lines still get through.
  (trap '' TERM INT; exec awk -v f="$boot" '
     { print; fflush() }
     /^\[boot\]/ { b = 1 }
     b && !/^\[boot\]/ && !/^  / { b = 0 }
     b && n < 25 { print > f; fflush(f); n++ }' < "$fifo") &
  started=$(date +%s)
  cd /app
  su-exec nextjs node --experimental-async-context-frame server.js > "$fifo" 2>&1 &
  child=$!
  wait "$child"
  code=$?
  child=""
  wait 2>/dev/null
  [ $(( $(date +%s) - started )) -gt 600 ] && tries=0
  tries=$((tries + 1))
  delay=$((tries * 20)); [ "$delay" -gt 300 ] && delay=300
  if [ -s "$boot" ]; then
    why="OpenMAIC refused its configuration:

$(cat "$boot")

Fix the variable it names in the Variables tab (Railway then redeploys)."
  elif [ "$code" = 137 ]; then
    why="OpenMAIC was killed, most likely for running out of memory (limit ${limit_mb} MB). Raise the service's memory limit in Settings > Resources, or lower OPENMAIC_HEAP_MB."
  else
    why="OpenMAIC stopped with exit code $code. The reason is in this service's deploy logs just above this message."
  fi
  log "OpenMAIC exited with code $code (attempt $tries); showing the notice page, next start in ${delay}s."
  notice 200 "$why

OpenMAIC starts again by itself in ${delay} seconds (attempt $tries)."
  pause "$delay"
done
