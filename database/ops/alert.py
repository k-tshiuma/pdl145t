"""E-mail alerts for the BCS maintenance jobs and services.

  alert.py failed <name>    a job or service failed: e-mail, then at most every 6 hours
                            while it keeps failing
  alert.py ok <name>        it succeeded: one "recovered" e-mail if an alert was sent

<name> is a job (backup, restore_check, healthcheck) or a service (bcs-births...). The
e-mail carries the end of its log: the systemd journal on Linux, .run-logs/ops/<job>.log
on Windows. Every alert is also appended to .run-logs/ops/alerts.log.

Settings (deploy/.env): BCS_ALERT_EMAIL (recipients, comma-separated), BCS_SMTP_HOST
(default smtp.gmail.com), BCS_SMTP_PORT (default 587, STARTTLS), BCS_SMTP_USER,
BCS_SMTP_PASSWORD (for Gmail: an app password), BCS_SMTP_FROM (default BCS_SMTP_USER),
BCS_ALERT_REPEAT_HOURS (default 6). Without them, alerts are only logged.

  alert.py test             send a test e-mail now
"""
import json
import os
import shutil
import smtplib
import socket
import subprocess
import sys
from datetime import datetime, timedelta
from email.message import EmailMessage
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "database"))
import bcs_db  # noqa: E402,F401  (loads deploy/.env)

LOG_DIR = ROOT / ".run-logs" / "ops"
STATE = LOG_DIR / "alert-state.json"
HOST = socket.gethostname()


def log_tail(name, lines=30):
    if shutil.which("journalctl"):
        unit = name if name.startswith("bcs-") else f"bcs-job@{name}"
        out = subprocess.run(["journalctl", "-u", unit, "-n", str(lines), "--no-pager", "-o", "cat"],
                             capture_output=True, text=True)
        return out.stdout
    log = LOG_DIR / f"{name}.log"
    return "".join(log.read_text(encoding="utf-8", errors="replace").splitlines(True)[-lines:]) if log.exists() else ""


def send(subject, body):
    """Returns a short outcome for the log; never raises (an alert must not hide the failure)."""
    to = [a.strip() for a in os.environ.get("BCS_ALERT_EMAIL", "").split(",") if a.strip()]
    user, password = os.environ.get("BCS_SMTP_USER", ""), os.environ.get("BCS_SMTP_PASSWORD", "")
    # BCS_SMTP_TLS=off only for a local test mail catcher: credentials never travel unencrypted.
    tls = os.environ.get("BCS_SMTP_TLS", "on").lower() != "off"
    if not to or (tls and not (user and password)):
        return "e-mail not configured (BCS_ALERT_EMAIL, BCS_SMTP_USER, BCS_SMTP_PASSWORD)"
    msg = EmailMessage()
    msg["Subject"], msg["To"] = subject, ", ".join(to)
    msg["From"] = os.environ.get("BCS_SMTP_FROM") or user or f"bcs@{HOST}"
    msg.set_content(body)
    try:
        with smtplib.SMTP(os.environ.get("BCS_SMTP_HOST", "smtp.gmail.com"),
                          int(os.environ.get("BCS_SMTP_PORT", "587")), timeout=30) as smtp:
            if tls:
                smtp.starttls()
                smtp.login(user, password)
            smtp.send_message(msg)
        return f"e-mailed {', '.join(to)}"
    except (OSError, smtplib.SMTPException) as err:
        return f"e-mail FAILED: {err}"


def record(line):
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    with open(LOG_DIR / "alerts.log", "a", encoding="utf-8") as f:
        f.write(f"{datetime.now():%Y-%m-%d %H:%M:%S} {line}\n")
    print(line)


def main():
    if len(sys.argv) == 2 and sys.argv[1] == "test":
        record(f"test: {send(f'[BCS] Test alert from {HOST}', 'Alert e-mails from BCS are working.')}")
        return
    if len(sys.argv) != 3 or sys.argv[1] not in ("failed", "ok"):
        sys.exit(__doc__)
    event, name = sys.argv[1:]
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    now = datetime.now()
    last = state.get(name)

    if event == "failed":
        repeat = timedelta(hours=float(os.environ.get("BCS_ALERT_REPEAT_HOURS", "6")))
        if last and now - datetime.fromisoformat(last["sent"]) < repeat:
            record(f"{name} failed again (alerted at {last['sent'][:16]}; next reminder after {repeat})")
            return
        body = (f"{name} failed on {HOST} at {now:%Y-%m-%d %H:%M}.\n\n"
                f"Last log lines:\n\n{log_tail(name)}\n"
                f"You will get one e-mail when it works again; reminders every {repeat} while it keeps failing.")
        outcome = send(f"[BCS] {name} FAILED on {HOST}", body)
        state[name] = {"since": last["since"] if last else now.isoformat(), "sent": now.isoformat()}
        record(f"{name} failed: {outcome}")
    elif last:
        since = datetime.fromisoformat(last["since"])
        outcome = send(f"[BCS] {name} recovered on {HOST}",
                       f"{name} works again on {HOST} ({now:%Y-%m-%d %H:%M}), after failing since {since:%Y-%m-%d %H:%M}.")
        del state[name]
        record(f"{name} recovered: {outcome}")
    else:
        return
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(state, indent=1))


if __name__ == "__main__":
    main()
