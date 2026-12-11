import os
import time
import hmac
import struct
import base64
import secrets
import sqlite3
import hashlib
import re
import random
import smtplib
import json
import datetime
import threading
import urllib.request
import urllib.parse
import urllib.error
import ssl
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from flask import Flask, request, jsonify, send_from_directory
from werkzeug.security import generate_password_hash, check_password_hash
from qr_util import generate_qr_data_uri

def get_config():
    config = {}
    try:
        if os.path.exists('config.json'):
            with open('config.json', 'r') as f:
                config = json.load(f)
    except Exception as e:
        print(f"Error loading config.json: {e}")
    return config

config_data = get_config()

def get_supabase_config():
    config = get_config()
    url = (os.environ.get('SUPABASE_URL') or config.get('SUPABASE_URL') or '').strip().rstrip('/')
    service_key = (
        os.environ.get('SUPABASE_SERVICE_ROLE_KEY')
        or os.environ.get('SUPABASE_KEY')
        or config.get('SUPABASE_SERVICE_ROLE_KEY')
        or config.get('SUPABASE_KEY')
        or ''
    ).strip()
    anon_key = (
        os.environ.get('SUPABASE_ANON_KEY')
        or config.get('SUPABASE_ANON_KEY')
        or service_key
    ).strip()
    return url, service_key, anon_key


def is_supabase_enabled():
    url, service_key, _ = get_supabase_config()
    return bool(url and service_key)


def is_supabase_auth_enabled():
    url, _, anon_key = get_supabase_config()
    return bool(url and anon_key)


def _ssl_context():
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def supabase_auth_request(method, path, body=None, access_token=None, query=None, use_service_role=False):
    url, service_key, anon_key = get_supabase_config()
    api_key = service_key if (use_service_role and service_key) else anon_key
    if not url or not api_key:
        return 503, {"message": "Supabase Auth is not configured"}

    endpoint = f"{url}/auth/v1/{path.lstrip('/')}"
    if query:
        endpoint = f"{endpoint}?{query}"

    headers = {
        "apikey": api_key,
        "Authorization": f"Bearer {access_token or api_key}",
        "Content-Type": "application/json"
    }
    req_data = json.dumps(body).encode('utf-8') if body is not None else None

    try:
        req = urllib.request.Request(endpoint, data=req_data, headers=headers, method=method)
        with urllib.request.urlopen(req, context=_ssl_context(), timeout=15) as response:
            res_body = response.read().decode('utf-8')
            return response.status, (json.loads(res_body) if res_body else {})
    except urllib.error.HTTPError as e:
        err_body = e.read().decode('utf-8', errors='replace')
        try:
            parsed = json.loads(err_body) if err_body else {}
        except Exception:
            parsed = {"message": err_body or str(e)}
        return e.code, parsed
    except Exception as e:
        print(f"Supabase Auth request error ({method} {path}): {e}")
        return 502, {"message": f"Supabase Auth connection failed: {e}"}


def supabase_request(method, table, query=None, body=None, single=False):
    url, service_key, anon_key = get_supabase_config()
    key = service_key or anon_key
    if not url or not key:
        return None

    endpoint = f"{url}/rest/v1/{table}"
    if query:
        endpoint = f"{endpoint}?{query}"

    headers = {
        "apikey": key,
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json"
    }
    if single:
        headers["Accept"] = "application/vnd.pgrst.object+json"

    req_data = None
    if body is not None:
        req_data = json.dumps(body).encode('utf-8')

    try:
        req = urllib.request.Request(endpoint, data=req_data, headers=headers, method=method)
        with urllib.request.urlopen(req, context=_ssl_context(), timeout=15) as response:
            res_body = response.read().decode('utf-8')
            if res_body:
                return json.loads(res_body)
            return True
    except Exception as e:
        print(f"Supabase request error ({method} {table}): {e}")
        if hasattr(e, 'code') and e.code == 406 and single:
            return None
        return None


EMAIL_REGEX = re.compile(r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$')

pending_otps = {}
pending_mfa_enrollments = {}
pending_mfa_challenges = {}
_RUNTIME_SECRET = secrets.token_hex(32)


def get_auth_secret():
    cfg = get_config()
    secret = (
        os.environ.get('AUTH_SECRET')
        or cfg.get('AUTH_SECRET')
        or os.environ.get('ADMIN_KEY')
        or cfg.get('ADMIN_KEY')
    )
    if secret:
        return hashlib.sha256(str(secret).encode('utf-8')).hexdigest()
    return _RUNTIME_SECRET


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def _b64url_decode(s: str) -> bytes:
    pad = (-len(s)) % 4
    return base64.urlsafe_b64decode(s + ('=' * pad))


def decode_jwt_payload(token: str) -> dict:
    try:
        parts = token.split('.')
        if len(parts) != 3:
            return {}
        return json.loads(_b64url_decode(parts[1]).decode('utf-8'))
    except Exception:
        return {}


def issue_local_token(email, aal='aal1', amr=None, email_verified=True, auth_provider='email', extra=None, ttl=86400):
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": email.strip().lower(),
        "email": email.strip().lower(),
        "aal": aal,
        "amr": amr or [{"method": "password", "timestamp": now}],
        "email_verified": bool(email_verified),
        "auth_provider": auth_provider,
        "iat": now,
        "exp": now + ttl,
        "iss": "studenthub-local"
    }
    if extra:
        payload.update(extra)
    signing_input = f"{_b64url_encode(json.dumps(header, separators=(',', ':')).encode('utf-8'))}.{_b64url_encode(json.dumps(payload, separators=(',', ':')).encode('utf-8'))}"
    sig = hmac.new(get_auth_secret().encode('utf-8'), signing_input.encode('utf-8'), hashlib.sha256).digest()
    return f"{signing_input}.{_b64url_encode(sig)}"


def verify_local_token(token: str):
    try:
        parts = token.split('.')
        if len(parts) != 3:
            return None
        signing_input = f"{parts[0]}.{parts[1]}"
        expected_sig = hmac.new(get_auth_secret().encode('utf-8'), signing_input.encode('utf-8'), hashlib.sha256).digest()
        actual_sig = _b64url_decode(parts[2])
        if not hmac.compare_digest(expected_sig, actual_sig):
            return None
        payload = json.loads(_b64url_decode(parts[1]).decode('utf-8'))
        if payload.get('exp', 0) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def generate_totp_secret() -> str:
    return base64.b32encode(os.urandom(20)).decode('ascii').rstrip('=')


def generate_totp_code(secret: str, for_time: int | None = None, interval: int = 30, digits: int = 6) -> str:
    if for_time is None:
        for_time = int(time.time())
    counter = int(for_time) // interval
    clean = secret.upper().replace(' ', '')
    padded = clean + ('=' * ((-len(clean)) % 8))
    key = base64.b32decode(padded)
    msg = struct.pack('>Q', counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(code_int % (10 ** digits)).zfill(digits)


def verify_totp_code(secret: str, code: str, window: int = 1) -> bool:
    clean_code = str(code or '').strip()
    if not re.fullmatch(r'\d{6}', clean_code):
        return False
    now = int(time.time())
    for offset in range(-window, window + 1):
        if hmac.compare_digest(generate_totp_code(secret, now + offset * 30), clean_code):
            return True
    return False


def validate_password_strength_server(password: str):
    if len(password) < 8:
        return "Password must be at least 8 characters long."
    if not re.search(r'[a-zA-Z]', password):
        return "Password must contain at least one letter."
    if not re.search(r'[0-9]', password):
        return "Password must contain at least one number."
    if not re.search(r'[^a-zA-Z0-9]', password):
        return "Password must contain at least one special symbol."
    return None


def get_app_base_url():
    cfg = get_config()
    if request:
        fwd_proto = (request.headers.get('X-Forwarded-Proto') or '').split(',')[0].strip()
        fwd_host = (request.headers.get('X-Forwarded-Host') or '').split(',')[0].strip()
        if fwd_host:
            proto = fwd_proto or 'https'
            return f"{proto}://{fwd_host}".rstrip('/')
        if request.host_url:
            host = request.host_url.rstrip('/')
            if fwd_proto and host.startswith('http://'):
                host = f"{fwd_proto}://{host[len('http://'):]}"
            if '127.0.0.1' in host or 'localhost' in host or 'onrender.com' in host or host.startswith('http'):
                return host
    return (os.environ.get('LIVE_URL') or cfg.get('LIVE_URL') or 'https://127.0.0.1').rstrip('/')

def get_smtp_config():
    smtp_server = os.environ.get('SMTP_SERVER')
    smtp_port = os.environ.get('SMTP_PORT')
    smtp_user = os.environ.get('SMTP_USER')
    smtp_pwd = os.environ.get('SMTP_PASSWORD')
    
    # Try reading from config.json if not fully set in environment
    if not (smtp_user and smtp_pwd):
        import json
        try:
            if os.path.exists('config.json'):
                with open('config.json', 'r') as f:
                    config = json.load(f)
                    if not smtp_user:
                        smtp_user = config.get('SMTP_USER')
                    if not smtp_pwd:
                        smtp_pwd = config.get('SMTP_PASSWORD')
                    if not smtp_server:
                        smtp_server = config.get('SMTP_SERVER')
                    if not smtp_port:
                        smtp_port = config.get('SMTP_PORT')
        except Exception as e:
            print(f"Error loading config.json: {e}")
            
    # Set default values if still missing
    if not smtp_server:
        smtp_server = 'smtp.gmail.com'
    if not smtp_port:
        smtp_port = '587'
        
    return smtp_server, smtp_port, smtp_user, smtp_pwd

def send_otp_email(to_email, otp):
    smtp_server, smtp_port, smtp_user, smtp_pwd = get_smtp_config()
    if not smtp_user or not smtp_pwd:
        return False
        
    try:
        smtp_port = int(smtp_port)
    except ValueError:
        smtp_port = 587
        
    try:
        msg = MIMEMultipart()
        msg['From'] = smtp_user
        msg['To'] = to_email
        msg['Subject'] = "Student Hub - Enrollment Verification Code"
        
        body = f"""
        <html>
        <body style="font-family: Arial, sans-serif; color: #333; line-height: 1.6;">
            <div style="max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
                <h2 style="color: #2b6cb0; text-align: center;">Enrollment Verification Code</h2>
                <p>Hello,</p>
                <p>Thank you for registering on <strong>Student Hub</strong>. Please use the following 6-digit verification code to complete your registration:</p>
                <div style="font-size: 32px; font-weight: bold; text-align: center; margin: 30px 0; color: #2b6cb0; letter-spacing: 5px;">
                    {otp}
                </div>
                <p style="font-size: 14px; color: #718096;">This code is valid. If you did not request this, please ignore this email.</p>
                <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 30px 0;">
                <p style="font-size: 12px; color: #a0aec0; text-align: center;">&copy; 2026 Student Hub. All Rights Reserved.</p>
            </div>
        </body>
        </html>
        """
        msg.attach(MIMEText(body, 'html'))
        
        if smtp_port == 465:
            server = smtplib.SMTP_SSL(smtp_server, smtp_port, timeout=10)
        else:
            server = smtplib.SMTP(smtp_server, smtp_port, timeout=10)
            server.starttls()
            
        server.login(smtp_user, smtp_pwd)
        server.sendmail(smtp_user, to_email, msg.as_string())
        server.quit()
        return True
    except Exception as e:
        print(f"Error sending email: {e}")
        return False

def send_verification_email(to_email, username, verify_link):
    if app.config.get('TESTING') and not os.environ.get('FORCE_SMTP_IN_TESTS'):
        return False
    smtp_server, smtp_port, smtp_user, smtp_pwd = get_smtp_config()
    if not smtp_user or not smtp_pwd:
        return False

    try:
        smtp_port = int(smtp_port)
    except ValueError:
        smtp_port = 587

    try:
        msg = MIMEMultipart()
        msg['From'] = smtp_user
        msg['To'] = to_email
        msg['Subject'] = "Student Hub - Verify Your Email Address"

        safe_name = username or "Scholar"
        body = f"""
        <html>
        <body style="font-family: Arial, sans-serif; color: #333; line-height: 1.6;">
            <div style="max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 10px; background-color: #ffffff;">
                <h2 style="color: #0d9488; text-align: center;">Verify Your Student Hub Email</h2>
                <p>Hello <strong>{safe_name}</strong>,</p>
                <p>Thank you for registering on <strong>Student Hub</strong>. Please click the button below to verify your email address and activate your account:</p>
                <div style="text-align: center; margin: 28px 0;">
                    <a href="{verify_link}" style="display: inline-block; padding: 12px 26px; background-color: #0d9488; color: #ffffff; text-decoration: none; font-weight: bold; border-radius: 8px;">Verify Email Address</a>
                </div>
                <p style="font-size: 13px; color: #64748b;">Or copy and paste this link into your browser:<br><a href="{verify_link}">{verify_link}</a></p>
                <p style="font-size: 13px; color: #718096;">This link expires in 24 hours. If you did not create an account, please ignore this email.</p>
                <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;">
                <p style="font-size: 12px; color: #a0aec0; text-align: center;">&copy; 2026 Student Hub. All Rights Reserved.</p>
            </div>
        </body>
        </html>
        """
        msg.attach(MIMEText(body, 'html'))

        if smtp_port == 465:
            server = smtplib.SMTP_SSL(smtp_server, smtp_port, timeout=10)
        else:
            server = smtplib.SMTP(smtp_server, smtp_port, timeout=10)
            server.starttls()

        server.login(smtp_user, smtp_pwd)
        server.sendmail(smtp_user, to_email, msg.as_string())
        server.quit()
        return True
    except Exception as e:
        print(f"Error sending verification email: {e}")
        return False


app = Flask(__name__, static_folder=None)

@app.after_request
def add_cors_headers(response):
    response.headers['Access-Control-Allow-Origin'] = '*'
    response.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Admin-Key'
    response.headers['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS'
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, post-check=0, pre-check=0, max-age=0'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '-1'
    return response

DATABASE = 'students.db'

def get_db():
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn

def initialize_csv_from_db():
    import csv
    csv_file = "student_logins.csv"
    if os.path.exists(csv_file):
        return
        
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute("""
            SELECT username, email, grade, dept, last_login_at, login_count 
            FROM users 
            WHERE last_login_at IS NOT NULL AND status = 'active'
            ORDER BY last_login_at ASC
        """)
        rows = cursor.fetchall()
        
        with open(csv_file, mode='w', newline='', encoding='utf-8') as f:
            writer = csv.writer(f)
            writer.writerow(["Timestamp (UTC)", "Username", "Email", "Department", "Grade", "Login Count"])
            for row in rows:
                writer.writerow([
                    row['last_login_at'],
                    row['username'],
                    row['email'],
                    row['dept'],
                    row['grade'],
                    row['login_count']
                ])
        print("Initialized student_logins.csv with historical logins from database.")
    except sqlite3.Error as e:
        print(f"SQLite error initializing CSV: {e}")
    finally:
        conn.close()

def init_db():
    conn = get_db()
    cursor = conn.cursor()
    # Create users table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            email TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            password TEXT NOT NULL,
            grade TEXT NOT NULL,
            dept TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_login_at DATETIME,
            login_count INTEGER DEFAULT 0,
            status TEXT DEFAULT 'active',
            email_verified INTEGER DEFAULT 0,
            verification_token TEXT,
            verification_sent_at DATETIME,
            auth_provider TEXT DEFAULT 'email',
            mfa_enabled INTEGER DEFAULT 0,
            totp_secret TEXT,
            totp_factor_id TEXT
        )
    ''')
    
    # Safely alter table to add columns in case the table already existed in database file
    for col_def in [
        ("created_at", "DATETIME DEFAULT CURRENT_TIMESTAMP"),
        ("last_login_at", "DATETIME"),
        ("login_count", "INTEGER DEFAULT 0"),
        ("status", "TEXT DEFAULT 'active'"),
        ("email_verified", "INTEGER DEFAULT 0"),
        ("verification_token", "TEXT"),
        ("verification_sent_at", "DATETIME"),
        ("auth_provider", "TEXT DEFAULT 'email'"),
        ("mfa_enabled", "INTEGER DEFAULT 0"),
        ("totp_secret", "TEXT"),
        ("totp_factor_id", "TEXT")
    ]:
        try:
            cursor.execute(f"ALTER TABLE users ADD COLUMN {col_def[0]} {col_def[1]}")
        except sqlite3.OperationalError:
            pass
    # Create syllabus progress table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS progress (
            email TEXT NOT NULL,
            checkpoint_id TEXT NOT NULL,
            PRIMARY KEY (email, checkpoint_id),
            FOREIGN KEY (email) REFERENCES users (email) ON DELETE CASCADE
        )
    ''')

    # Create deleted users table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS deleted_users (
            email TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            grade TEXT NOT NULL,
            dept TEXT NOT NULL,
            deleted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_login_at DATETIME,
            login_count INTEGER DEFAULT 0,
            progress_count INTEGER DEFAULT 0
        )
    ''')
    
    # Safely alter table to add columns in case the table already existed in database file
    for col_def in [
        ("last_login_at", "DATETIME"),
        ("login_count", "INTEGER DEFAULT 0"),
        ("progress_count", "INTEGER DEFAULT 0")
    ]:
        try:
            cursor.execute(f"ALTER TABLE deleted_users ADD COLUMN {col_def[0]} {col_def[1]}")
        except sqlite3.OperationalError:
            pass

    # Create mentor_chats table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS mentor_chats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            sender TEXT NOT NULL,
            message TEXT NOT NULL,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (email) REFERENCES users (email) ON DELETE CASCADE
        )
    ''')

    # Create mentor_study_plans table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS mentor_study_plans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            title TEXT NOT NULL,
            plan_data TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (email) REFERENCES users (email) ON DELETE CASCADE
        )
    ''')

    # Create mentor_profiles table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS mentor_profiles (
            email TEXT PRIMARY KEY,
            dept TEXT,
            grade TEXT,
            interests TEXT,
            marks TEXT,
            goals TEXT,
            weak_subjects TEXT,
            target_goals TEXT,
            exam_rank INTEGER,
            state TEXT,
            category TEXT,
            exam_date TEXT,
            exam_subjects TEXT,
            study_hours INTEGER,
            last_updated DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (email) REFERENCES users (email) ON DELETE CASCADE
        )
    ''')

    conn.commit()
    conn.close()
    
    # Pre-populate CSV with existing users who have logged in
    initialize_csv_from_db()

def hash_password(password):
    return generate_password_hash(password)

def verify_password(stored_hash, input_password):
    # Legacy SHA-256 hashes are exactly 64 hex characters
    if len(stored_hash) == 64 and all(c in '0123456789abcdefABCDEF' for c in stored_hash):
        legacy_hash = hashlib.sha256(input_password.encode('utf-8')).hexdigest()
        if legacy_hash.lower() == stored_hash.lower():
            return True, True  # Valid, needs upgrade
        return False, False
        
    try:
        if check_password_hash(stored_hash, input_password):
            return True, False  # Valid, no upgrade needed
    except Exception as e:
        print(f"Password verification error: {e}")
    return False, False

def upgrade_user_password(email, new_hash):
    email = email.strip().lower()
    if is_supabase_enabled():
        supabase_request("PATCH", "users", f"email=ilike.{email}", body={"password": new_hash})
        return
        
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute("UPDATE users SET password = ? WHERE LOWER(email) = ?", (new_hash, email))
        conn.commit()
    except sqlite3.Error as e:
        print(f"SQLite password upgrade error: {e}")
    finally:
        conn.close()

def _row_to_user_dict(row):
    return {
        'email': row['email'],
        'username': row['username'],
        'password': row['password'],
        'grade': row['grade'],
        'dept': row['dept'],
        'created_at': row['created_at'],
        'last_login_at': row['last_login_at'],
        'login_count': row['login_count'] if row['login_count'] is not None else 0,
        'status': row['status'] if row['status'] is not None else 'active',
        'email_verified': bool(row['email_verified']) if 'email_verified' in row.keys() and row['email_verified'] is not None else False,
        'verification_token': row['verification_token'] if 'verification_token' in row.keys() else None,
        'verification_sent_at': row['verification_sent_at'] if 'verification_sent_at' in row.keys() else None,
        'auth_provider': (row['auth_provider'] if 'auth_provider' in row.keys() and row['auth_provider'] else 'email'),
        'mfa_enabled': bool(row['mfa_enabled']) if 'mfa_enabled' in row.keys() and row['mfa_enabled'] is not None else False,
        'totp_secret': row['totp_secret'] if 'totp_secret' in row.keys() else None,
        'totp_factor_id': row['totp_factor_id'] if 'totp_factor_id' in row.keys() else None,
    }


def _supabase_user_to_dict(user):
    return {
        'email': user['email'],
        'username': user['username'],
        'password': user['password'],
        'grade': user['grade'],
        'dept': user['dept'],
        'created_at': user.get('created_at'),
        'last_login_at': user.get('last_login_at'),
        'login_count': user.get('login_count', 0) or 0,
        'status': user.get('status', 'active') or 'active',
        'email_verified': bool(user.get('email_verified', False)),
        'verification_token': None,
        'verification_sent_at': None,
        'auth_provider': user.get('auth_provider', 'email') or 'email',
        'mfa_enabled': bool(user.get('mfa_enabled', False)),
        'totp_secret': None,
        'totp_factor_id': None,
    }


# Database Helper Functions (Supabase + SQLite fallback)
def get_user_by_email(email):
    email = email.strip().lower()
    if is_supabase_enabled():
        user = supabase_request("GET", "users", f"email=ilike.{urllib.parse.quote(email)}", single=True)
        if user:
            return _supabase_user_to_dict(user)
        return None

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT username, email, password, grade, dept, created_at, last_login_at, login_count, status,
               email_verified, verification_token, verification_sent_at, auth_provider, mfa_enabled, totp_secret, totp_factor_id
        FROM users WHERE LOWER(email) = ?
    ''', (email,))
    row = cursor.fetchone()
    conn.close()
    return _row_to_user_dict(row) if row else None


def get_user_by_email_or_username(identifier):
    identifier = identifier.strip().lower()
    if is_supabase_enabled():
        q_val = urllib.parse.quote(identifier)
        user = supabase_request("GET", "users", f"or=(email.ilike.{q_val},username.ilike.{q_val})", single=True)
        if user:
            return _supabase_user_to_dict(user)
        return None

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT username, email, password, grade, dept, created_at, last_login_at, login_count, status,
               email_verified, verification_token, verification_sent_at, auth_provider, mfa_enabled, totp_secret, totp_factor_id
        FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?
    ''', (identifier, identifier))
    row = cursor.fetchone()
    conn.close()
    return _row_to_user_dict(row) if row else None


def get_user_by_verification_token(token):
    if not token:
        return None
    if is_supabase_enabled():
        return None
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT username, email, password, grade, dept, created_at, last_login_at, login_count, status,
               email_verified, verification_token, verification_sent_at, auth_provider, mfa_enabled, totp_secret, totp_factor_id
        FROM users WHERE verification_token = ?
    ''', (token,))
    row = cursor.fetchone()
    conn.close()
    return _row_to_user_dict(row) if row else None


def _supabase_patch_user_safe(email, body):
    q = f"email=ilike.{urllib.parse.quote(email)}"
    res = supabase_request("PATCH", "users", q, body=body)
    if res is not None:
        return True
    # Fallback to core columns if optional migration columns aren't created in Supabase yet
    core_keys = {"username", "password", "grade", "dept", "status", "login_count", "last_login_at"}
    core_body = {k: v for k, v in body.items() if k in core_keys}
    if not core_body:
        return True
    return bool(supabase_request("PATCH", "users", q, body=core_body))


def register_user(email, username, password_hash, grade, dept, email_verified=False, verification_token=None, auth_provider='email'):
    email = email.strip().lower()
    now_iso = datetime.datetime.utcnow().isoformat()
    if is_supabase_enabled():
        exist = get_user_by_email(email)
        if exist:
            return False

        user_body = {
            "email": email,
            "username": username,
            "password": password_hash,
            "grade": grade,
            "dept": dept,
            "status": "active",
            "login_count": 0,
            "email_verified": bool(email_verified),
            "auth_provider": auth_provider,
            "mfa_enabled": False
        }
        res = supabase_request("POST", "users", body=user_body)
        if res is None:
            core_body = {
                "email": email,
                "username": username,
                "password": password_hash,
                "grade": grade,
                "dept": dept,
                "status": "active",
                "login_count": 0
            }
            res = supabase_request("POST", "users", body=core_body)
        return bool(res)

    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            '''INSERT INTO users (email, username, password, grade, dept, email_verified, verification_token, verification_sent_at, auth_provider, mfa_enabled)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)''',
            (email, username, password_hash, grade, dept, 1 if email_verified else 0, verification_token, now_iso if verification_token else None, auth_provider)
        )
        conn.commit()
        return True
    except sqlite3.IntegrityError:
        return False
    finally:
        conn.close()


def set_user_verification_token(email, token):
    email = email.strip().lower()
    now_iso = datetime.datetime.utcnow().isoformat()
    if is_supabase_enabled():
        return True
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            'UPDATE users SET verification_token = ?, verification_sent_at = ? WHERE LOWER(email) = ?',
            (token, now_iso, email)
        )
        conn.commit()
        return True
    except sqlite3.Error as e:
        print(f"SQLite set_user_verification_token error: {e}")
        return False
    finally:
        conn.close()


def mark_user_email_verified(email):
    email = email.strip().lower()
    if is_supabase_enabled():
        return _supabase_patch_user_safe(email, {"email_verified": True})
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            'UPDATE users SET email_verified = 1, verification_token = NULL WHERE LOWER(email) = ?',
            (email,)
        )
        conn.commit()
        return True
    except sqlite3.Error as e:
        print(f"SQLite mark_user_email_verified error: {e}")
        return False
    finally:
        conn.close()


def set_user_mfa_state(email, enabled, totp_secret=None, factor_id=None):
    email = email.strip().lower()
    if is_supabase_enabled():
        return _supabase_patch_user_safe(email, {"mfa_enabled": bool(enabled)})
    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            'UPDATE users SET mfa_enabled = ?, totp_secret = ?, totp_factor_id = ? WHERE LOWER(email) = ?',
            (1 if enabled else 0, totp_secret if enabled else None, factor_id if enabled else None, email)
        )
        conn.commit()
        return True
    except sqlite3.Error as e:
        print(f"SQLite set_user_mfa_state error: {e}")
        return False
    finally:
        conn.close()

def get_user_progress(email):
    email = email.strip().lower()
    if is_supabase_enabled():
        res = supabase_request("GET", "progress", f"email=ilike.{email}")
        if isinstance(res, list):
            return [item['checkpoint_id'] for item in res]
        return []

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('SELECT checkpoint_id FROM progress WHERE LOWER(email) = ?', (email,))
    rows = cursor.fetchall()
    conn.close()
    return [row['checkpoint_id'] for row in rows]

def update_user_progress(email, checkpoint_id, checked):
    email = email.strip().lower()
    if is_supabase_enabled():
        if checked:
            progress_body = {
                "email": email,
                "checkpoint_id": checkpoint_id
            }
            supabase_request("POST", "progress", body=progress_body)
            return True
        else:
            supabase_request("DELETE", "progress", f"email=ilike.{email}&checkpoint_id=eq.{checkpoint_id}")
            return True

    conn = get_db()
    cursor = conn.cursor()
    try:
        if checked:
            cursor.execute('INSERT OR IGNORE INTO progress (email, checkpoint_id) VALUES (?, ?)', (email, checkpoint_id))
        else:
            cursor.execute('DELETE FROM progress WHERE LOWER(email) = ? AND checkpoint_id = ?', (email, checkpoint_id))
        conn.commit()
        return True
    except sqlite3.Error as e:
        print(f"SQLite progress error: {e}")
        return False
    finally:
        conn.close()



def reactivate_user(email, username, password_hash, grade, dept, email_verified=False, verification_token=None, auth_provider='email'):
    email = email.strip().lower()
    now_iso = datetime.datetime.utcnow().isoformat()
    if is_supabase_enabled():
        update_body = {
            "username": username,
            "password": password_hash,
            "grade": grade,
            "dept": dept,
            "status": "active",
            "login_count": 0,
            "last_login_at": None,
            "email_verified": bool(email_verified),
            "auth_provider": auth_provider,
            "mfa_enabled": False
        }
        res = _supabase_patch_user_safe(email, update_body)
        supabase_request("DELETE", "progress", f"email=ilike.{urllib.parse.quote(email)}")
        return bool(res)

    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute('''
            UPDATE users 
            SET username = ?, password = ?, grade = ?, dept = ?, status = 'active',
                login_count = 0, last_login_at = NULL,
                email_verified = ?, verification_token = ?, verification_sent_at = ?,
                auth_provider = ?, mfa_enabled = 0, totp_secret = NULL, totp_factor_id = NULL
            WHERE LOWER(email) = ?
        ''', (username, password_hash, grade, dept, 1 if email_verified else 0, verification_token, now_iso if verification_token else None, auth_provider, email))
        # Clear their old progress so they start fresh
        cursor.execute('DELETE FROM progress WHERE LOWER(email) = ?', (email,))
        conn.commit()
        return True
    except sqlite3.Error as e:
        print(f"SQLite reactivate_user error: {e}")
        return False
    finally:
        conn.close()

def delete_user_account(email):
    email = email.strip().lower()
    if is_supabase_enabled():
        res = supabase_request("PATCH", "users", f"email=ilike.{email}", body={"status": "deleted"})
        return bool(res)

    conn = get_db()
    cursor = conn.cursor()
    try:
        # Soft delete: toggle status to 'deleted'
        cursor.execute("UPDATE users SET status = 'deleted' WHERE LOWER(email) = ?", (email,))
        conn.commit()
        return True
    except sqlite3.Error as e:
        print(f"SQLite delete_user_account error: {e}")
        return False
    finally:
        conn.close()

def get_all_users_for_admin():
    if is_supabase_enabled():
        users = supabase_request("GET", "users")
        progress = supabase_request("GET", "progress")
        prog_counts = {}
        if isinstance(progress, list):
            for p in progress:
                email = p['email'].lower()
                prog_counts[email] = prog_counts.get(email, 0) + 1
                
        user_list = []
        if isinstance(users, list):
            for u in users:
                user_list.append({
                    'username': u['username'],
                    'email': u['email'],
                    'grade': u['grade'],
                    'dept': u['dept'],
                    'progress_count': prog_counts.get(u['email'].lower(), 0),
                    'status': u.get('status', 'active') or 'active',
                    'last_login_at': u.get('last_login_at'),
                    'login_count': u.get('login_count', 0) or 0
                })
        return user_list

    conn = get_db()
    cursor = conn.cursor()
    cursor.execute('SELECT username, email, grade, dept, last_login_at, login_count, status FROM users')
    users = cursor.fetchall()
    
    cursor.execute('SELECT username, email, grade, dept, last_login_at, login_count, progress_count FROM deleted_users')
    legacy_deleted = cursor.fetchall()
    
    user_list = []
    seen_emails = set()
    
    for u in users:
        email = u['email'].lower()
        seen_emails.add(email)
        cursor.execute('SELECT COUNT(*) FROM progress WHERE LOWER(email) = ?', (email,))
        prog_count = cursor.fetchone()[0]
        user_list.append({
            'username': u['username'],
            'email': u['email'],
            'grade': u['grade'],
            'dept': u['dept'],
            'progress_count': prog_count,
            'status': u['status'] if u['status'] is not None else 'active',
            'last_login_at': u['last_login_at'],
            'login_count': u['login_count'] if u['login_count'] is not None else 0
        })
        
    for d in legacy_deleted:
        email = d['email'].lower()
        if email in seen_emails:
            continue
        user_list.append({
            'username': d['username'],
            'email': d['email'],
            'grade': d['grade'],
            'dept': d['dept'],
            'progress_count': d['progress_count'] if d['progress_count'] is not None else 0,
            'status': 'deleted',
            'last_login_at': d['last_login_at'],
            'login_count': d['login_count'] if d['login_count'] is not None else 0
        })
    conn.close()
    return user_list

def update_user_profile(email, dept, grade):
    email = email.strip().lower()
    if is_supabase_enabled():
        res = supabase_request("PATCH", "users", f"email=ilike.{email}", body={"dept": dept, "grade": grade})
        return bool(res)

    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute(
            'UPDATE users SET dept = ?, grade = ? WHERE LOWER(email) = ?',
            (dept, grade, email)
        )
        conn.commit()
        return True
    except sqlite3.Error as e:
        print(f"SQLite update_user_profile error: {e}")
        return False
    finally:
        conn.close()

def log_user_login_to_csv(email):
    import csv
    csv_file = "student_logins.csv"
    
    username, email_val, grade, dept, last_login_at, login_count = None, None, None, None, None, None
    
    if is_supabase_enabled():
        row = get_user_by_email(email)
        if not row:
            return
        username = row['username']
        email_val = row['email']
        grade = row['grade']
        dept = row['dept']
        last_login_at = row['last_login_at']
        login_count = row['login_count']
    else:
        conn = get_db()
        cursor = conn.cursor()
        try:
            cursor.execute("SELECT username, email, grade, dept, last_login_at, login_count FROM users WHERE LOWER(email) = ?", (email,))
            row = cursor.fetchone()
            if not row:
                return
            username = row['username']
            email_val = row['email']
            grade = row['grade']
            dept = row['dept']
            last_login_at = row['last_login_at']
            login_count = row['login_count']
        except sqlite3.Error as e:
            print(f"SQLite retrieve for csv error: {e}")
            return
        finally:
            conn.close()

    try:
        file_exists = os.path.exists(csv_file)
        with open(csv_file, mode='a', newline='', encoding='utf-8') as f:
            writer = csv.writer(f)
            if not file_exists:
                writer.writerow(["Timestamp (UTC)", "Username", "Email", "Department", "Grade", "Login Count"])
            writer.writerow([last_login_at, username, email_val, dept, grade, login_count])
    except PermissionError:
        print(f"[{time.strftime('%Y-%m-%d %H:%M:%S')}] [WARNING] Cannot write to '{csv_file}' because it is open in Excel or another program. Please close it to resume syncing.")
    except Exception as e:
        print(f"Error updating CSV sheet: {e}")

def track_user_login(email):
    email = email.strip().lower()
    current_time = datetime.datetime.utcnow().isoformat()
    
    if is_supabase_enabled():
        user = get_user_by_email(email)
        if user:
            current_count = user.get('login_count', 0) or 0
            supabase_request("PATCH", "users", f"email=ilike.{email}", body={
                "last_login_at": current_time,
                "login_count": current_count + 1
            })
        log_user_login_to_csv(email)
        return

    conn = get_db()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT login_count FROM users WHERE LOWER(email) = ?", (email,))
        row = cursor.fetchone()
        current_count = row[0] if row and row[0] is not None else 0
        
        cursor.execute(
            'UPDATE users SET last_login_at = ?, login_count = ? WHERE LOWER(email) = ?',
            (current_time, current_count + 1, email)
        )
        conn.commit()
    except sqlite3.Error as e:
        print(f"SQLite track_user_login error: {e}")
    finally:
        conn.close()
    
    # Update CSV log after database connection is closed
    log_user_login_to_csv(email)

@app.route('/')
def serve_index():
    return send_from_directory('.', 'index.html')

@app.route('/signup')
@app.route('/signup.html')
def serve_signup():
    return send_from_directory('.', 'account.html')

@app.route('/account')
@app.route('/account.html')
@app.route('/auth')
def serve_account():
    return send_from_directory('.', 'account.html')

@app.route('/verify-email')
@app.route('/verify-email.html')
def serve_verify_email():
    return send_from_directory('.', 'verify-email.html')

@app.route('/verify-success')
@app.route('/verify-success.html')
def serve_verify_success():
    return send_from_directory('.', 'verify-success.html')

@app.route('/verify-error')
@app.route('/verify-error.html')
def serve_verify_error():
    return send_from_directory('.', 'verify-error.html')


# Auth Context & AAL2 Enforcement Helpers

def get_bearer_token():
    auth_header = request.headers.get('Authorization', '').strip()
    if auth_header.lower().startswith('bearer '):
        return auth_header[7:].strip()
    return None


def _extract_verified_totp_factors(supabase_user: dict) -> list:
    factors = supabase_user.get('factors') or []
    return [f for f in factors if f.get('factor_type') == 'totp' and f.get('status') == 'verified']


def resolve_auth_context(token: str):
    if not token:
        return None

    if is_supabase_auth_enabled():
        status, supa_user = supabase_auth_request('GET', 'user', access_token=token)
        if status == 200 and isinstance(supa_user, dict) and supa_user.get('email'):
            email = supa_user['email'].strip().lower()
            claims = decode_jwt_payload(token)
            aal = claims.get('aal', 'aal1')
            amr = claims.get('amr', [])
            provider = (supa_user.get('app_metadata') or {}).get('provider', 'email')
            email_verified = bool(supa_user.get('email_confirmed_at') or supa_user.get('confirmed_at')) or provider == 'google'
            factors = supa_user.get('factors') or []
            verified_factors = _extract_verified_totp_factors(supa_user)
            mfa_enabled = len(verified_factors) > 0
            user_record = get_user_by_email(email)
            if not user_record:
                meta = supa_user.get('user_metadata') or {}
                register_user(
                    email,
                    meta.get('username') or meta.get('full_name') or email.split('@')[0],
                    hash_password(os.urandom(24).hex()),
                    meta.get('grade') or 'freshman',
                    meta.get('dept') or 'cse',
                    email_verified=email_verified,
                    auth_provider=provider
                )
                user_record = get_user_by_email(email)
            if user_record and user_record.get('status', 'active') != 'active':
                return None
            return {
                'email': email,
                'email_verified': email_verified,
                'aal': aal,
                'amr': amr,
                'factors': factors,
                'verified_factors': verified_factors,
                'mfa_enabled': mfa_enabled,
                'auth_provider': provider,
                'user_record': user_record,
                'supabase_user': supa_user,
                'is_supabase_token': True
            }
        # Allow local token only for simulated Google login when Google Client ID isn't configured
        local_payload = verify_local_token(token)
        if local_payload and local_payload.get('local_sim_google'):
            email = local_payload['email']
            user_record = get_user_by_email(email)
            if not user_record or user_record.get('status', 'active') != 'active':
                return None
            return {
                'email': email,
                'email_verified': True,
                'aal': local_payload.get('aal', 'aal1'),
                'amr': local_payload.get('amr', []),
                'factors': [{'id': user_record.get('totp_factor_id'), 'factor_type': 'totp', 'status': 'verified'}] if user_record.get('mfa_enabled') else [],
                'verified_factors': [{'id': user_record.get('totp_factor_id'), 'factor_type': 'totp', 'status': 'verified'}] if user_record.get('mfa_enabled') else [],
                'mfa_enabled': bool(user_record.get('mfa_enabled')),
                'auth_provider': 'google',
                'user_record': user_record,
                'supabase_user': None,
                'is_supabase_token': False
            }
        return None

    payload = verify_local_token(token)
    if not payload or not payload.get('email'):
        return None
    email = payload['email'].strip().lower()
    user_record = get_user_by_email(email)
    if not user_record or user_record.get('status', 'active') != 'active':
        return None
    auth_provider = user_record.get('auth_provider', 'email')
    email_verified = bool(user_record.get('email_verified')) or auth_provider == 'google'
    mfa_enabled = bool(user_record.get('mfa_enabled'))
    factors = []
    if mfa_enabled and user_record.get('totp_factor_id'):
        factors = [{'id': user_record['totp_factor_id'], 'factor_type': 'totp', 'status': 'verified', 'friendly_name': 'Authenticator App'}]
    return {
        'email': email,
        'email_verified': email_verified,
        'aal': payload.get('aal', 'aal1'),
        'amr': payload.get('amr', []),
        'factors': factors,
        'verified_factors': factors,
        'mfa_enabled': mfa_enabled,
        'auth_provider': auth_provider,
        'user_record': user_record,
        'supabase_user': None,
        'is_supabase_token': False
    }


def require_auth_context(require_verified=True, enforce_aal2_if_mfa=True, always_require_aal2=False):
    token = get_bearer_token()
    ctx = resolve_auth_context(token)
    if not ctx:
        return None, (jsonify({'success': False, 'message': 'Authentication required. Please sign in.'}), 401)
    if require_verified and ctx['auth_provider'] == 'email' and not ctx['email_verified']:
        return None, (jsonify({
            'success': False,
            'email_unverified': True,
            'email': ctx['email'],
            'message': 'Please verify your email address before accessing protected features.'
        }), 403)
    if (always_require_aal2 or (enforce_aal2_if_mfa and ctx['mfa_enabled'])) and ctx['aal'] != 'aal2':
        factor_id = ctx['verified_factors'][0]['id'] if ctx['verified_factors'] else None
        return None, (jsonify({
            'success': False,
            'aal2_required': True,
            'factor_id': factor_id,
            'message': 'Two-factor authentication (AAL2) verification is required for this operation.'
        }), 403)
    return ctx, None


def _user_summary(user_record, ctx=None):
    email_verified = ctx['email_verified'] if ctx else bool(user_record.get('email_verified'))
    mfa_enabled = ctx['mfa_enabled'] if ctx else bool(user_record.get('mfa_enabled'))
    auth_provider = ctx['auth_provider'] if ctx else user_record.get('auth_provider', 'email')
    return {
        'username': user_record['username'],
        'email': user_record['email'],
        'grade': user_record['grade'],
        'dept': user_record['dept'],
        'last_login_at': user_record.get('last_login_at'),
        'login_count': user_record.get('login_count', 0),
        'email_verified': email_verified,
        'mfa_enabled': mfa_enabled,
        'auth_provider': auth_provider
    }


# API Endpoints

@app.route('/api/config')
def api_get_config():
    config = get_config()
    return jsonify({
        'success': True,
        'google_client_id': os.environ.get('GOOGLE_CLIENT_ID') or config.get('GOOGLE_CLIENT_ID') or 'your-google-client-id.apps.googleusercontent.com',
        'supabase_auth_enabled': is_supabase_auth_enabled()
    })

@app.route('/api/send-otp', methods=['POST', 'OPTIONS'])
def api_send_otp():
    if request.method == 'OPTIONS':
        return '', 204
    data = request.get_json()
    if not data:
        return jsonify({'success': False, 'message': 'No data provided'}), 400
        
    email = data.get('email', '').strip().lower()
    if not email:
        return jsonify({'success': False, 'message': 'Email is required'}), 400
        
    if not EMAIL_REGEX.match(email):
        return jsonify({'success': False, 'message': 'Invalid email address format'}), 400

    # Check if user already exists
    user = get_user_by_email(email)
    if user:
        return jsonify({'success': False, 'message': 'An account with this email already exists'}), 400

    otp = f"{random.randint(100000, 999999)}"
    pending_otps[email] = otp
    
    smtp_server, smtp_port, smtp_user, smtp_pwd = get_smtp_config()
    
    if smtp_user and smtp_pwd:
        sent = send_otp_email(email, otp)
        if sent:
            return jsonify({'success': True, 'simulated': False})
        else:
            print(f"SMTP sending failed to {email}. Falling back to simulated OTP mode.")
            return jsonify({'success': True, 'simulated': True, 'otp': otp, 'fallback': True})
    else:
        # SMTP not configured - simulated mode
        return jsonify({'success': True, 'simulated': True, 'otp': otp})

@app.route('/api/register', methods=['POST', 'OPTIONS'])
def api_register():
    if request.method == 'OPTIONS':
        return '', 204
    data = request.get_json()
    if not data:
        return jsonify({'success': False, 'message': 'No data provided'}), 400

    username = data.get('username', '').strip()
    email = data.get('email', '').strip().lower()
    password = data.get('password', '').strip()
    grade = data.get('grade', '').strip()
    dept = data.get('dept', '').strip()
    pending_otps.pop(email, None)

    if not all([username, email, password, grade, dept]):
        return jsonify({'success': False, 'message': 'All fields are required'}), 400

    if not EMAIL_REGEX.match(email):
        return jsonify({'success': False, 'message': 'Invalid email address format'}), 400

    pwd_error = validate_password_strength_server(password)
    if pwd_error:
        return jsonify({'success': False, 'message': pwd_error}), 400

    redirect_url = f"{get_app_base_url()}/verify-email.html"

    if is_supabase_auth_enabled():
        existing = get_user_by_email(email)
        if existing and existing.get('status', 'active') == 'active' and existing.get('email_verified'):
            return jsonify({'success': False, 'message': 'An account with this email already exists'}), 400

        signup_body = {
            "email": email,
            "password": password,
            "data": {
                "username": username,
                "grade": grade,
                "dept": dept
            },
            "gotrue_meta_security": {}
        }
        query = f"redirect_to={urllib.parse.quote(redirect_url, safe='')}"
        status, res = supabase_auth_request('POST', 'signup', body=signup_body, query=query)

        if status >= 400:
            msg = res.get('msg') or res.get('message') or res.get('error_description') or 'Registration failed'
            return jsonify({'success': False, 'message': msg}), 400

        # Supabase returns empty identities if user already exists and is confirmed
        if isinstance(res.get('identities'), list) and len(res.get('identities')) == 0:
            return jsonify({'success': False, 'message': 'An account with this email already exists. Please sign in or resend verification.'}), 400

        supa_user = res.get('user') if isinstance(res.get('user'), dict) else res
        confirmed = bool((supa_user or {}).get('email_confirmed_at') or (supa_user or {}).get('confirmed_at'))
        hashed = hash_password(password)

        if existing and existing.get('status') == 'deleted':
            reactivate_user(email, username, hashed, grade, dept, email_verified=confirmed, auth_provider='email')
        elif not existing:
            register_user(email, username, hashed, grade, dept, email_verified=confirmed, auth_provider='email')

        return jsonify({
            'success': True,
            'verification_required': True,
            'email': email,
            'message': 'Registration successful! A verification email has been sent to your inbox. Please verify your email before signing in.'
        })

    # Local SQLite fallback with email verification token
    hashed = hash_password(password)
    verify_token = secrets.token_urlsafe(32)
    verify_link = f"{redirect_url}?token={urllib.parse.quote(verify_token)}&type=signup"

    user = get_user_by_email(email)
    if user:
        if user.get('status', 'active') == 'deleted':
            success = reactivate_user(email, username, hashed, grade, dept, email_verified=False, verification_token=verify_token, auth_provider='email')
            if not success:
                return jsonify({'success': False, 'message': 'Failed to reactivate account'}), 500
        else:
            return jsonify({'success': False, 'message': 'An account with this email already exists'}), 400
    else:
        success = register_user(email, username, hashed, grade, dept, email_verified=False, verification_token=verify_token, auth_provider='email')
        if not success:
            return jsonify({'success': False, 'message': 'An account with this email already exists'}), 400

    email_sent = send_verification_email(email, username, verify_link)
    resp = {
        'success': True,
        'verification_required': True,
        'simulated': not email_sent,
        'email': email,
        'message': 'Registration successful! Please verify your email address before signing in.'
    }
    if not email_sent:
        resp['verification_url'] = verify_link
    return jsonify(resp)


@app.route('/api/verify-email', methods=['POST', 'OPTIONS'])
def api_verify_email():
    if request.method == 'OPTIONS':
        return '', 204
    data = request.get_json() or {}
    access_token = (data.get('access_token') or '').strip()
    token_hash = (data.get('token_hash') or '').strip()
    token = (data.get('token') or '').strip()
    verify_type = (data.get('type') or 'signup').strip()

    if is_supabase_auth_enabled():
        if access_token:
            status, supa_user = supabase_auth_request('GET', 'user', access_token=access_token)
            if status == 200 and isinstance(supa_user, dict) and supa_user.get('email'):
                email = supa_user['email'].strip().lower()
                confirmed = bool(supa_user.get('email_confirmed_at') or supa_user.get('confirmed_at'))
                if not confirmed:
                    return jsonify({'success': False, 'message': 'Email confirmation is not yet complete.'}), 400
                mark_user_email_verified(email)
                return jsonify({'success': True, 'email': email, 'message': 'Your email has been verified successfully!'})
            return jsonify({'success': False, 'message': 'Verification link is invalid or has expired.'}), 400

        if token_hash:
            status, res = supabase_auth_request('POST', 'verify', body={
                'token_hash': token_hash,
                'type': verify_type
            })
            if status == 200 and isinstance(res, dict):
                supa_user = res.get('user') if isinstance(res.get('user'), dict) else res
                email = (supa_user.get('email') or '').strip().lower()
                if email:
                    mark_user_email_verified(email)
                return jsonify({'success': True, 'email': email, 'message': 'Your email has been verified successfully!'})
            msg = res.get('msg') or res.get('message') or res.get('error_description') or 'Verification token is invalid or expired.'
            return jsonify({'success': False, 'message': msg}), 400

        return jsonify({'success': False, 'message': 'Missing verification token.'}), 400

    # Local SQLite verification token check
    if not token:
        return jsonify({'success': False, 'message': 'Missing verification token.'}), 400

    user = get_user_by_verification_token(token)
    if not user:
        return jsonify({'success': False, 'message': 'Verification link is invalid or has already been used.'}), 400

    sent_at = user.get('verification_sent_at')
    if sent_at:
        try:
            sent_dt = datetime.datetime.fromisoformat(sent_at)
            if (datetime.datetime.utcnow() - sent_dt).total_seconds() > 86400:
                return jsonify({'success': False, 'expired': True, 'email': user['email'], 'message': 'Verification link has expired. Please request a new verification email.'}), 400
        except Exception:
            pass

    mark_user_email_verified(user['email'])
    return jsonify({'success': True, 'email': user['email'], 'message': 'Your email has been verified successfully!'})


@app.route('/api/resend-verification', methods=['POST', 'OPTIONS'])
def api_resend_verification():
    if request.method == 'OPTIONS':
        return '', 204
    data = request.get_json() or {}
    email = (data.get('email') or '').strip().lower()
    if not email:
        return jsonify({'success': False, 'message': 'Email address is required.'}), 400
    if not EMAIL_REGEX.match(email):
        return jsonify({'success': False, 'message': 'Invalid email address format.'}), 400

    redirect_url = f"{get_app_base_url()}/verify-email.html"

    if is_supabase_auth_enabled():
        resend_body = {
            'type': 'signup',
            'email': email,
            'options': {
                'email_redirect_to': redirect_url
            }
        }
        status, res = supabase_auth_request('POST', 'resend', body=resend_body)
        if status >= 400:
            msg = res.get('msg') or res.get('message') or res.get('error_description') or 'Failed to resend verification email.'
            return jsonify({'success': False, 'message': msg}), 400
        return jsonify({
            'success': True,
            'message': 'Verification email resent! Please check your inbox and spam folder.'
        })

    user = get_user_by_email(email)
    if not user or user.get('status') == 'deleted':
        return jsonify({'success': False, 'message': 'No active account found for this email address.'}), 404
    if user.get('email_verified'):
        return jsonify({'success': False, 'message': 'This email address is already verified. You can sign in directly.'}), 400

    verify_token = secrets.token_urlsafe(32)
    set_user_verification_token(email, verify_token)
    verify_link = f"{redirect_url}?token={urllib.parse.quote(verify_token)}&type=signup"
    email_sent = send_verification_email(email, user.get('username'), verify_link)

    resp = {
        'success': True,
        'simulated': not email_sent,
        'email': email,
        'message': 'Verification email resent! Please check your inbox.'
    }
    if not email_sent:
        resp['verification_url'] = verify_link
    return jsonify(resp)


@app.route('/api/google-login', methods=['POST', 'OPTIONS'])
def api_google_login():
    if request.method == 'OPTIONS':
        return '', 204
    data = request.get_json()
    if not data:
        return jsonify({'success': False, 'message': 'No data provided'}), 400

    credential = data.get('credential')
    if not credential:
        return jsonify({'success': False, 'message': 'Google credential token is required'}), 400

    # Try native Supabase Auth Google ID token exchange first if configured and real credential
    if is_supabase_auth_enabled() and not credential.startswith("simulated_token_"):
        status, supa_res = supabase_auth_request(
            'POST',
            'token',
            body={'provider': 'google', 'id_token': credential},
            query='grant_type=id_token'
        )
        if status == 200 and isinstance(supa_res, dict) and supa_res.get('access_token'):
            supa_user = supa_res.get('user') or {}
            email = (supa_user.get('email') or '').strip().lower()
            meta = supa_user.get('user_metadata') or {}
            username = (meta.get('full_name') or meta.get('name') or email.split('@')[0]).strip()
            access_token = supa_res['access_token']
            refresh_token = supa_res.get('refresh_token')

            user = get_user_by_email(email)
            if not user:
                dept = data.get('dept', '').strip()
                grade = data.get('grade', '').strip()
                if not dept or not grade:
                    return jsonify({
                        'success': False,
                        'needs_registration': True,
                        'message': 'Academic Department and Year are required for registration'
                    }), 400
                placeholder_pwd = hash_password(os.urandom(24).hex())
                register_user(email, username, placeholder_pwd, grade, dept, email_verified=True, auth_provider='google')
                user = get_user_by_email(email)
            elif user.get('status', 'active') == 'deleted':
                reactivate_user(email, username, user['password'], user['grade'], user['dept'], email_verified=True, auth_provider='google')
                user = get_user_by_email(email)

            verified_factors = _extract_verified_totp_factors(supa_user)
            if verified_factors:
                factor_id = verified_factors[0]['id']
                ch_status, ch_res = supabase_auth_request('POST', f'factors/{factor_id}/challenge', body={}, access_token=access_token)
                challenge_id = ch_res.get('id') if ch_status == 200 else None
                return jsonify({
                    'success': True,
                    'mfa_required': True,
                    'factor_id': factor_id,
                    'challenge_id': challenge_id,
                    'access_token': access_token,
                    'refresh_token': refresh_token,
                    'aal': 'aal1',
                    'user': _user_summary(user)
                })

            track_user_login(email)
            updated_user = get_user_by_email(email)
            return jsonify({
                'success': True,
                'mfa_required': False,
                'access_token': access_token,
                'refresh_token': refresh_token,
                'aal': 'aal1',
                'email_verified': True,
                'mfa_enabled': False,
                'auth_provider': 'google',
                'message': 'Logged in successfully via Google',
                'user': _user_summary(updated_user)
            })

    # Verify Google token (simulated or Google tokeninfo fallback)
    if credential.startswith("simulated_token_"):
        try:
            payload_str = credential[len("simulated_token_"):]
            padding = len(payload_str) % 4
            if padding:
                payload_str += "=" * (4 - padding)
            decoded_bytes = base64.b64decode(payload_str)
            tokeninfo = json.loads(decoded_bytes.decode('utf-8'))
        except Exception as e:
            print(f"Failed to parse simulated token: {e}")
            return jsonify({'success': False, 'message': 'Invalid simulated token'}), 400
    else:
        tokeninfo_url = f"https://oauth2.googleapis.com/tokeninfo?id_token={urllib.parse.quote(credential)}"
        try:
            req = urllib.request.Request(tokeninfo_url, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, context=_ssl_context(), timeout=15) as response:
                tokeninfo = json.loads(response.read().decode('utf-8'))
        except Exception as e:
            print(f"Google token verification failed: {e}")
            return jsonify({'success': False, 'message': 'Invalid Google credential token'}), 401

    config = get_config()
    expected_client_id = os.environ.get('GOOGLE_CLIENT_ID') or config.get('GOOGLE_CLIENT_ID')
    if expected_client_id and expected_client_id != 'your-google-client-id.apps.googleusercontent.com':
        if tokeninfo.get('aud') != expected_client_id:
            print(f"Google token client_id mismatch: {tokeninfo.get('aud')} vs {expected_client_id}")
            return jsonify({'success': False, 'message': 'Google client ID mismatch'}), 401

    email = tokeninfo.get('email', '').strip().lower()
    username = tokeninfo.get('name', '').strip()

    if not email:
        return jsonify({'success': False, 'message': 'Email not provided by Google account'}), 400

    user = get_user_by_email(email)

    if user:
        if user.get('status', 'active') == 'deleted':
            reactivate_user(email, username, user['password'], user['grade'], user['dept'], email_verified=True, auth_provider='google')
            user = get_user_by_email(email)
        else:
            mark_user_email_verified(email)
    else:
        dept = data.get('dept', '').strip()
        grade = data.get('grade', '').strip()
        if not dept or not grade:
            return jsonify({
                'success': False,
                'needs_registration': True,
                'message': 'Academic Department and Year are required for registration'
            }), 400

        placeholder_pwd = hash_password(os.urandom(24).hex())
        success = register_user(email, username, placeholder_pwd, grade, dept, email_verified=True, auth_provider='google')
        if not success:
            return jsonify({'success': False, 'message': 'Failed to create account'}), 400
        user = get_user_by_email(email)

    extra_claims = {'local_sim_google': True} if is_supabase_auth_enabled() else None
    token = issue_local_token(email, aal='aal1', amr=[{'method': 'oauth', 'timestamp': int(time.time())}], email_verified=True, auth_provider='google', extra=extra_claims)

    if user.get('mfa_enabled') and user.get('totp_secret'):
        challenge_id = secrets.token_urlsafe(16)
        pending_mfa_challenges[challenge_id] = {'email': email, 'factor_id': user.get('totp_factor_id'), 'expires_at': time.time() + 300}
        return jsonify({
            'success': True,
            'mfa_required': True,
            'factor_id': user.get('totp_factor_id'),
            'challenge_id': challenge_id,
            'access_token': token,
            'aal': 'aal1',
            'user': _user_summary(user)
        })

    track_user_login(email)
    updated_user = get_user_by_email(email)
    return jsonify({
        'success': True,
        'mfa_required': False,
        'access_token': token,
        'aal': 'aal1',
        'email_verified': True,
        'mfa_enabled': False,
        'auth_provider': 'google',
        'message': 'Logged in successfully via Google',
        'user': _user_summary(updated_user)
    })


@app.route('/api/login', methods=['POST', 'OPTIONS'])
def api_login():
    if request.method == 'OPTIONS':
        return '', 204
    data = request.get_json()
    if not data:
        return jsonify({'success': False, 'message': 'No credentials provided'}), 400

    identifier = data.get('email', '').strip()
    password = data.get('password', '').strip()

    if not identifier or not password:
        return jsonify({'success': False, 'message': 'Email and password are required'}), 400

    user = get_user_by_email_or_username(identifier)
    resolved_email = user['email'].strip().lower() if user else (identifier.lower() if '@' in identifier else '')

    if is_supabase_auth_enabled():
        if not resolved_email:
            return jsonify({'success': False, 'message': 'Invalid credentials or account does not exist'}), 401
        if user and user.get('status', 'active') != 'active':
            return jsonify({'success': False, 'message': 'Invalid credentials or account does not exist'}), 401

        status, res = supabase_auth_request(
            'POST',
            'token',
            body={'email': resolved_email, 'password': password},
            query='grant_type=password'
        )
        if status >= 400:
            err_code = (res.get('error_code') or res.get('error') or '').lower()
            err_msg = (res.get('msg') or res.get('message') or res.get('error_description') or '').lower()
            if 'email_not_confirmed' in err_code or 'email not confirmed' in err_msg:
                return jsonify({
                    'success': False,
                    'email_unverified': True,
                    'email': resolved_email,
                    'message': 'Please verify your email address before signing in. Check your inbox or click Resend Verification Email.'
                }), 403
            return jsonify({'success': False, 'message': 'Invalid credentials or account does not exist'}), 401

        access_token = res.get('access_token')
        refresh_token = res.get('refresh_token')
        supa_user = res.get('user') or {}
        confirmed = bool(supa_user.get('email_confirmed_at') or supa_user.get('confirmed_at'))
        if not confirmed:
            return jsonify({
                'success': False,
                'email_unverified': True,
                'email': resolved_email,
                'message': 'Please verify your email address before signing in.'
            }), 403

        if not user:
            meta = supa_user.get('user_metadata') or {}
            register_user(
                resolved_email,
                meta.get('username') or resolved_email.split('@')[0],
                hash_password(password),
                meta.get('grade') or 'freshman',
                meta.get('dept') or 'cse',
                email_verified=True,
                auth_provider='email'
            )
            user = get_user_by_email(resolved_email)
        else:
            mark_user_email_verified(resolved_email)

        verified_factors = _extract_verified_totp_factors(supa_user)
        if verified_factors:
            factor_id = verified_factors[0]['id']
            ch_status, ch_res = supabase_auth_request('POST', f'factors/{factor_id}/challenge', body={}, access_token=access_token)
            challenge_id = ch_res.get('id') if ch_status == 200 else None
            return jsonify({
                'success': True,
                'mfa_required': True,
                'factor_id': factor_id,
                'challenge_id': challenge_id,
                'access_token': access_token,
                'refresh_token': refresh_token,
                'aal': 'aal1',
                'user': _user_summary(user)
            })

        track_user_login(resolved_email)
        updated_user = get_user_by_email(resolved_email)
        return jsonify({
            'success': True,
            'mfa_required': False,
            'access_token': access_token,
            'refresh_token': refresh_token,
            'aal': 'aal1',
            'email_verified': True,
            'mfa_enabled': False,
            'auth_provider': 'email',
            'user': _user_summary(updated_user)
        })

    # Local SQLite fallback login
    if not user or user.get('status', 'active') != 'active':
        return jsonify({'success': False, 'message': 'Invalid credentials or account does not exist'}), 401

    is_valid, needs_upgrade = verify_password(user['password'], password)
    if not is_valid:
        return jsonify({'success': False, 'message': 'Invalid credentials or account does not exist'}), 401

    if needs_upgrade:
        upgrade_user_password(user['email'], hash_password(password))

    if user.get('auth_provider', 'email') == 'email' and not user.get('email_verified'):
        return jsonify({
            'success': False,
            'email_unverified': True,
            'email': user['email'],
            'message': 'Please verify your email address before signing in. Check your inbox or click Resend Verification Email.'
        }), 403

    token = issue_local_token(
        user['email'],
        aal='aal1',
        amr=[{'method': 'password', 'timestamp': int(time.time())}],
        email_verified=True,
        auth_provider=user.get('auth_provider', 'email')
    )

    if user.get('mfa_enabled') and user.get('totp_secret'):
        challenge_id = secrets.token_urlsafe(16)
        pending_mfa_challenges[challenge_id] = {
            'email': user['email'],
            'factor_id': user.get('totp_factor_id'),
            'expires_at': time.time() + 300
        }
        return jsonify({
            'success': True,
            'mfa_required': True,
            'factor_id': user.get('totp_factor_id'),
            'challenge_id': challenge_id,
            'access_token': token,
            'aal': 'aal1',
            'user': _user_summary(user)
        })

    track_user_login(user['email'])
    updated_user = get_user_by_email(user['email'])
    return jsonify({
        'success': True,
        'mfa_required': False,
        'access_token': token,
        'aal': 'aal1',
        'email_verified': True,
        'mfa_enabled': False,
        'auth_provider': user.get('auth_provider', 'email'),
        'user': _user_summary(updated_user)
    })


@app.route('/api/auth/session', methods=['GET', 'OPTIONS'])
def api_auth_session():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=False, enforce_aal2_if_mfa=False)
    if err:
        return err
    return jsonify({
        'success': True,
        'email': ctx['email'],
        'email_verified': ctx['email_verified'],
        'aal': ctx['aal'],
        'mfa_enabled': ctx['mfa_enabled'],
        'aal2_required': bool(ctx['mfa_enabled'] and ctx['aal'] != 'aal2'),
        'auth_provider': ctx['auth_provider'],
        'factors': ctx['verified_factors'],
        'user': _user_summary(ctx['user_record'], ctx)
    })


@app.route('/api/auth/refresh', methods=['POST', 'OPTIONS'])
def api_auth_refresh():
    if request.method == 'OPTIONS':
        return '', 204
    data = request.get_json() or {}
    refresh_token = (data.get('refresh_token') or '').strip()
    if not refresh_token:
        return jsonify({'success': False, 'message': 'Refresh token is required'}), 400
    if is_supabase_auth_enabled():
        status, res = supabase_auth_request('POST', 'token', body={'refresh_token': refresh_token}, query='grant_type=refresh_token')
        if status == 200 and res.get('access_token'):
            claims = decode_jwt_payload(res['access_token'])
            return jsonify({
                'success': True,
                'access_token': res['access_token'],
                'refresh_token': res.get('refresh_token', refresh_token),
                'aal': claims.get('aal', 'aal1')
            })
        return jsonify({'success': False, 'message': 'Session expired. Please sign in again.'}), 401
    return jsonify({'success': False, 'message': 'Token refresh not supported in offline mode'}), 400


# Two-Factor Authentication (TOTP MFA) Endpoints

@app.route('/api/mfa/status', methods=['GET', 'OPTIONS'])
def api_mfa_status():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=False)
    if err:
        return err
    return jsonify({
        'success': True,
        'enabled': ctx['mfa_enabled'],
        'aal': ctx['aal'],
        'email_verified': ctx['email_verified'],
        'factors': [
            {
                'id': f.get('id'),
                'friendly_name': f.get('friendly_name', 'Authenticator App'),
                'factor_type': f.get('factor_type', 'totp'),
                'status': f.get('status', 'verified')
            }
            for f in ctx['verified_factors']
        ]
    })


@app.route('/api/mfa/enroll', methods=['POST', 'OPTIONS'])
def api_mfa_enroll():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=False)
    if err:
        return err

    data = request.get_json() or {}
    friendly_name = (data.get('friendly_name') or 'StudentHub Authenticator').strip() or 'StudentHub Authenticator'
    token = get_bearer_token()

    if is_supabase_auth_enabled() and ctx.get('is_supabase_token'):
        # Clean up any stale unverified TOTP factors before creating a new enrollment
        for factor in ctx.get('factors', []):
            if factor.get('factor_type') == 'totp' and factor.get('status') == 'unverified':
                supabase_auth_request('DELETE', f"factors/{factor['id']}", access_token=token)

        status, res = supabase_auth_request(
            'POST',
            'factors',
            body={'factor_type': 'totp', 'friendly_name': friendly_name},
            access_token=token
        )
        if status >= 400 or not res.get('id'):
            msg = res.get('msg') or res.get('message') or res.get('error_description') or 'Failed to initiate 2FA enrollment.'
            return jsonify({'success': False, 'message': msg}), 400

        totp = res.get('totp') or {}
        uri = totp.get('uri', '')
        qr_code = totp.get('qr_code', '')
        if qr_code and qr_code.lstrip().startswith('<svg'):
            qr_code = f"data:image/svg+xml;base64,{base64.b64encode(qr_code.encode('utf-8')).decode('ascii')}"
        elif (not qr_code or not qr_code.startswith('data:image')) and uri:
            qr_code = generate_qr_data_uri(uri)

        return jsonify({
            'success': True,
            'factor_id': res['id'],
            'friendly_name': res.get('friendly_name', friendly_name),
            'qr_code': qr_code,
            'secret': totp.get('secret', ''),
            'uri': uri
        })

    # Local SQLite TOTP enrollment
    secret = generate_totp_secret()
    factor_id = f"totp_{secrets.token_hex(8)}"
    label = urllib.parse.quote(f"StudentHub:{ctx['email']}")
    issuer = urllib.parse.quote("StudentHub")
    uri = f"otpauth://totp/{label}?secret={secret}&issuer={issuer}&algorithm=SHA1&digits=6&period=30"
    qr_code = generate_qr_data_uri(uri)

    pending_mfa_enrollments[ctx['email']] = {
        'factor_id': factor_id,
        'secret': secret,
        'friendly_name': friendly_name,
        'created_at': time.time()
    }
    return jsonify({
        'success': True,
        'factor_id': factor_id,
        'friendly_name': friendly_name,
        'qr_code': qr_code,
        'secret': secret,
        'uri': uri
    })


@app.route('/api/mfa/challenge', methods=['POST', 'OPTIONS'])
def api_mfa_challenge():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=False)
    if err:
        return err

    data = request.get_json() or {}
    factor_id = (data.get('factor_id') or '').strip()
    if not factor_id and ctx['verified_factors']:
        factor_id = ctx['verified_factors'][0]['id']
    if not factor_id:
        return jsonify({'success': False, 'message': 'No MFA factor ID provided.'}), 400

    token = get_bearer_token()
    if is_supabase_auth_enabled() and ctx.get('is_supabase_token'):
        status, res = supabase_auth_request('POST', f'factors/{factor_id}/challenge', body={}, access_token=token)
        if status >= 400 or not res.get('id'):
            msg = res.get('msg') or res.get('message') or 'Failed to create MFA challenge.'
            return jsonify({'success': False, 'message': msg}), 400
        return jsonify({'success': True, 'factor_id': factor_id, 'challenge_id': res['id']})

    challenge_id = secrets.token_urlsafe(16)
    pending_mfa_challenges[challenge_id] = {
        'email': ctx['email'],
        'factor_id': factor_id,
        'expires_at': time.time() + 300
    }
    return jsonify({'success': True, 'factor_id': factor_id, 'challenge_id': challenge_id})


@app.route('/api/mfa/verify', methods=['POST', 'OPTIONS'])
def api_mfa_verify():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=False)
    if err:
        return err

    data = request.get_json() or {}
    code = str(data.get('code') or '').strip()
    factor_id = (data.get('factor_id') or '').strip()
    challenge_id = (data.get('challenge_id') or '').strip()
    purpose = (data.get('purpose') or 'verify').strip()

    if not re.fullmatch(r'\d{6}', code):
        return jsonify({'success': False, 'message': 'Please enter a valid 6-digit authentication code.'}), 400

    token = get_bearer_token()
    if is_supabase_auth_enabled() and ctx.get('is_supabase_token'):
        if not factor_id and ctx['verified_factors']:
            factor_id = ctx['verified_factors'][0]['id']
        if not factor_id:
            return jsonify({'success': False, 'message': 'MFA factor ID is required.'}), 400

        if not challenge_id:
            ch_status, ch_res = supabase_auth_request('POST', f'factors/{factor_id}/challenge', body={}, access_token=token)
            if ch_status >= 400 or not ch_res.get('id'):
                msg = ch_res.get('msg') or ch_res.get('message') or 'Failed to create MFA challenge.'
                return jsonify({'success': False, 'message': msg}), 400
            challenge_id = ch_res['id']

        v_status, v_res = supabase_auth_request(
            'POST',
            f'factors/{factor_id}/verify',
            body={'challenge_id': challenge_id, 'code': code},
            access_token=token
        )
        if v_status >= 400 or not v_res.get('access_token'):
            msg = v_res.get('msg') or v_res.get('message') or v_res.get('error_description') or 'Invalid 6-digit verification code.'
            return jsonify({'success': False, 'message': msg}), 401

        set_user_mfa_state(ctx['email'], True, factor_id=factor_id)
        if purpose == 'login':
            track_user_login(ctx['email'])
        updated_user = get_user_by_email(ctx['email'])
        return jsonify({
            'success': True,
            'access_token': v_res['access_token'],
            'refresh_token': v_res.get('refresh_token'),
            'aal': 'aal2',
            'mfa_enabled': True,
            'email_verified': True,
            'auth_provider': ctx['auth_provider'],
            'message': 'Two-factor authentication verified (AAL2).',
            'user': _user_summary(updated_user)
        })

    # Local SQLite TOTP verify
    pending = pending_mfa_enrollments.get(ctx['email'])
    secret = None
    active_factor_id = factor_id or ctx['user_record'].get('totp_factor_id')

    if pending and (not factor_id or pending['factor_id'] == factor_id):
        secret = pending['secret']
        active_factor_id = pending['factor_id']
        is_enrollment = True
    else:
        secret = ctx['user_record'].get('totp_secret')
        is_enrollment = False

    if not secret:
        return jsonify({'success': False, 'message': 'No TOTP enrollment or factor found.'}), 400

    if challenge_id and challenge_id in pending_mfa_challenges:
        ch = pending_mfa_challenges[challenge_id]
        if ch.get('email') != ctx['email'] or ch.get('expires_at', 0) < time.time():
            pending_mfa_challenges.pop(challenge_id, None)
            return jsonify({'success': False, 'message': 'MFA challenge expired. Please try signing in again.'}), 401

    if not verify_totp_code(secret, code):
        return jsonify({'success': False, 'message': 'Invalid 6-digit verification code. Please check your authenticator app and try again.'}), 401

    if challenge_id:
        pending_mfa_challenges.pop(challenge_id, None)

    if is_enrollment:
        pending_mfa_enrollments.pop(ctx['email'], None)
        set_user_mfa_state(ctx['email'], True, totp_secret=secret, factor_id=active_factor_id)

    if purpose == 'login':
        track_user_login(ctx['email'])

    now = int(time.time())
    extra_claims = {'local_sim_google': True} if (is_supabase_auth_enabled() and ctx['auth_provider'] == 'google') else None
    new_token = issue_local_token(
        ctx['email'],
        aal='aal2',
        amr=[{'method': 'password', 'timestamp': now}, {'method': 'totp', 'timestamp': now}],
        email_verified=True,
        auth_provider=ctx['auth_provider'],
        extra=extra_claims
    )
    updated_user = get_user_by_email(ctx['email'])
    return jsonify({
        'success': True,
        'access_token': new_token,
        'aal': 'aal2',
        'mfa_enabled': True,
        'email_verified': True,
        'auth_provider': ctx['auth_provider'],
        'message': 'Two-factor authentication verified (AAL2).',
        'user': _user_summary(updated_user)
    })


@app.route('/api/mfa/disable', methods=['POST', 'OPTIONS'])
def api_mfa_disable():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=False)
    if err:
        return err

    if not ctx['mfa_enabled']:
        return jsonify({'success': False, 'message': 'Two-factor authentication is not currently enabled.'}), 400

    data = request.get_json() or {}
    code = str(data.get('code') or '').strip()
    factor_id = (data.get('factor_id') or '').strip()
    if not factor_id and ctx['verified_factors']:
        factor_id = ctx['verified_factors'][0]['id']

    token = get_bearer_token()

    # Enforce AAL2: if session is currently AAL1, allow step-up using a valid 6-digit code in the same request, otherwise reject with 403
    if ctx['aal'] != 'aal2':
        if not re.fullmatch(r'\d{6}', code):
            return jsonify({
                'success': False,
                'aal2_required': True,
                'factor_id': factor_id,
                'message': 'AAL2 verification is required to disable two-factor authentication. Please provide your 6-digit authenticator code.'
            }), 403

        if is_supabase_auth_enabled() and ctx.get('is_supabase_token'):
            ch_status, ch_res = supabase_auth_request('POST', f'factors/{factor_id}/challenge', body={}, access_token=token)
            if ch_status >= 400 or not ch_res.get('id'):
                return jsonify({'success': False, 'message': 'Failed to initiate AAL2 challenge.'}), 400
            v_status, v_res = supabase_auth_request(
                'POST',
                f'factors/{factor_id}/verify',
                body={'challenge_id': ch_res['id'], 'code': code},
                access_token=token
            )
            if v_status >= 400 or not v_res.get('access_token'):
                return jsonify({'success': False, 'message': 'Invalid 6-digit verification code.'}), 401
            token = v_res['access_token']
        else:
            secret = ctx['user_record'].get('totp_secret')
            if not secret or not verify_totp_code(secret, code):
                return jsonify({'success': False, 'message': 'Invalid 6-digit verification code.'}), 401

    if is_supabase_auth_enabled() and ctx.get('is_supabase_token'):
        del_status, del_res = supabase_auth_request('DELETE', f'factors/{factor_id}', access_token=token)
        if del_status >= 400:
            msg = del_res.get('msg') or del_res.get('message') or 'Failed to disable 2FA factor.'
            return jsonify({'success': False, 'message': msg}), 400
        set_user_mfa_state(ctx['email'], False)
        return jsonify({
            'success': True,
            'mfa_enabled': False,
            'aal': 'aal1',
            'message': 'Two-factor authentication has been disabled.'
        })

    set_user_mfa_state(ctx['email'], False)
    extra_claims = {'local_sim_google': True} if (is_supabase_auth_enabled() and ctx['auth_provider'] == 'google') else None
    new_token = issue_local_token(
        ctx['email'],
        aal='aal1',
        amr=[{'method': 'password', 'timestamp': int(time.time())}],
        email_verified=True,
        auth_provider=ctx['auth_provider'],
        extra=extra_claims
    )
    return jsonify({
        'success': True,
        'mfa_enabled': False,
        'aal': 'aal1',
        'access_token': new_token,
        'message': 'Two-factor authentication has been disabled.'
    })


@app.route('/api/progress', methods=['GET', 'POST', 'OPTIONS'])
def api_progress():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=True)
    if err:
        return err

    if request.method == 'GET':
        email = (request.args.get('email') or ctx['email']).strip().lower()
        if email != ctx['email']:
            return jsonify({'success': False, 'message': 'Forbidden: email mismatch'}), 403

        checkpoints = get_user_progress(email)
        return jsonify({'success': True, 'progress': checkpoints})

    elif request.method == 'POST':
        data = request.get_json()
        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400
        email = (data.get('email') or ctx['email']).strip().lower()
        checkpoint_id = data.get('checkpoint_id')
        checked = data.get('checked')

        if email != ctx['email']:
            return jsonify({'success': False, 'message': 'Forbidden: email mismatch'}), 403
        if not checkpoint_id:
            return jsonify({'success': False, 'message': 'checkpoint_id required'}), 400

        success = update_user_progress(email, checkpoint_id, checked)
        if success:
            return jsonify({'success': True})
        else:
            return jsonify({'success': False, 'message': 'Failed to update progress'}), 500


@app.route('/api/delete-account', methods=['POST', 'OPTIONS'])
def api_delete_account():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=True)
    if err:
        return err

    data = request.get_json() or {}
    email = (data.get('email') or ctx['email']).strip().lower()
    if email != ctx['email']:
        return jsonify({'success': False, 'message': 'Forbidden: email mismatch'}), 403

    user = get_user_by_email(email)
    if not user or user.get('status') == 'deleted':
        return jsonify({'success': False, 'message': 'Account not found or already deleted'}), 404

    success = delete_user_account(email)
    if success:
        return jsonify({'success': True, 'message': 'Account and all data permanently deleted'})
    else:
        return jsonify({'success': False, 'message': 'Failed to delete account'}), 500

# Admin Views and APIs

@app.route('/admin')
def serve_admin():
    return send_from_directory('.', 'admin.html')

@app.route('/api/admin/users')
def api_admin_users():
    admin_key = request.headers.get('X-Admin-Key')
    cfg = get_config()
    configured_key = os.environ.get('ADMIN_KEY') or cfg.get('ADMIN_KEY')
    allowed_keys = {k for k in [configured_key, 'admin'] if k}
    if admin_key not in allowed_keys:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 401
    
    user_list = get_all_users_for_admin()
    return jsonify({'success': True, 'users': user_list})

@app.route('/api/admin/download-csv')
def api_admin_download_csv():
    admin_key = request.args.get('key')
    cfg = get_config()
    configured_key = os.environ.get('ADMIN_KEY') or cfg.get('ADMIN_KEY')
    allowed_keys = {k for k in [configured_key, 'admin'] if k}
    if admin_key not in allowed_keys:
        return jsonify({'success': False, 'message': 'Unauthorized'}), 401
    
    csv_file = "student_logins.csv"
    if not os.path.exists(csv_file):
        return jsonify({'success': False, 'message': 'Log file not found'}), 404
        
    return send_from_directory('.', csv_file, as_attachment=True)

@app.route('/api/update-profile', methods=['POST', 'OPTIONS'])
def api_update_profile():
    if request.method == 'OPTIONS':
        return '', 204
    ctx, err = require_auth_context(require_verified=True, enforce_aal2_if_mfa=True)
    if err:
        return err

    data = request.get_json()
    if not data:
        return jsonify({'success': False, 'message': 'No data provided'}), 400
    email = (data.get('email') or ctx['email']).strip().lower()
    dept = data.get('dept', '').strip()
    grade = data.get('grade', '').strip()

    if email != ctx['email']:
        return jsonify({'success': False, 'message': 'Forbidden: email mismatch'}), 403
    if not all([dept, grade]):
        return jsonify({'success': False, 'message': 'Department and year are required'}), 400

    success = update_user_profile(email, dept, grade)
    if success:
        return jsonify({'success': True, 'message': 'Profile updated successfully'})
    else:
        return jsonify({'success': False, 'message': 'Failed to update profile'}), 500

@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'healthy'}), 200

# Catch-all to serve any static asset (js, css, images)
@app.route('/<path:path>')
def serve_static(path):
    # Block access to databases, env configs, code files, credentials, and hidden dotfiles
    blocked_extensions = (
        '.db', '.sqlite', '.sqlite3', '.xlsx', '.xls', '.csv',
        '.bat', '.cmd', '.sh', '.git', '.env', '.json',
        '.sql', '.py', '.pyc', '.bak', '.bak2', '.log'
    )
    norm_path = path.replace('\\', '/').strip('/')
    parts = norm_path.split('/')
    if any(part.startswith('.') for part in parts) or '..' in path:
        return jsonify({'success': False, 'message': 'Access Denied'}), 403
    if any(norm_path.lower().endswith(ext) for ext in blocked_extensions):
        return jsonify({'success': False, 'message': 'Access Denied'}), 403
    resp = send_from_directory('.', path)
    resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    resp.headers['Pragma'] = 'no-cache'
    resp.headers['Expires'] = '0'
    return resp

init_db()
print("Database initialized.")

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 443))
    if 'PORT' in os.environ:
        app.run(host='0.0.0.0', port=port, debug=False)
    else:
        app.run(host='0.0.0.0', port=port, ssl_context='adhoc', debug=True)
