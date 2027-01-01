import calendar
import os

from contextlib import closing
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from auth import auth, limiter, oauth
from dotenv import load_dotenv
from flask import Flask, redirect, render_template, request, session, url_for, flash
from flask_wtf import CSRFProtect

from auth import auth, oauth
from db import get_db

load_dotenv()
app = Flask(__name__)
app.secret_key = os.environ["SECRET_KEY"]
app.config["GOOGLE_CLIENT_ID"] = os.environ["GOOGLE_CLIENT_ID"]
app.config["GOOGLE_CLIENT_SECRET"] = os.environ["GOOGLE_CLIENT_SECRET"]
CSRFProtect(app)
oauth.init_app(app)
limiter.init_app(app)


@app.errorhandler(429)
def too_many_requests(error):
    flash("Too many attempts. Please wait and try again.")
    return redirect(request.path)
app.register_blueprint(auth)


@app.before_request
def require_login():
    if request.endpoint in ("home", "check_in", "check_out") and "user_id" not in session:
        return redirect(url_for("auth.login"))


TIMEZONE = ZoneInfo("Europe/Oslo")


def local_now():
    return datetime.now(TIMEZONE).replace(tzinfo=None)


def now():
    return local_now().isoformat(timespec="seconds")


@app.route("/")
def home():
    today = local_now()
    year = request.args.get("year", today.year, type=int)
    month = request.args.get("month", today.month, type=int)
    if not (2000 <= year <= 2100 and 1 <= month <= 12):
        year, month = today.year, today.month
    shown = datetime(year, month, 1)

    with closing(get_db()) as db:
        open_shift = db.execute(
            "SELECT start FROM shifts WHERE end IS NULL AND user_id = ?",
            (session["user_id"],)).fetchone()
        rows = db.execute(
            "SELECT start, end FROM shifts WHERE end IS NOT NULL "
            "AND start LIKE ? AND user_id = ?",
            (shown.strftime("%Y-%m") + "%", session["user_id"])).fetchall()

    seconds = {}
    for start, end in rows:
        start = datetime.fromisoformat(start)
        worked = datetime.fromisoformat(end) - start
        seconds[start.day] = seconds.get(start.day, 0) + worked.total_seconds()

    totals = {}
    for day, total in seconds.items():
        hours, minutes = divmod(int(total // 60), 60)
        totals[day] = f"{hours}h {minutes}m"

    return render_template(
        "index.html",
        month=shown.strftime("%B %Y"),
        weeks=calendar.Calendar().monthdayscalendar(year, month),
        totals=totals,
        checked_in_at=open_shift[0][11:16] if open_shift else None,
        previous=shown - timedelta(days=1),
        following=shown + timedelta(days=32),
    )


@app.route("/check-in", methods=["POST"])
def check_in():
    with closing(get_db()) as db, db:
        if not db.execute("SELECT 1 FROM shifts WHERE end IS NULL AND user_id = ?",
                          (session["user_id"],)).fetchone():
            db.execute("INSERT INTO shifts (user_id, start) VALUES (?, ?)",
                       (session["user_id"], now()))
    return redirect(url_for("home"))


@app.route("/check-out", methods=["POST"])
def check_out():
    with closing(get_db()) as db, db:
        db.execute("UPDATE shifts SET end = ? WHERE end IS NULL AND user_id = ?",
                   (now(), session["user_id"]))
    return redirect(url_for("home"))


if __name__ == "__main__":
    app.run(debug=True)