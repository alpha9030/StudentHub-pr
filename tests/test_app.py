import base64
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

try:
    import pytest
except ImportError:
    pytest = None

# Ensure the root project directory is on sys.path
PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

import app as studenthub_app
from app import app, hash_password, verify_password, generate_totp_code, issue_local_token
from qr_util import generate_qr_data_uri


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
    data = response.get_json()
    assert data == {'status': 'healthy'}


def test_api_config(client):
    """Test the /api/config endpoint returns valid JSON without exposing secrets."""
    response = client.get('/api/config')
    assert response.status_code == 200
    data = response.get_json()
    assert data is not None
    assert data.get('success') is True
    assert 'google_client_id' in data
    assert 'supabase_auth_enabled' in data
    for forbidden in ('SUPABASE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SMTP_PASSWORD', 'ADMIN_KEY', 'AUTH_SECRET'):
        assert forbidden not in data
        assert forbidden.lower() not in data


def test_core_page_routes(client):
    """Test core user-facing HTML routes return 200 status."""
    for route in ['/', '/signup', '/account', '/verify-email', '/verify-success', '/verify-error']:
        response = client.get(route)
        assert response.status_code == 200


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


def test_password_hashing_and_verification():
    """Verify password hashing produces secure hashes and verifies correctly."""
    plain = "TestPassword@2026!"
    hashed = hash_password(plain)

    assert hashed != plain
    assert len(hashed) > 20

    is_valid, _ = verify_password(hashed, plain)
    assert is_valid is True

    is_valid_wrong, _ = verify_password(hashed, "IncorrectPassword")
    assert is_valid_wrong is False


def test_send_otp_validation(client):
    """Verify input validation on the /api/send-otp endpoint."""
    res_empty = client.post('/api/send-otp', json={})
    assert res_empty.status_code == 400
    assert res_empty.get_json().get('success') is False

    res_invalid_email = client.post('/api/send-otp', json={'email': 'not-an-email'})
    assert res_invalid_email.status_code == 400
    assert 'format' in res_invalid_email.get_json().get('message').lower()


class TestEmailVerificationAnd2FA(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.orig_db = studenthub_app.DATABASE
        studenthub_app.DATABASE = os.path.join(self.tmpdir.name, 'test_students.db')
        studenthub_app.pending_mfa_enrollments.clear()
        studenthub_app.pending_mfa_challenges.clear()
        app.config['TESTING'] = True
        studenthub_app.init_db()
        self.client = app.test_client()

        self.supa_patcher = patch.object(studenthub_app, 'is_supabase_enabled', return_value=False)
        self.supa_auth_patcher = patch.object(studenthub_app, 'is_supabase_auth_enabled', return_value=False)
        self.supa_patcher.start()
        self.supa_auth_patcher.start()

    def tearDown(self):
        self.supa_patcher.stop()
        self.supa_auth_patcher.stop()
        studenthub_app.DATABASE = self.orig_db
        self.tmpdir.cleanup()

    def test_qr_data_uri_generation(self):
        uri = "otpauth://totp/StudentHub:alex%40university.edu?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=StudentHub&algorithm=SHA1&digits=6&period=30"
        data_uri = generate_qr_data_uri(uri)
        self.assertTrue(data_uri.startswith("data:image/svg+xml;base64,"))
        svg = base64.b64decode(data_uri.split(",", 1)[1]).decode("utf-8")
        self.assertIn("<svg", svg)
        self.assertIn("<path", svg)

    def test_registration_email_verification_resend_and_restrictions(self):
        email = "alice@university.edu"
        password = "Password@123"

        # 1. Register -> verification required, not auto-logged in
        reg_res = self.client.post('/api/register', json={
            'username': 'Alice',
            'email': email,
            'password': password,
            'grade': 'junior',
            'dept': 'cse'
        })
        self.assertEqual(reg_res.status_code, 200)
        reg_data = reg_res.get_json()
        self.assertTrue(reg_data['success'])
        self.assertTrue(reg_data['verification_required'])
        self.assertIn('token=', reg_data['verification_url'])
        first_token = reg_data['verification_url'].split('token=')[1].split('&')[0]

        # 2. Unverified user cannot log in
        login_res = self.client.post('/api/login', json={'email': email, 'password': password})
        self.assertEqual(login_res.status_code, 403)
        self.assertTrue(login_res.get_json().get('email_unverified'))

        # 3. Unverified token cannot access protected routes
        unverified_token = issue_local_token(email, aal='aal1', email_verified=False)
        prog_res = self.client.get(
            f'/api/progress?email={email}',
            headers={'Authorization': f'Bearer {unverified_token}'}
        )
        self.assertEqual(prog_res.status_code, 403)
        self.assertTrue(prog_res.get_json().get('email_unverified'))

        # 4. Resend verification email invalidates old token and issues a new token
        resend_res = self.client.post('/api/resend-verification', json={'email': email})
        self.assertEqual(resend_res.status_code, 200)
        resend_data = resend_res.get_json()
        self.assertTrue(resend_data['success'])
        new_token = resend_data['verification_url'].split('token=')[1].split('&')[0]
        self.assertNotEqual(first_token, new_token)

        old_verify = self.client.post('/api/verify-email', json={'token': first_token})
        self.assertEqual(old_verify.status_code, 400)

        # 5. Verify with new token succeeds
        verify_res = self.client.post('/api/verify-email', json={'token': new_token})
        self.assertEqual(verify_res.status_code, 200)
        self.assertTrue(verify_res.get_json()['success'])

        # 6. Login now succeeds
        ok_login = self.client.post('/api/login', json={'email': email, 'password': password})
        self.assertEqual(ok_login.status_code, 200)
        login_data = ok_login.get_json()
        self.assertTrue(login_data['success'])
        self.assertFalse(login_data['mfa_required'])
        self.assertTrue(login_data['email_verified'])
        self.assertIn('access_token', login_data)

    def test_2fa_enrollment_login_and_aal2_enforcement(self):
        email = "bob@university.edu"
        password = "Password@456"

        reg = self.client.post('/api/register', json={
            'username': 'Bob',
            'email': email,
            'password': password,
            'grade': 'senior',
            'dept': 'it'
        }).get_json()
        token = reg['verification_url'].split('token=')[1].split('&')[0]
        self.client.post('/api/verify-email', json={'token': token})

        login_data = self.client.post('/api/login', json={'email': email, 'password': password}).get_json()
        aal1_token = login_data['access_token']

        # 1. Enroll TOTP MFA -> QR code & secret returned
        enroll_res = self.client.post(
            '/api/mfa/enroll',
            headers={'Authorization': f'Bearer {aal1_token}'},
            json={'friendly_name': 'Microsoft Authenticator'}
        )
        self.assertEqual(enroll_res.status_code, 200)
        enroll_data = enroll_res.get_json()
        self.assertTrue(enroll_data['success'])
        self.assertTrue(enroll_data['qr_code'].startswith('data:image/svg+xml;base64,'))
        self.assertIn('otpauth://totp/', enroll_data['uri'])
        secret = enroll_data['secret']
        factor_id = enroll_data['factor_id']

        # 2. Invalid OTP rejected
        bad_verify = self.client.post(
            '/api/mfa/verify',
            headers={'Authorization': f'Bearer {aal1_token}'},
            json={'factor_id': factor_id, 'code': '000000', 'purpose': 'enroll'}
        )
        self.assertEqual(bad_verify.status_code, 401)

        # 3. Valid 6-digit OTP activates 2FA and upgrades to AAL2
        valid_otp = generate_totp_code(secret)
        good_verify = self.client.post(
            '/api/mfa/verify',
            headers={'Authorization': f'Bearer {aal1_token}'},
            json={'factor_id': factor_id, 'code': valid_otp, 'purpose': 'enroll'}
        )
        self.assertEqual(good_verify.status_code, 200)
        self.assertEqual(good_verify.get_json()['aal'], 'aal2')
        self.assertTrue(good_verify.get_json()['mfa_enabled'])

        # 4. Subsequent login requires 6-digit 2FA OTP
        mfa_login_res = self.client.post('/api/login', json={'email': email, 'password': password})
        self.assertEqual(mfa_login_res.status_code, 200)
        mfa_login = mfa_login_res.get_json()
        self.assertTrue(mfa_login['mfa_required'])
        self.assertEqual(mfa_login['aal'], 'aal1')
        pending_token = mfa_login['access_token']

        # 5. AAL1 token MUST be blocked from protected operations when 2FA is enabled
        blocked_prog = self.client.post(
            '/api/progress',
            headers={'Authorization': f'Bearer {pending_token}'},
            json={'email': email, 'checkpoint_id': 'c-task-1', 'checked': True}
        )
        self.assertEqual(blocked_prog.status_code, 403)
        self.assertTrue(blocked_prog.get_json().get('aal2_required'))

        blocked_profile = self.client.post(
            '/api/update-profile',
            headers={'Authorization': f'Bearer {pending_token}'},
            json={'email': email, 'dept': 'ece', 'grade': 'senior'}
        )
        self.assertEqual(blocked_profile.status_code, 403)
        self.assertTrue(blocked_profile.get_json().get('aal2_required'))

        blocked_disable = self.client.post(
            '/api/mfa/disable',
            headers={'Authorization': f'Bearer {pending_token}'},
            json={}
        )
        self.assertEqual(blocked_disable.status_code, 403)
        self.assertTrue(blocked_disable.get_json().get('aal2_required'))

        # 6. Verify 6-digit OTP -> obtain AAL2 token -> protected operations succeed
        otp_login = generate_totp_code(secret)
        verified_login = self.client.post(
            '/api/mfa/verify',
            headers={'Authorization': f'Bearer {pending_token}'},
            json={
                'factor_id': mfa_login['factor_id'],
                'challenge_id': mfa_login['challenge_id'],
                'code': otp_login,
                'purpose': 'login'
            }
        )
        self.assertEqual(verified_login.status_code, 200)
        aal2_token = verified_login.get_json()['access_token']
        self.assertEqual(verified_login.get_json()['aal'], 'aal2')

        allowed_prog = self.client.post(
            '/api/progress',
            headers={'Authorization': f'Bearer {aal2_token}'},
            json={'email': email, 'checkpoint_id': 'c-task-1', 'checked': True}
        )
        self.assertEqual(allowed_prog.status_code, 200)
        self.assertTrue(allowed_prog.get_json()['success'])

        # 7. Disable 2FA using AAL2 session
        disable_res = self.client.post(
            '/api/mfa/disable',
            headers={'Authorization': f'Bearer {aal2_token}'},
            json={'factor_id': factor_id}
        )
        self.assertEqual(disable_res.status_code, 200)
        self.assertFalse(disable_res.get_json()['mfa_enabled'])

        # 8. Next login no longer prompts for MFA
        post_disable_login = self.client.post('/api/login', json={'email': email, 'password': password}).get_json()
        self.assertFalse(post_disable_login['mfa_required'])

    def test_google_signin_preserved_and_supports_2fa(self):
        payload = '{"name":"Grace Hopper","email":"grace@gmail.com","dept":"cse","grade":"senior"}'
        sim_token = "simulated_token_" + base64.b64encode(payload.encode('utf-8')).decode('ascii')

        res = self.client.post('/api/google-login', json={
            'credential': sim_token,
            'dept': 'cse',
            'grade': 'senior'
        })
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertTrue(data['success'])
        self.assertTrue(data['email_verified'])
        self.assertEqual(data['auth_provider'], 'google')
        self.assertIn('access_token', data)

        # Enroll 2FA for Google account
        enroll = self.client.post(
            '/api/mfa/enroll',
            headers={'Authorization': f'Bearer {data["access_token"]}'},
            json={}
        ).get_json()
        otp = generate_totp_code(enroll['secret'])
        self.client.post(
            '/api/mfa/verify',
            headers={'Authorization': f'Bearer {data["access_token"]}'},
            json={'factor_id': enroll['factor_id'], 'code': otp, 'purpose': 'enroll'}
        )

        # Next Google sign-in requires 2FA OTP
        res2 = self.client.post('/api/google-login', json={'credential': sim_token})
        self.assertEqual(res2.status_code, 200)
        self.assertTrue(res2.get_json()['mfa_required'])

    def test_supabase_auth_proxy_flows(self):
        """Verify Supabase GoTrue Auth integration paths with mocked Supabase responses."""
        def fake_supa_auth(method, path, body=None, access_token=None, query=None, use_service_role=False):
            if path == 'signup' and method == 'POST':
                return 200, {
                    'id': 'user-uuid-1',
                    'email': body['email'],
                    'identities': [{'id': 'id-1'}],
                    'email_confirmed_at': None
                }
            if path == 'resend' and method == 'POST':
                return 200, {}
            if path == 'token' and query == 'grant_type=password':
                if body['password'] == 'unconfirmed':
                    return 400, {'error_code': 'email_not_confirmed', 'msg': 'Email not confirmed'}
                return 200, {
                    'access_token': 'supa.aal1.jwt',
                    'refresh_token': 'supa_refresh',
                    'user': {
                        'id': 'user-uuid-1',
                        'email': body['email'],
                        'email_confirmed_at': '2026-12-11T00:00:00Z',
                        'user_metadata': {'username': 'SupaUser', 'grade': 'junior', 'dept': 'cse'},
                        'factors': [{'id': 'fac-1', 'factor_type': 'totp', 'status': 'verified'}]
                    }
                }
            if path == 'factors/fac-1/challenge' and method == 'POST':
                return 200, {'id': 'chal-1'}
            if path == 'factors/fac-1/verify' and method == 'POST':
                return 200, {'access_token': 'supa.aal2.jwt', 'refresh_token': 'supa_refresh_2'}
            if path == 'user' and method == 'GET':
                return 200, {
                    'id': 'user-uuid-1',
                    'email': 'supa@university.edu',
                    'email_confirmed_at': '2026-12-11T00:00:00Z',
                    'app_metadata': {'provider': 'email'},
                    'user_metadata': {'username': 'SupaUser', 'grade': 'junior', 'dept': 'cse'},
                    'factors': [{'id': 'fac-1', 'factor_type': 'totp', 'status': 'verified'}]
                }
            return 400, {'message': f'Unhandled {method} {path}'}

        with patch.object(studenthub_app, 'is_supabase_auth_enabled', return_value=True), \
             patch.object(studenthub_app, 'supabase_auth_request', side_effect=fake_supa_auth):

            reg = self.client.post('/api/register', json={
                'username': 'SupaUser',
                'email': 'supa@university.edu',
                'password': 'Password@789',
                'grade': 'junior',
                'dept': 'cse'
            })
            self.assertEqual(reg.status_code, 200)
            self.assertTrue(reg.get_json()['verification_required'])

            resend = self.client.post('/api/resend-verification', json={'email': 'supa@university.edu'})
            self.assertEqual(resend.status_code, 200)

            unconf_login = self.client.post('/api/login', json={'email': 'supa@university.edu', 'password': 'unconfirmed'})
            self.assertEqual(unconf_login.status_code, 403)
            self.assertTrue(unconf_login.get_json()['email_unverified'])

            mfa_login = self.client.post('/api/login', json={'email': 'supa@university.edu', 'password': 'Password@789'})
            self.assertEqual(mfa_login.status_code, 200)
            self.assertTrue(mfa_login.get_json()['mfa_required'])
            self.assertEqual(mfa_login.get_json()['challenge_id'], 'chal-1')

            verify = self.client.post(
                '/api/mfa/verify',
                headers={'Authorization': 'Bearer supa.aal1.jwt'},
                json={'factor_id': 'fac-1', 'challenge_id': 'chal-1', 'code': '123456', 'purpose': 'login'}
            )
            self.assertEqual(verify.status_code, 200)
            self.assertEqual(verify.get_json()['access_token'], 'supa.aal2.jwt')
            self.assertEqual(verify.get_json()['aal'], 'aal2')


if __name__ == '__main__':
    app.config['TESTING'] = True
    with app.test_client() as c:
        test_health_check(c)
        test_api_config(c)
        test_core_page_routes(c)
        test_security_blocked_extensions(c)
        test_security_path_traversal(c)
        test_password_hashing_and_verification()
        test_send_otp_validation(c)
    unittest.main()
