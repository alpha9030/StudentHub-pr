import json
import os
import secrets
import sqlite3
import time
from datetime import datetime, timezone
from flask import Flask, jsonify, redirect, request, send_from_directory

app = Flask(__name__, static_folder=None)

SHARED_DB_PATH = os.environ.get(
    'SHARED_DOCS_DB',
    os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shared_docs.db')
)


def _get_share_db():
    conn = sqlite3.connect(SHARED_DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute('''
        CREATE TABLE IF NOT EXISTS shared_documents (
            share_id TEXT PRIMARY KEY,
            doc_type TEXT NOT NULL,
            title TEXT NOT NULL,
            permission TEXT NOT NULL DEFAULT 'view',
            allow_link INTEGER NOT NULL DEFAULT 1,
            owner_token TEXT NOT NULL,
            payload TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            active_users TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    ''')
    conn.commit()
    return conn


def _prune_presence(active_users_json):
    try:
        users = json.loads(active_users_json or '{}')
    except Exception:
        users = {}
    now = time.time()
    return {
        cid: info for cid, info in users.items()
        if isinstance(info, dict) and (now - float(info.get('lastSeen', 0))) < 20
    }

BLOCKED_EXTENSIONS = (
    '.db', '.sqlite', '.sqlite3', '.xlsx', '.xls', '.csv',
    '.bat', '.cmd', '.sh', '.git', '.env', '.json',
    '.sql', '.py', '.pyc', '.bak', '.bak2', '.log'
)


@app.after_request
def add_security_headers(response):
    """Attach standard browser security and cache-control headers."""
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'SAMEORIGIN'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()'
    if request.is_secure or request.headers.get('X-Forwarded-Proto', '').lower() == 'https':
        response.headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains'
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    response.headers['Pragma'] = 'no-cache'
    response.headers['Expires'] = '0'
    return response


@app.route('/')
def serve_index():
    return send_from_directory('.', 'index.html')


@app.route('/signup')
@app.route('/signup.html')
@app.route('/account')
@app.route('/account.html')
@app.route('/profile')
@app.route('/auth')
def serve_profile():
    return send_from_directory('.', 'account.html')


@app.route('/links')
@app.route('/links.html')
def serve_links():
    return send_from_directory('.', 'links.html')


@app.route('/share/<share_id>')
def serve_share_redirect(share_id):
    return redirect(f'/?share={share_id}')


@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'healthy'}), 200


@app.route('/api/shares', methods=['POST'])
def create_share():
    """Create a new shareable document (note, notebook, or canvas) with permissions."""
    data = request.get_json(silent=True) or {}
    doc_type = data.get('doc_type', 'note')
    if doc_type not in ('note', 'notebook', 'canvas'):
        return jsonify({'success': False, 'message': 'Invalid doc_type'}), 400

    title = str(data.get('title') or 'Untitled').strip()[:200]
    permission = 'edit' if data.get('permission') == 'edit' else 'view'
    allow_link = 1 if data.get('allow_link', True) else 0
    payload = data.get('payload')
    if payload is None:
        return jsonify({'success': False, 'message': 'Missing payload'}), 400

    share_id = 'doc_' + secrets.token_urlsafe(8).replace('-', '').replace('_', '')[:12]
    owner_token = secrets.token_urlsafe(24)
    now_iso = datetime.now(timezone.utc).isoformat()
    payload_str = json.dumps(payload)

    conn = _get_share_db()
    try:
        conn.execute(
            '''
            INSERT INTO shared_documents
            (share_id, doc_type, title, permission, allow_link, owner_token, payload, version, active_users, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, '{}', ?, ?)
            ''',
            (share_id, doc_type, title, permission, allow_link, owner_token, payload_str, now_iso, now_iso)
        )
        conn.commit()
    finally:
        conn.close()

    return jsonify({
        'success': True,
        'share_id': share_id,
        'owner_token': owner_token,
        'doc_type': doc_type,
        'title': title,
        'permission': permission,
        'allow_link': bool(allow_link),
        'version': 1
    }), 201


@app.route('/api/shares/<share_id>', methods=['GET'])
def get_share(share_id):
    """Fetch shared document or poll for real-time updates since a version."""
    since_version = request.args.get('since_version', type=int)
    owner_token = request.headers.get('X-Owner-Token') or request.args.get('owner_token')

    conn = _get_share_db()
    try:
        row = conn.execute('SELECT * FROM shared_documents WHERE share_id = ?', (share_id,)).fetchone()
        if not row:
            return jsonify({'success': False, 'message': 'Shared document not found'}), 404

        is_owner = bool(owner_token and secrets.compare_digest(owner_token, row['owner_token']))
        if not row['allow_link'] and not is_owner:
            return jsonify({'success': False, 'message': 'Sharing has been disabled by the owner'}), 403

        collaborators = _prune_presence(row['active_users'])
        if since_version is not None and row['version'] <= since_version:
            return jsonify({
                'success': True,
                'changed': False,
                'share_id': row['share_id'],
                'doc_type': row['doc_type'],
                'title': row['title'],
                'is_owner': is_owner,
                'version': row['version'],
                'permission': row['permission'],
                'allow_link': bool(row['allow_link']),
                'collaborators': list(collaborators.values())
            }), 200

        return jsonify({
            'success': True,
            'changed': True,
            'share_id': row['share_id'],
            'doc_type': row['doc_type'],
            'title': row['title'],
            'permission': row['permission'],
            'allow_link': bool(row['allow_link']),
            'is_owner': is_owner,
            'version': row['version'],
            'payload': json.loads(row['payload']),
            'collaborators': list(collaborators.values()),
            'updated_at': row['updated_at']
        }), 200
    finally:
        conn.close()


@app.route('/api/shares/<share_id>', methods=['PUT'])
def update_share(share_id):
    """Update shared document content (requires Editor permission or Owner token)."""
    data = request.get_json(silent=True) or {}
    owner_token = request.headers.get('X-Owner-Token') or data.get('owner_token')

    conn = _get_share_db()
    try:
        row = conn.execute('SELECT * FROM shared_documents WHERE share_id = ?', (share_id,)).fetchone()
        if not row:
            return jsonify({'success': False, 'message': 'Shared document not found'}), 404

        is_owner = bool(owner_token and secrets.compare_digest(owner_token, row['owner_token']))
        if not is_owner:
            if not row['allow_link']:
                return jsonify({'success': False, 'message': 'Sharing is disabled'}), 403
            if row['permission'] != 'edit':
                return jsonify({'success': False, 'message': 'View-only permission cannot edit'}), 403

        new_title = str(data.get('title') if data.get('title') is not None else row['title']).strip()[:200]
        new_payload = data.get('payload')
        if new_payload is None:
            return jsonify({'success': False, 'message': 'Missing payload'}), 400

        new_version = int(row['version']) + 1
        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute(
            'UPDATE shared_documents SET title = ?, payload = ?, version = ?, updated_at = ? WHERE share_id = ?',
            (new_title, json.dumps(new_payload), new_version, now_iso, share_id)
        )
        conn.commit()
        return jsonify({'success': True, 'version': new_version, 'updated_at': now_iso}), 200
    finally:
        conn.close()


@app.route('/api/shares/<share_id>/settings', methods=['PATCH'])
def update_share_settings(share_id):
    """Update sharing permissions (view/edit) or enable/disable link (Owner only)."""
    data = request.get_json(silent=True) or {}
    owner_token = request.headers.get('X-Owner-Token') or data.get('owner_token')

    conn = _get_share_db()
    try:
        row = conn.execute('SELECT * FROM shared_documents WHERE share_id = ?', (share_id,)).fetchone()
        if not row:
            return jsonify({'success': False, 'message': 'Shared document not found'}), 404
        if not owner_token or not secrets.compare_digest(owner_token, row['owner_token']):
            return jsonify({'success': False, 'message': 'Owner authorization required'}), 403

        permission = row['permission']
        if 'permission' in data and data['permission'] in ('view', 'edit'):
            permission = data['permission']

        allow_link = row['allow_link']
        if 'allow_link' in data:
            allow_link = 1 if data['allow_link'] else 0

        new_version = int(row['version']) + 1
        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute(
            'UPDATE shared_documents SET permission = ?, allow_link = ?, version = ?, updated_at = ? WHERE share_id = ?',
            (permission, allow_link, new_version, now_iso, share_id)
        )
        conn.commit()
        return jsonify({
            'success': True,
            'share_id': share_id,
            'permission': permission,
            'allow_link': bool(allow_link),
            'version': new_version
        }), 200
    finally:
        conn.close()


@app.route('/api/shares/<share_id>/presence', methods=['POST'])
def update_share_presence(share_id):
    """Heartbeat for real-time active collaborator presence."""
    data = request.get_json(silent=True) or {}
    client_id = str(data.get('client_id') or '').strip()[:64]
    name = str(data.get('name') or 'Guest').strip()[:40]
    role = str(data.get('role') or 'viewer').strip()[:20]

    conn = _get_share_db()
    try:
        row = conn.execute('SELECT active_users, version, permission, allow_link FROM shared_documents WHERE share_id = ?', (share_id,)).fetchone()
        if not row:
            return jsonify({'success': False, 'message': 'Shared document not found'}), 404

        users = _prune_presence(row['active_users'])
        if client_id:
            users[client_id] = {'name': name, 'role': role, 'lastSeen': time.time()}
            conn.execute('UPDATE shared_documents SET active_users = ? WHERE share_id = ?', (json.dumps(users), share_id))
            conn.commit()

        return jsonify({
            'success': True,
            'version': row['version'],
            'permission': row['permission'],
            'allow_link': bool(row['allow_link']),
            'collaborators': list(users.values())
        }), 200
    finally:
        conn.close()


@app.route('/<path:path>')
def serve_static(path):
    """Serve public static assets while blocking sensitive files and traversal."""
    norm_path = path.replace('\\', '/').strip('/')
    if norm_path == 'api' or norm_path.startswith('api/'):
        return jsonify({'success': False, 'message': 'Not Found'}), 404
    parts = norm_path.split('/')
    if any(part.startswith('.') for part in parts) or '..' in path:
        return jsonify({'success': False, 'message': 'Access Denied'}), 403
    if any(norm_path.lower().endswith(ext) for ext in BLOCKED_EXTENSIONS):
        return jsonify({'success': False, 'message': 'Access Denied'}), 403
    return send_from_directory('.', path)


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    if 'PORT' in os.environ:
        app.run(host='0.0.0.0', port=port, debug=False)
    else:
        app.run(host='0.0.0.0', port=port, debug=True)
