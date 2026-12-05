#!/usr/bin/env bash
# Kill whatever is listening on the six app ports (Windows: netstat + taskkill; killing the
# npm/nohup wrapper does not free the port).
for p in 3001 3002 3003 5173 5174 5175; do
  for pid in $(netstat -ano | awk -v p=":$p" '$2 ~ p"$" && $4 == "LISTENING" {print $5}' | sort -u); do
    taskkill //F //T //PID "$pid" >/dev/null 2>&1 && echo "stopped port $p (pid $pid)"
  done
done
