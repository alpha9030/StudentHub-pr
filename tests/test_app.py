import os
import sys
import unittest

try:
    import pytest
except ImportError:
    pytest = None

# Ensure the root project directory is on sys.path
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

from app import app


if pytest is not None:
    @pytest.fixture
    def client():
        """Create a test client for the Flask app."""
        app.config['TESTING'] = True
        with app.test_client() as client:
            yield client


def test_health_check(client):
    """Test the /health endpoint returns 200 and healthy status."""
    response = client.get('/health')
    assert response.status_code == 200
    assert response.get_json() == {'status': 'healthy'}


def test_security_headers(client):
    """Verify standard browser security headers are included on responses."""
    response = client.get('/')
    assert response.status_code == 200
    assert response.headers.get('X-Content-Type-Options') == 'nosniff'
    assert response.headers.get('X-Frame-Options') == 'SAMEORIGIN'
    assert response.headers.get('Referrer-Policy') == 'strict-origin-when-cross-origin'


def test_public_pages_open_without_signin(client):
    """Verify core pages and study guides load openly without login or email gates."""
    routes = [
        '/', '/signup', '/account', '/profile',
        '/reference.html', '/links', '/links.html', '/privacy.html',
        '/C.html', '/Python.html', '/DSA.html', '/JavaScript.html'
    ]
    for route in routes:
        response = client.get(route)
        assert response.status_code == 200
        html = response.get_data(as_text=True)
        assert 'Access Denied:' not in html
        assert 'google-auth-modal' not in html
        assert 'verify-email.html' not in html


def test_profile_form_uses_only_name_and_education_level(client):
    """Verify profile setup asks only for Name and Education Level, with no email/password."""
    for route in ['/', '/account', '/signup']:
        html = client.get(route).get_data(as_text=True)
        assert 'id="profile-input-name"' in html
        assert 'id="profile-input-level"' in html
        assert 'id="login-pwd"' not in html
        assert 'id="reg-email"' not in html
        assert 'id="confirm-email"' not in html


def test_security_blocked_extensions(client):
    """Verify that sensitive file types are blocked by server security middleware."""
    sensitive_paths = [
        'students.db',
        '.env',
        'config.json',
        'setup_ords.sql',
        'app.py',
        'start_backend.bat'
    ]
    for filename in sensitive_paths:
        response = client.get(f'/{filename}')
        assert response.status_code == 403
        data = response.get_json()
        assert data is not None
        assert data.get('success') is False
        assert data.get('message') == 'Access Denied'


def test_security_path_traversal(client):
    """Verify directory traversal attempts are strictly forbidden."""
    traversal_paths = [
        '/../app.py',
        '/./.env',
        '/.git/config'
    ]
    for path in traversal_paths:
        response = client.get(path)
        assert response.status_code == 403


class TestPublicReferenceApp(unittest.TestCase):
    def setUp(self):
        app.config['TESTING'] = True
        self.client = app.test_client()

    def test_all_subject_pages_accessible(self):
        subjects = [
            'C.html', 'CN.html', 'CSS.html', 'DBMS.html', 'DSA.html',
            'HTML.html', 'Java.html', 'JavaScript.html', 'OS.html',
            'PostgreSQL.html', 'Python.html', 'ReactJS.html', 'SQL.html'
        ]
        for page in subjects:
            with self.client.get(f'/{page}') as res:
                self.assertEqual(res.status_code, 200, msg=f"Failed loading {page}")
                body = res.get_data(as_text=True)
                self.assertNotIn('Access Denied:', body)

    def test_removed_auth_endpoints_not_active(self):
        for endpoint in ['/api/register', '/api/login', '/api/send-otp', '/api/google-login']:
            res_get = self.client.get(endpoint)
            self.assertEqual(res_get.status_code, 404)
            res_post = self.client.post(endpoint, json={})
            self.assertIn(res_post.status_code, (404, 405))


class TestShareableDocuments(unittest.TestCase):
    def setUp(self):
        import tempfile
        self._tmp_dir = tempfile.TemporaryDirectory()
        self._old_db = os.environ.get('SHARED_DOCS_DB')
        import app as app_mod
        self._app_mod = app_mod
        self._old_path = app_mod.SHARED_DB_PATH
        app_mod.SHARED_DB_PATH = os.path.join(self._tmp_dir.name, 'test_shares.db')
        app.config['TESTING'] = True
        self.client = app.test_client()

    def tearDown(self):
        self._app_mod.SHARED_DB_PATH = self._old_path
        if self._old_db is not None:
            os.environ['SHARED_DOCS_DB'] = self._old_db
        self._tmp_dir.cleanup()

    def test_share_lifecycle_permissions_and_presence(self):
        # 1. Create a shareable note in view mode
        res = self.client.post('/api/shares', json={
            'doc_type': 'note',
            'title': 'Algorithms Notes',
            'permission': 'view',
            'allow_link': True,
            'payload': {'title': 'Algorithms Notes', 'content': '<p>Big-O</p>'}
        })
        self.assertEqual(res.status_code, 201)
        data = res.get_json()
        self.assertTrue(data['success'])
        share_id = data['share_id']
        owner_token = data['owner_token']
        self.assertEqual(data['permission'], 'view')
        self.assertEqual(data['version'], 1)

        # 2. Redirect route works
        redir = self.client.get(f'/share/{share_id}')
        self.assertEqual(redir.status_code, 302)
        self.assertIn(f'/?share={share_id}', redir.headers['Location'])

        # 3. Anonymous viewer can read, cannot edit
        get_res = self.client.get(f'/api/shares/{share_id}')
        self.assertEqual(get_res.status_code, 200)
        get_data = get_res.get_json()
        self.assertTrue(get_data['changed'])
        self.assertFalse(get_data['is_owner'])
        self.assertEqual(get_data['permission'], 'view')

        put_fail = self.client.put(f'/api/shares/{share_id}', json={
            'title': 'Hacked',
            'payload': {'content': 'nope'}
        })
        self.assertEqual(put_fail.status_code, 403)

        # 4. Polling with since_version=1 returns changed=False
        poll_res = self.client.get(f'/api/shares/{share_id}?since_version=1')
        self.assertEqual(poll_res.status_code, 200)
        self.assertFalse(poll_res.get_json()['changed'])

        # 5. Non-owner cannot change sharing settings
        patch_fail = self.client.patch(f'/api/shares/{share_id}/settings', json={'permission': 'edit'})
        self.assertEqual(patch_fail.status_code, 403)

        # 6. Owner switches permission to edit
        patch_ok = self.client.patch(
            f'/api/shares/{share_id}/settings',
            headers={'X-Owner-Token': owner_token},
            json={'permission': 'edit'}
        )
        self.assertEqual(patch_ok.status_code, 200)
        self.assertEqual(patch_ok.get_json()['permission'], 'edit')
        self.assertEqual(patch_ok.get_json()['version'], 2)

        # 7. Collaborator can now edit
        put_ok = self.client.put(f'/api/shares/{share_id}', json={
            'title': 'Algorithms Notes v2',
            'payload': {'title': 'Algorithms Notes v2', 'content': '<p>Big-O + Omega</p>'}
        })
        self.assertEqual(put_ok.status_code, 200)
        self.assertEqual(put_ok.get_json()['version'], 3)

        # 8. Real-time presence heartbeat
        pres_res = self.client.post(f'/api/shares/{share_id}/presence', json={
            'client_id': 'client_abc',
            'name': 'Alex',
            'role': 'editor'
        })
        self.assertEqual(pres_res.status_code, 200)
        collabs = pres_res.get_json()['collaborators']
        self.assertEqual(len(collabs), 1)
        self.assertEqual(collabs[0]['name'], 'Alex')

        # 9. Owner disables link; anonymous access is blocked, owner still allowed
        disable_res = self.client.patch(
            f'/api/shares/{share_id}/settings',
            headers={'X-Owner-Token': owner_token},
            json={'allow_link': False}
        )
        self.assertEqual(disable_res.status_code, 200)
        self.assertFalse(disable_res.get_json()['allow_link'])

        anon_blocked = self.client.get(f'/api/shares/{share_id}')
        self.assertEqual(anon_blocked.status_code, 403)

        owner_ok = self.client.get(f'/api/shares/{share_id}', headers={'X-Owner-Token': owner_token})
        self.assertEqual(owner_ok.status_code, 200)
        self.assertTrue(owner_ok.get_json()['is_owner'])

    def test_notebook_and_canvas_share_creation(self):
        for doc_type in ('notebook', 'canvas'):
            res = self.client.post('/api/shares', json={
                'doc_type': doc_type,
                'title': f'My {doc_type}',
                'permission': 'edit',
                'payload': {'items': []}
            })
            self.assertEqual(res.status_code, 201)
            self.assertEqual(res.get_json()['doc_type'], doc_type)


if __name__ == '__main__':
    app.config['TESTING'] = True
    with app.test_client() as c:
        test_health_check(c)
        test_security_headers(c)
        test_public_pages_open_without_signin(c)
        test_profile_form_uses_only_name_and_education_level(c)
        test_security_blocked_extensions(c)
        test_security_path_traversal(c)
    unittest.main()
