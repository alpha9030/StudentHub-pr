import os
from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__, static_folder=None)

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


@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'healthy'}), 200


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
