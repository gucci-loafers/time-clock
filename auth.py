import os
import secrets
import smtplib
from contextlib import closing
from datetime import datetime, timedelta
from email.message import EmailMessage
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

from authlib.integrations.flask_client import OAuth, OAuthError
from flask import Blueprint, flash, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_db

auth = Blueprint("auth", __name__)
limiter = Limiter(get_remote_address, storage_uri="memory://")


def submitted_email():
    return request.form.get("email", "").strip().lower()

oauth = OAuth()
oauth.register(
    name="google",
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_kwargs={"scope": "openid email profile"},
)


def send_code(email, code):
    msg = EmailMessage()
    msg["Subject"] = "Your Time Clock code"
    msg["From"] = os.environ["MAIL_USER"]
    msg["To"] = email
    msg.set_content(f"Your code is {code}. It expires in 10 minutes.")
    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as smtp:
        smtp.login(os.environ["MAIL_USER"], os.environ["MAIL_PASSWORD"])
        smtp.send_message(msg)


def log_in(user_id):
    session.clear()
    session["user_id"] = user_id
    return redirect(url_for("home"))


@auth.route("/register", methods=["GET", "POST"])
@limiter.limit("10 per hour", methods=["POST"])
@limiter.limit("3 per hour", methods=["POST"], key_func=submitted_email)
def register():
    if request.method == "POST":
        email = request.form["email"].strip().lower()
        password = request.form["password"]
        with closing(get_db()) as db:
            exists = db.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            flash("That account exists. Please log in.")
        elif len(password) < 8:
            flash("Use at least 8 characters.")
        else:
            code = f"{secrets.randbelow(1_000_000):06d}"
            token = secrets.token_urlsafe(32)
            expires = (datetime.now() + timedelta(minutes=10)).isoformat()
            with closing(get_db()) as db, db:
                db.execute(
                    "INSERT INTO pending (token, email, password, code, expires, "
                    "first_name, last_name) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (token, email, generate_password_hash(password),
                     generate_password_hash(code), expires,
                     request.form["first_name"].strip(),
                     request.form["last_name"].strip()))
            send_code(email, code)
            session["pending"] = token
            return redirect(url_for("auth.verify"))
    return render_template("auth.html", title="Create account")


@auth.route("/verify", methods=["GET", "POST"])
@limiter.limit("10 per minute", methods=["POST"])
def verify():
    token = session.get("pending")
    with closing(get_db()) as db, db:
        row = db.execute(
            "SELECT email, password, code, expires, attempts, first_name, last_name "
            "FROM pending WHERE token = ?", (token,)).fetchone()
        if not row or row[3] < datetime.now().isoformat() or row[4] >= 5:
            flash("Code expired. Please register again.")
            return redirect(url_for("auth.register"))
        if request.method == "POST":
            db.execute("UPDATE pending SET attempts = attempts + 1 WHERE token = ?", (token,))
            if check_password_hash(row[2], request.form["code"].strip()):
                new = db.execute(
                    "INSERT OR IGNORE INTO users (email, password, first_name, last_name) "
                    "VALUES (?, ?, ?, ?)", (row[0], row[1], row[5], row[6]))
                db.execute("DELETE FROM pending WHERE email = ?", (row[0],))
                if new.rowcount:
                    return log_in(new.lastrowid)
                return redirect(url_for("auth.login"))
            flash("Wrong code.")
    return render_template("verify.html")


@auth.route("/login", methods=["GET", "POST"])
@limiter.limit("10 per minute", methods=["POST"])
def login():
    if request.method == "POST":
        with closing(get_db()) as db:
            user = db.execute(
                "SELECT id, password FROM users WHERE email = ?",
                (request.form["email"].strip().lower(),)).fetchone()
        if user and check_password_hash(user[1], request.form["password"]):
            return log_in(user[0])
        flash("Wrong email or password.")
    return render_template("auth.html", title="Log in")


@auth.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect(url_for("auth.login"))


@auth.route("/google")
def google_login():
    return oauth.google.authorize_redirect(
        url_for("auth.google_callback", _external=True))


@auth.route("/google/callback")
def google_callback():
    try:
        info = oauth.google.authorize_access_token()["userinfo"]
    except OAuthError:
        flash("Google login was cancelled or failed.")
        return redirect(url_for("auth.login"))
    if not info.get("email_verified"):
        flash("Your Google email isn't verified.")
        return redirect(url_for("auth.login"))
    email = info["email"].lower()
    with closing(get_db()) as db, db:
        db.execute(
            "INSERT OR IGNORE INTO users (email, password, first_name, last_name) "
            "VALUES (?, '', ?, ?)",
            (email, info.get("given_name", ""), info.get("family_name", "")))
        user = db.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
    return log_in(user[0])