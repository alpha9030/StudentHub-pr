// Shared Authentication, Email Verification & TOTP 2FA Module for Student Hub
(function () {
    const STORAGE_KEYS = {
        token: 'authToken',
        refreshToken: 'refreshToken',
        aal: 'authAal',
        mfaEnabled: 'mfaEnabled',
        mfaPending: 'mfaPending',
        emailVerified: 'emailVerified',
        authProvider: 'authProvider',
        isLoggedIn: 'isLoggedIn',
        name: 'studentName',
        grade: 'studentGrade',
        dept: 'studentDept',
        email: 'studentEmail'
    };

    let pendingMfaContext = null; // { factor_id, challenge_id, access_token, refresh_token, user, purpose, onSuccess }
    let pendingEnrollFactorId = null;
    let resendCooldownTimer = null;

    function getApiBase() {
        return window.location.protocol.startsWith('http') ? '' : 'https://127.0.0.1';
    }

    function isBackendAvailable() {
        return window.location.protocol.startsWith('http');
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getAuthToken() {
        return localStorage.getItem(STORAGE_KEYS.token) || '';
    }

    function setAuthSession(payload) {
        const user = payload.user || {};
        if (payload.access_token) localStorage.setItem(STORAGE_KEYS.token, payload.access_token);
        if (payload.refresh_token) localStorage.setItem(STORAGE_KEYS.refreshToken, payload.refresh_token);
        localStorage.setItem(STORAGE_KEYS.aal, payload.aal || 'aal1');
        localStorage.setItem(STORAGE_KEYS.mfaEnabled, payload.mfa_enabled ? 'true' : 'false');
        localStorage.setItem(STORAGE_KEYS.mfaPending, 'false');
        localStorage.setItem(STORAGE_KEYS.emailVerified, payload.email_verified !== false ? 'true' : 'false');
        localStorage.setItem(STORAGE_KEYS.authProvider, payload.auth_provider || user.auth_provider || 'email');

        if (user.username) localStorage.setItem(STORAGE_KEYS.name, user.username);
        if (user.grade) localStorage.setItem(STORAGE_KEYS.grade, user.grade);
        if (user.dept) localStorage.setItem(STORAGE_KEYS.dept, user.dept);
        if (user.email) localStorage.setItem(STORAGE_KEYS.email, user.email);
        localStorage.setItem(STORAGE_KEYS.isLoggedIn, 'true');
    }

    function clearAuthSessionPreservePrefs() {
        const theme = localStorage.getItem('siteTheme');
        const appearance = localStorage.getItem('siteAppearanceMode');
        const fontSize = localStorage.getItem('siteFontSize');
        const viewMode = localStorage.getItem('siteViewMode');
        const users = localStorage.getItem('registeredUsers');
        const deleted = localStorage.getItem('deletedUsers');

        localStorage.clear();

        if (theme) localStorage.setItem('siteTheme', theme);
        if (appearance) localStorage.setItem('siteAppearanceMode', appearance);
        if (fontSize) localStorage.setItem('siteFontSize', fontSize);
        if (viewMode) localStorage.setItem('siteViewMode', viewMode);
        if (users) localStorage.setItem('registeredUsers', users);
        if (deleted) localStorage.setItem('deletedUsers', deleted);
    }

    function isUserAuthenticatedAndVerified() {
        const loggedIn = localStorage.getItem(STORAGE_KEYS.isLoggedIn) === 'true';
        const token = getAuthToken();
        const emailVerified = localStorage.getItem(STORAGE_KEYS.emailVerified) === 'true';
        const mfaPending = localStorage.getItem(STORAGE_KEYS.mfaPending) === 'true';
        const mfaEnabled = localStorage.getItem(STORAGE_KEYS.mfaEnabled) === 'true';
        const aal = localStorage.getItem(STORAGE_KEYS.aal) || 'aal1';

        if (!loggedIn || mfaPending) return false;
        if (isBackendAvailable() && !token) return false;
        if (!emailVerified) return false;
        if (mfaEnabled && aal !== 'aal2') return false;
        return true;
    }

    async function authFetch(url, options = {}, allowStepUpRetry = true) {
        const headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
        const token = getAuthToken();
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }
        const res = await fetch(url, Object.assign({}, options, { headers }));
        if (res.status === 403 && allowStepUpRetry) {
            const cloned = res.clone();
            const data = await cloned.json().catch(() => ({}));
            if (data.aal2_required) {
                const steppedUp = await promptStepUpMfa(data.factor_id);
                if (steppedUp) {
                    return authFetch(url, options, false);
                }
            } else if (data.email_unverified) {
                clearAuthSessionPreservePrefs();
                alert(data.message || 'Please verify your email address before accessing protected features.');
                window.location.href = 'index.html#auth';
            }
        }
        return res;
    }

    async function syncProgressFromBackend(email) {
        if (!isBackendAvailable() || !email || !getAuthToken()) return [];
        try {
            const progResp = await authFetch(`${getApiBase()}/api/progress?email=${encodeURIComponent(email)}`, { method: 'GET' });
            const progData = await progResp.json();
            if (progResp.ok && progData.success) {
                for (let i = 0; i < localStorage.length; i++) {
                    const key = localStorage.key(i);
                    if (key && key.includes('-task-')) {
                        localStorage.removeItem(key);
                        i--;
                    }
                }
                const list = progData.progress || [];
                list.forEach(ch => localStorage.setItem(ch, 'true'));
                return list;
            }
        } catch (e) {
            console.warn('Could not sync progress from backend:', e);
        }
        return [];
    }

    function validatePasswordStrength(password) {
        if (!password || password.length < 8) return 'Password must be at least 8 characters long.';
        if (!/[a-zA-Z]/.test(password)) return 'Password must contain at least one letter.';
        if (!/[0-9]/.test(password)) return 'Password must contain at least one number.';
        if (!/[^a-zA-Z0-9]/.test(password)) return 'Password must contain at least one special symbol (e.g., !, @, #, $, etc.).';
        return null;
    }

    function validateEmail(email) {
        return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test((email || '').trim());
    }

    // ==================== UI INJECTION: VERIFICATION BANNER, 2FA MODAL & SECURITY SETTINGS ====================

    function ensureVerificationBanner() {
        const container = document.getElementById('auth-forms-container') || document.getElementById('signup-form-container');
        if (!container) return null;
        let banner = document.getElementById('email-verification-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'email-verification-banner';
            banner.style.display = 'none';
            banner.style.padding = '18px';
            banner.style.margin = '16px 0';
            banner.style.borderRadius = '12px';
            banner.style.border = '1px solid #f59e0b';
            banner.style.background = 'rgba(245, 158, 11, 0.10)';
            banner.style.color = 'var(--text-body)';
            const anchor = container.querySelector('.auth-tabs-row') || container.firstChild;
            container.insertBefore(banner, anchor);
        }
        return banner;
    }

    function showVerificationBanner(email, message, devVerifyUrl) {
        const banner = ensureVerificationBanner();
        if (!banner) {
            alert(message);
            return;
        }
        const safeEmail = escapeHtml(email);
        const safeMsg = escapeHtml(message);
        const devLinkHtml = devVerifyUrl
            ? `<div style="margin-top: 10px; padding: 10px; border-radius: 8px; background: var(--bg-container); border: 1px dashed var(--border-color); font-size: 13px;">
                   <strong>Local Dev Mode (SMTP skipped):</strong>
                   <a href="${escapeHtml(devVerifyUrl)}" style="color: var(--primary-color); font-weight: 700; word-break: break-all;">Click here to verify email</a>
               </div>`
            : '';

        banner.innerHTML = `
            <div style="display: flex; align-items: flex-start; gap: 12px;">
                <div style="font-size: 22px; color: #d97706;"><i class="fas fa-envelope-open-text"></i></div>
                <div style="flex: 1;">
                    <h4 style="margin: 0 0 6px 0; color: var(--text-body);">Email Verification Required</h4>
                    <p style="margin: 0 0 10px 0; font-size: 14px; line-height: 1.5;">${safeMsg}</p>
                    <p style="margin: 0 0 12px 0; font-size: 13px; color: var(--text-muted);">Account: <strong>${safeEmail}</strong></p>
                    <div style="display: flex; gap: 10px; flex-wrap: wrap; align-items: center;">
                        <button type="button" id="btn-resend-verification" class="btn btn-primary" style="padding: 8px 16px; font-size: 13px; border-radius: 8px; border: none; cursor: pointer;">
                            <i class="fas fa-paper-plane"></i> Resend Verification Email
                        </button>
                        <span id="resend-status-text" style="font-size: 13px; color: var(--text-muted);"></span>
                    </div>
                    ${devLinkHtml}
                </div>
            </div>
        `;
        banner.style.display = 'block';
        const resendBtn = document.getElementById('btn-resend-verification');
        if (resendBtn) {
            resendBtn.onclick = () => resendVerificationEmail(email);
        }
    }

    function hideVerificationBanner() {
        const banner = document.getElementById('email-verification-banner');
        if (banner) banner.style.display = 'none';
    }

    async function resendVerificationEmail(email) {
        const btn = document.getElementById('btn-resend-verification');
        const statusEl = document.getElementById('resend-status-text');
        if (!email) return;

        if (btn) btn.disabled = true;
        if (statusEl) statusEl.textContent = 'Sending verification email...';

        try {
            const res = await fetch(`${getApiBase()}/api/resend-verification`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                if (statusEl) {
                    statusEl.style.color = '#10b981';
                    statusEl.textContent = data.message || 'Verification email sent!';
                }
                if (data.simulated && data.verification_url) {
                    showVerificationBanner(email, data.message, data.verification_url);
                }
                startResendCooldown(btn, statusEl);
            } else {
                if (statusEl) {
                    statusEl.style.color = '#ef4444';
                    statusEl.textContent = data.message || 'Could not resend email.';
                }
                if (btn) btn.disabled = false;
            }
        } catch (err) {
            if (statusEl) {
                statusEl.style.color = '#ef4444';
                statusEl.textContent = 'Network error while resending email.';
            }
            if (btn) btn.disabled = false;
        }
    }

    function startResendCooldown(btn, statusEl) {
        if (!btn) return;
        let remaining = 30;
        clearInterval(resendCooldownTimer);
        btn.disabled = true;
        resendCooldownTimer = setInterval(() => {
            remaining -= 1;
            if (remaining <= 0) {
                clearInterval(resendCooldownTimer);
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-paper-plane"></i> Resend Verification Email';
                if (statusEl) statusEl.textContent = '';
            } else {
                btn.textContent = `Resend available in ${remaining}s`;
            }
        }, 1000);
    }

    function ensureMfaModal() {
        let modal = document.getElementById('mfa-otp-modal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'mfa-otp-modal';
        modal.className = 'google-modal-backdrop';
        modal.style.zIndex = '2500';
        modal.innerHTML = `
            <div class="google-modal-card" onclick="event.stopPropagation()" style="max-width: 420px; padding: 28px;">
                <div class="google-modal-header" style="margin-bottom: 16px;">
                    <div style="font-size: 32px; color: var(--primary-color); margin-bottom: 8px;"><i class="fas fa-shield-alt"></i></div>
                    <h3 id="mfa-modal-title" style="margin: 0 0 6px 0;">Two-Factor Authentication</h3>
                    <p id="mfa-modal-subtitle" style="margin: 0; font-size: 13.5px; color: var(--text-muted);">Enter the 6-digit code from Google or Microsoft Authenticator</p>
                </div>
                <form id="mfa-otp-form">
                    <label for="mfa-otp-input" style="display: block; text-align: left; font-size: 13px; font-weight: 600; margin-bottom: 6px;">6-Digit Verification Code</label>
                    <input type="text" id="mfa-otp-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="000000" required
                           style="width: 100%; padding: 14px; font-size: 24px; letter-spacing: 8px; text-align: center; font-family: monospace; border: 1px solid var(--border-color); border-radius: 8px; background: var(--bg-container); color: var(--text-body); box-sizing: border-box; margin-bottom: 12px;">
                    <div id="mfa-otp-error" style="color: #ef4444; font-size: 13px; margin-bottom: 12px; display: none;"></div>
                    <button type="submit" id="mfa-otp-submit-btn" class="btn btn-primary" style="width: 100%; padding: 12px; border-radius: 8px; border: none; font-weight: 600; cursor: pointer;">
                        Verify & Continue (AAL2)
                    </button>
                    <button type="button" id="mfa-otp-cancel-btn" class="btn btn-secondary" style="width: 100%; padding: 10px; border-radius: 8px; margin-top: 8px; cursor: pointer;">
                        Cancel
                    </button>
                </form>
            </div>
        `;
        document.body.appendChild(modal);

        document.getElementById('mfa-otp-cancel-btn').onclick = () => {
            modal.classList.remove('active');
            const resolver = pendingMfaContext && pendingMfaContext.onCancel;
            pendingMfaContext = null;
            if (resolver) resolver(false);
        };

        document.getElementById('mfa-otp-form').onsubmit = async (e) => {
            e.preventDefault();
            if (!pendingMfaContext) return false;
            const input = document.getElementById('mfa-otp-input');
            const errEl = document.getElementById('mfa-otp-error');
            const btn = document.getElementById('mfa-otp-submit-btn');
            const code = (input.value || '').trim();

            if (!/^\d{6}$/.test(code)) {
                errEl.textContent = 'Please enter a valid 6-digit numeric code.';
                errEl.style.display = 'block';
                return false;
            }

            errEl.style.display = 'none';
            btn.disabled = true;
            btn.textContent = 'Verifying...';

            try {
                const res = await fetch(`${getApiBase()}/api/mfa/verify`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${pendingMfaContext.access_token}`
                    },
                    body: JSON.stringify({
                        factor_id: pendingMfaContext.factor_id,
                        challenge_id: pendingMfaContext.challenge_id || '',
                        code: code,
                        purpose: pendingMfaContext.purpose || 'login'
                    })
                });
                const data = await res.json();
                if (res.ok && data.success) {
                    modal.classList.remove('active');
                    const ctx = pendingMfaContext;
                    pendingMfaContext = null;
                    if (ctx.onSuccess) {
                        await ctx.onSuccess(data);
                    }
                } else {
                    errEl.textContent = data.message || 'Invalid 6-digit code. Please try again.';
                    errEl.style.display = 'block';
                }
            } catch (err) {
                errEl.textContent = 'Network error verifying 2FA code.';
                errEl.style.display = 'block';
            } finally {
                btn.disabled = false;
                btn.textContent = 'Verify & Continue (AAL2)';
            }
            return false;
        };

        return modal;
    }

    function openMfaModal(context) {
        const modal = ensureMfaModal();
        pendingMfaContext = context;
        const titleEl = document.getElementById('mfa-modal-title');
        const subEl = document.getElementById('mfa-modal-subtitle');
        const inputEl = document.getElementById('mfa-otp-input');
        const errEl = document.getElementById('mfa-otp-error');

        if (titleEl) titleEl.textContent = context.title || 'Two-Factor Authentication';
        if (subEl) subEl.textContent = context.subtitle || 'Enter the 6-digit code from Google or Microsoft Authenticator';
        if (inputEl) inputEl.value = '';
        if (errEl) errEl.style.display = 'none';
        modal.classList.add('active');
        setTimeout(() => inputEl && inputEl.focus(), 100);
    }

    function promptStepUpMfa(factorId) {
        return new Promise((resolve) => {
            openMfaModal({
                title: 'AAL2 Verification Required',
                subtitle: 'Confirm your identity with your 6-digit authenticator code to continue this protected action.',
                factor_id: factorId || '',
                challenge_id: '',
                access_token: getAuthToken(),
                purpose: 'stepup',
                onSuccess: async (data) => {
                    setAuthSession(data);
                    refreshSecuritySettingsUI();
                    resolve(true);
                },
                onCancel: () => resolve(false)
            });
        });
    }

    function ensureSecuritySettingsPanel() {
        const profilePanel = document.getElementById('profile-details-panel');
        if (!profilePanel) return null;

        let secCard = document.getElementById('security-settings-card');
        if (secCard) return secCard;

        secCard = document.createElement('div');
        secCard.id = 'security-settings-card';
        secCard.style.marginTop = '24px';
        secCard.style.padding = '22px';
        secCard.style.borderRadius = '12px';
        secCard.style.border = '1px solid var(--border-color)';
        secCard.style.background = 'var(--bg-container)';

        secCard.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                <h3 style="margin: 0; font-size: 17px; color: var(--text-body);"><i class="fas fa-shield-alt" style="color: var(--primary-color);"></i> Security Settings &amp; Two-Factor Authentication (2FA)</h3>
                <span id="sec-aal-badge" style="font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: rgba(99, 102, 241, 0.14); color: var(--primary-color);">AAL1</span>
            </div>

            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 16px; font-size: 14px;">
                <div style="padding: 12px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-color);">
                    <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 4px;">Email Verification</div>
                    <div id="sec-email-status" style="font-weight: 700;">Checking...</div>
                </div>
                <div style="padding: 12px; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border-color);">
                    <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 4px;">2FA Authenticator (TOTP)</div>
                    <div id="sec-mfa-status" style="font-weight: 700;">Checking...</div>
                </div>
            </div>

            <p style="font-size: 13px; color: var(--text-muted); margin: 0 0 14px 0; line-height: 1.5;">
                Protect your account using <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong>. When 2FA is enabled, protected operations require AAL2 verification.
            </p>

            <div id="sec-mfa-actions" style="display: flex; gap: 10px; flex-wrap: wrap;">
                <button type="button" id="btn-enable-2fa" class="btn btn-primary" style="display: none; padding: 10px 18px; border-radius: 8px; border: none; font-weight: 600; cursor: pointer;">
                    <i class="fas fa-qrcode"></i> Enable 2FA (Authenticator App)
                </button>
                <button type="button" id="btn-disable-2fa" class="btn btn-secondary" style="display: none; padding: 10px 18px; border-radius: 8px; font-weight: 600; cursor: pointer; border-color: #ef4444; color: #ef4444;">
                    <i class="fas fa-unlock"></i> Disable 2FA
                </button>
            </div>

            <!-- QR Enrollment Area -->
            <div id="sec-mfa-enroll-box" style="display: none; margin-top: 18px; padding: 18px; border-radius: 10px; background: var(--bg-card); border: 1px solid var(--border-color);">
                <h4 style="margin: 0 0 8px 0;">Set Up Authenticator App</h4>
                <p style="font-size: 13px; color: var(--text-muted); margin: 0 0 14px 0;">
                    1. Open <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> and scan this QR code (or enter the setup key manually).
                </p>
                <div style="display: flex; flex-wrap: wrap; gap: 20px; align-items: center;">
                    <div style="background: #ffffff; padding: 12px; border-radius: 10px; border: 1px solid #e2e8f0; display: inline-block;">
                        <img id="sec-mfa-qr-img" src="" alt="2FA QR Code" style="width: 190px; height: 190px; display: block;">
                    </div>
                    <div style="flex: 1; min-width: 220px;">
                        <div style="font-size: 12px; font-weight: 600; color: var(--text-muted); margin-bottom: 4px;">Manual Setup Key (Base32):</div>
                        <div style="display: flex; gap: 8px; align-items: center; margin-bottom: 14px;">
                            <code id="sec-mfa-secret" style="padding: 8px 10px; border-radius: 6px; background: var(--bg-container); border: 1px solid var(--border-color); font-size: 13px; word-break: break-all;"></code>
                            <button type="button" id="btn-copy-mfa-secret" class="btn btn-secondary" style="padding: 6px 10px; font-size: 12px; cursor: pointer;">Copy</button>
                        </div>
                        <label for="sec-mfa-enroll-code" style="display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px;">2. Enter 6-digit code from app:</label>
                        <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                            <input type="text" id="sec-mfa-enroll-code" inputmode="numeric" maxlength="6" placeholder="123456"
                                   style="width: 150px; padding: 10px; font-size: 18px; letter-spacing: 4px; text-align: center; font-family: monospace; border: 1px solid var(--border-color); border-radius: 8px; background: var(--bg-container); color: var(--text-body); margin: 0;">
                            <button type="button" id="btn-verify-enroll-2fa" class="btn btn-primary" style="padding: 10px 16px; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">Verify & Activate</button>
                            <button type="button" id="btn-cancel-enroll-2fa" class="btn btn-secondary" style="padding: 10px 14px; border-radius: 8px; cursor: pointer;">Cancel</button>
                        </div>
                    </div>
                </div>
                <div id="sec-mfa-feedback" style="margin-top: 12px; font-size: 13px; display: none;"></div>
            </div>

            <!-- Disable 2FA Confirmation Area -->
            <div id="sec-mfa-disable-box" style="display: none; margin-top: 16px; padding: 16px; border-radius: 10px; background: var(--bg-card); border: 1px solid #ef4444;">
                <h4 style="margin: 0 0 8px 0; color: #ef4444;">Disable Two-Factor Authentication</h4>
                <p style="font-size: 13px; color: var(--text-muted); margin: 0 0 12px 0;">Enter the current 6-digit code from your authenticator app to confirm disabling 2FA (AAL2 required):</p>
                <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                    <input type="text" id="sec-mfa-disable-code" inputmode="numeric" maxlength="6" placeholder="123456"
                           style="width: 150px; padding: 10px; font-size: 18px; letter-spacing: 4px; text-align: center; font-family: monospace; border: 1px solid var(--border-color); border-radius: 8px; background: var(--bg-container); color: var(--text-body); margin: 0;">
                    <button type="button" id="btn-confirm-disable-2fa" class="btn" style="padding: 10px 16px; background: #ef4444; color: #fff; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">Confirm Disable</button>
                    <button type="button" id="btn-cancel-disable-2fa" class="btn btn-secondary" style="padding: 10px 14px; border-radius: 8px; cursor: pointer;">Cancel</button>
                </div>
                <div id="sec-mfa-disable-feedback" style="margin-top: 10px; font-size: 13px; display: none;"></div>
            </div>
        `;

        const logoutBtn = profilePanel.querySelector('button[onclick="doSignOut()"]');
        if (logoutBtn) {
            profilePanel.insertBefore(secCard, logoutBtn);
        } else {
            profilePanel.appendChild(secCard);
        }

        document.getElementById('btn-enable-2fa').onclick = startMfaEnrollment;
        document.getElementById('btn-verify-enroll-2fa').onclick = verifyMfaEnrollment;
        document.getElementById('btn-cancel-enroll-2fa').onclick = () => {
            pendingEnrollFactorId = null;
            document.getElementById('sec-mfa-enroll-box').style.display = 'none';
        };
        document.getElementById('btn-copy-mfa-secret').onclick = () => {
            const secret = document.getElementById('sec-mfa-secret').textContent;
            if (navigator.clipboard && secret) {
                navigator.clipboard.writeText(secret);
                const btn = document.getElementById('btn-copy-mfa-secret');
                btn.textContent = 'Copied!';
                setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
            }
        };
        document.getElementById('btn-disable-2fa').onclick = () => {
            document.getElementById('sec-mfa-disable-box').style.display = 'block';
            document.getElementById('sec-mfa-disable-code').value = '';
            document.getElementById('sec-mfa-disable-feedback').style.display = 'none';
        };
        document.getElementById('btn-cancel-disable-2fa').onclick = () => {
            document.getElementById('sec-mfa-disable-box').style.display = 'none';
        };
        document.getElementById('btn-confirm-disable-2fa').onclick = confirmDisableMfa;

        return secCard;
    }

    async function refreshSecuritySettingsUI() {
        const loggedIn = localStorage.getItem(STORAGE_KEYS.isLoggedIn) === 'true';
        if (!loggedIn) return;
        const card = ensureSecuritySettingsPanel();
        if (!card) return;

        let emailVerified = localStorage.getItem(STORAGE_KEYS.emailVerified) === 'true';
        let mfaEnabled = localStorage.getItem(STORAGE_KEYS.mfaEnabled) === 'true';
        let aal = localStorage.getItem(STORAGE_KEYS.aal) || 'aal1';

        if (isBackendAvailable() && getAuthToken()) {
            try {
                const res = await fetch(`${getApiBase()}/api/mfa/status`, {
                    headers: { 'Authorization': `Bearer ${getAuthToken()}` }
                });
                const data = await res.json();
                if (res.ok && data.success) {
                    emailVerified = Boolean(data.email_verified);
                    mfaEnabled = Boolean(data.enabled);
                    aal = data.aal || 'aal1';
                    localStorage.setItem(STORAGE_KEYS.emailVerified, emailVerified ? 'true' : 'false');
                    localStorage.setItem(STORAGE_KEYS.mfaEnabled, mfaEnabled ? 'true' : 'false');
                    localStorage.setItem(STORAGE_KEYS.aal, aal);
                }
            } catch (e) {
                console.warn('Could not refresh MFA status:', e);
            }
        }

        const emailEl = document.getElementById('sec-email-status');
        const mfaEl = document.getElementById('sec-mfa-status');
        const aalBadge = document.getElementById('sec-aal-badge');
        const enableBtn = document.getElementById('btn-enable-2fa');
        const disableBtn = document.getElementById('btn-disable-2fa');

        if (emailEl) {
            emailEl.innerHTML = emailVerified
                ? '<span style="color: #10b981;"><i class="fas fa-check-circle"></i> Verified</span>'
                : '<span style="color: #f59e0b;"><i class="fas fa-clock"></i> Unverified</span>';
        }
        if (mfaEl) {
            mfaEl.innerHTML = mfaEnabled
                ? '<span style="color: #10b981;"><i class="fas fa-lock"></i> Enabled (TOTP)</span>'
                : '<span style="color: var(--text-muted);"><i class="fas fa-lock-open"></i> Disabled</span>';
        }
        if (aalBadge) {
            if (aal === 'aal2') {
                aalBadge.textContent = 'AAL2 Verified';
                aalBadge.style.background = 'rgba(16, 185, 129, 0.14)';
                aalBadge.style.color = '#10b981';
            } else {
                aalBadge.textContent = 'AAL1 Session';
                aalBadge.style.background = 'rgba(99, 102, 241, 0.14)';
                aalBadge.style.color = 'var(--primary-color)';
            }
        }

        if (enableBtn) enableBtn.style.display = mfaEnabled ? 'none' : 'inline-block';
        if (disableBtn) disableBtn.style.display = mfaEnabled ? 'inline-block' : 'none';
    }

    async function startMfaEnrollment() {
        if (!isBackendAvailable() || !getAuthToken()) {
            alert('Two-Factor Authentication setup requires an active online backend session.');
            return;
        }
        const enrollBox = document.getElementById('sec-mfa-enroll-box');
        const feedback = document.getElementById('sec-mfa-feedback');
        try {
            const res = await authFetch(`${getApiBase()}/api/mfa/enroll`, {
                method: 'POST',
                body: JSON.stringify({ friendly_name: 'StudentHub Authenticator' })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                pendingEnrollFactorId = data.factor_id;
                document.getElementById('sec-mfa-qr-img').src = data.qr_code;
                document.getElementById('sec-mfa-secret').textContent = data.secret || '';
                document.getElementById('sec-mfa-enroll-code').value = '';
                feedback.style.display = 'none';
                enrollBox.style.display = 'block';
            } else {
                alert(data.message || 'Could not start 2FA enrollment.');
            }
        } catch (err) {
            alert('Network error while starting 2FA enrollment.');
        }
    }

    async function verifyMfaEnrollment() {
        const code = (document.getElementById('sec-mfa-enroll-code').value || '').trim();
        const feedback = document.getElementById('sec-mfa-feedback');
        if (!/^\d{6}$/.test(code)) {
            feedback.style.color = '#ef4444';
            feedback.textContent = 'Please enter a valid 6-digit code from your authenticator app.';
            feedback.style.display = 'block';
            return;
        }
        try {
            const res = await fetch(`${getApiBase()}/api/mfa/verify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${getAuthToken()}`
                },
                body: JSON.stringify({
                    factor_id: pendingEnrollFactorId,
                    code: code,
                    purpose: 'enroll'
                })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setAuthSession(data);
                pendingEnrollFactorId = null;
                document.getElementById('sec-mfa-enroll-box').style.display = 'none';
                refreshSecuritySettingsUI();
                alert('Two-Factor Authentication (2FA) is now enabled on your account!');
            } else {
                feedback.style.color = '#ef4444';
                feedback.textContent = data.message || 'Invalid verification code.';
                feedback.style.display = 'block';
            }
        } catch (err) {
            feedback.style.color = '#ef4444';
            feedback.textContent = 'Network error verifying 2FA code.';
            feedback.style.display = 'block';
        }
    }

    async function confirmDisableMfa() {
        const code = (document.getElementById('sec-mfa-disable-code').value || '').trim();
        const feedback = document.getElementById('sec-mfa-disable-feedback');
        if (!/^\d{6}$/.test(code)) {
            feedback.style.color = '#ef4444';
            feedback.textContent = 'Please enter your current 6-digit authenticator code.';
            feedback.style.display = 'block';
            return;
        }
        try {
            const res = await fetch(`${getApiBase()}/api/mfa/disable`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${getAuthToken()}`
                },
                body: JSON.stringify({ code: code })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                if (data.access_token) localStorage.setItem(STORAGE_KEYS.token, data.access_token);
                localStorage.setItem(STORAGE_KEYS.mfaEnabled, 'false');
                localStorage.setItem(STORAGE_KEYS.aal, data.aal || 'aal1');
                document.getElementById('sec-mfa-disable-box').style.display = 'none';
                refreshSecuritySettingsUI();
                alert('Two-Factor Authentication has been disabled.');
            } else {
                feedback.style.color = '#ef4444';
                feedback.textContent = data.message || 'Failed to disable 2FA.';
                feedback.style.display = 'block';
            }
        } catch (err) {
            feedback.style.color = '#ef4444';
            feedback.textContent = 'Network error while disabling 2FA.';
            feedback.style.display = 'block';
        }
    }

    function injectSettingsDropdownSecurityButton() {
        const menu = document.getElementById('settings-dropdown-menu');
        if (!menu || document.getElementById('security-settings-menu-btn')) return;

        const signOutBtn = document.getElementById('signout-btn');
        const secBtn = document.createElement('button');
        secBtn.id = 'security-settings-menu-btn';
        secBtn.className = 'btn btn-secondary';
        secBtn.type = 'button';
        secBtn.style.display = localStorage.getItem(STORAGE_KEYS.isLoggedIn) === 'true' ? 'block' : 'none';
        secBtn.style.width = '100%';
        secBtn.style.marginBottom = '8px';
        secBtn.innerHTML = '<i class="fas fa-shield-alt"></i> Security &amp; 2FA';
        secBtn.onclick = () => {
            menu.classList.remove('active');
            if (typeof window.showView === 'function') {
                window.showView('auth');
            } else if (!window.location.pathname.endsWith('account.html') && !window.location.pathname.endsWith('signup.html')) {
                window.location.href = 'account.html#security-settings-card';
                return;
            }
            const card = document.getElementById('security-settings-card');
            if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        };
        if (signOutBtn) {
            menu.insertBefore(secBtn, signOutBtn);
        } else {
            menu.appendChild(secBtn);
        }
    }

    // ==================== CORE AUTH FLOWS (LOGIN, REGISTER, GOOGLE, PROFILE, DELETE) ====================

    function syncDashboardFiltersAndRedirect(user) {
        if (typeof window.updateUserSession === 'function') {
            window.updateUserSession();
        }
        const isIndex = window.location.pathname.endsWith('index.html') ||
                        window.location.pathname.endsWith('/') ||
                        window.location.pathname === '';
        if (isIndex && typeof window.showView === 'function') {
            const deptSelect = document.getElementById('dept-select');
            const yearSelect = document.getElementById('year-select');
            let yearNum = '';
            if (user.grade === 'freshman') yearNum = '1';
            else if (user.grade === 'sophomore') yearNum = '2';
            else if (user.grade === 'junior') yearNum = '3';
            else if (user.grade === 'senior') yearNum = '4';
            if (deptSelect) deptSelect.value = user.dept || '';
            if (yearSelect) yearSelect.value = yearNum;
            if (typeof window.filterCurriculum === 'function') window.filterCurriculum();
            window.showView('dashboard');
        } else {
            window.location.href = 'index.html#dashboard';
        }
    }

    async function completeAuthenticatedLogin(data) {
        setAuthSession(data);
        hideVerificationBanner();
        const user = data.user || {};
        await syncProgressFromBackend(user.email);
        refreshSecuritySettingsUI();
        syncDashboardFiltersAndRedirect(user);
    }

    async function handleLoginSubmit(event) {
        if (event) event.preventDefault();
        hideVerificationBanner();
        const idValue = (document.getElementById('login-id').value || '').trim();
        const pwdValue = (document.getElementById('login-pwd').value || '').trim();

        if (!idValue || !pwdValue) {
            alert('Please enter your email/username and password.');
            return false;
        }

        if (isBackendAvailable()) {
            try {
                const response = await fetch(`${getApiBase()}/api/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: idValue, password: pwdValue })
                });
                const resData = await response.json();

                if (resData.email_unverified) {
                    clearAuthSessionPreservePrefs();
                    showVerificationBanner(resData.email || idValue, resData.message);
                    return false;
                }

                if (!response.ok || !resData.success) {
                    alert('Access Denied: ' + (resData.message || 'Invalid credentials or account does not exist.'));
                    return false;
                }

                if (resData.mfa_required) {
                    localStorage.setItem(STORAGE_KEYS.mfaPending, 'true');
                    openMfaModal({
                        title: 'Two-Factor Authentication Required',
                        subtitle: 'Enter the 6-digit code from Google or Microsoft Authenticator to finish signing in.',
                        factor_id: resData.factor_id,
                        challenge_id: resData.challenge_id,
                        access_token: resData.access_token,
                        refresh_token: resData.refresh_token,
                        user: resData.user,
                        purpose: 'login',
                        onSuccess: async (mfaData) => {
                            await completeAuthenticatedLogin(mfaData);
                        },
                        onCancel: () => {
                            clearAuthSessionPreservePrefs();
                        }
                    });
                    return false;
                }

                await completeAuthenticatedLogin(resData);
                return false;
            } catch (err) {
                console.error('Login request failed:', err);
                alert('Unable to reach the authentication server. Please ensure the backend is running.');
                return false;
            }
        }

        // Pure file:// offline fallback
        let users = [];
        try { users = JSON.parse(localStorage.getItem('registeredUsers') || '[]'); } catch (e) { users = []; }
        if (!Array.isArray(users)) users = [];
        const cleanId = idValue.toLowerCase();
        const foundUser = users.find(u =>
            ((u.email || '').trim().toLowerCase() === cleanId || (u.username || '').trim().toLowerCase() === cleanId) &&
            (u.password || '').trim() === pwdValue &&
            u.status !== 'deleted'
        );
        if (!foundUser) {
            alert('Access Denied: Invalid credentials or account does not exist.');
            return false;
        }
        if (foundUser.emailVerified === false) {
            showVerificationBanner(foundUser.email, 'Please verify your email address before signing in.');
            return false;
        }
        await completeAuthenticatedLogin({
            access_token: 'offline_token',
            aal: 'aal1',
            email_verified: true,
            mfa_enabled: false,
            auth_provider: 'email',
            user: foundUser
        });
        return false;
    }

    async function handleRegisterSubmit(event) {
        if (event) event.preventDefault();
        hideVerificationBanner();

        const usernameEl = document.getElementById('reg-username') || document.getElementById('username');
        const emailEl = document.getElementById('reg-email') || document.getElementById('email');
        const confirmEmailEl = document.getElementById('reg-confirm-email') || document.getElementById('confirm-email');
        const pwdEl = document.getElementById('reg-pwd') || document.getElementById('password');
        const gradeEl = document.getElementById('reg-grade');
        const deptEl = document.getElementById('reg-dept');

        const userValue = (usernameEl ? usernameEl.value : '').trim() || 'Scholar';
        const emailValue = (emailEl ? emailEl.value : '').trim();
        const confirmEmailValue = (confirmEmailEl ? confirmEmailEl.value : '').trim();
        const pwdValue = (pwdEl ? pwdEl.value : '').trim();
        const gradeValue = gradeEl ? gradeEl.value : '';
        const deptValue = deptEl ? deptEl.value : '';

        const pwdError = validatePasswordStrength(pwdValue);
        if (pwdError) {
            alert('Weak Password: ' + pwdError);
            return false;
        }
        if (!gradeValue || !deptValue || !emailValue || !confirmEmailValue) {
            alert('Please complete all registration fields.');
            return false;
        }
        if (!validateEmail(emailValue)) {
            alert('Invalid Email: Please enter a valid email address (e.g., student@university.edu).');
            return false;
        }
        if (emailValue.toLowerCase() !== confirmEmailValue.toLowerCase()) {
            alert('Email Confirmation Failed: The email addresses do not match.');
            return false;
        }

        if (isBackendAvailable()) {
            try {
                const response = await fetch(`${getApiBase()}/api/register`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        username: userValue,
                        email: emailValue.toLowerCase(),
                        password: pwdValue,
                        grade: gradeValue,
                        dept: deptValue
                    })
                });
                const resData = await response.json();
                if (response.ok && resData.success) {
                    clearAuthSessionPreservePrefs();
                    if (typeof window.switchAuthTab === 'function') {
                        window.switchAuthTab('login');
                    }
                    showVerificationBanner(
                        resData.email || emailValue.toLowerCase(),
                        resData.message || 'Verification email sent! Please check your inbox before signing in.',
                        resData.verification_url || ''
                    );
                    return false;
                } else {
                    alert('Enrollment Failed: ' + (resData.message || 'Unknown error'));
                    return false;
                }
            } catch (err) {
                console.error('Registration failed:', err);
                alert('Unable to reach the registration server. Please try again.');
                return false;
            }
        }

        alert('Registration with email verification requires the Student Hub backend server.');
        return false;
    }

    async function handleRealGoogleCredential(response) {
        const credential = response.credential;
        window.realGoogleCredential = credential;

        if (!isBackendAvailable()) {
            alert('Offline Mode: Real Google Sign-In requires an active backend server connection.');
            return;
        }
        try {
            const res = await fetch(`${getApiBase()}/api/google-login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ credential })
            });
            const resData = await res.json();
            if (resData.success) {
                if (resData.mfa_required) {
                    localStorage.setItem(STORAGE_KEYS.mfaPending, 'true');
                    openMfaModal({
                        title: 'Two-Factor Authentication Required',
                        subtitle: 'Enter the 6-digit code from Google or Microsoft Authenticator to complete Google Sign-In.',
                        factor_id: resData.factor_id,
                        challenge_id: resData.challenge_id,
                        access_token: resData.access_token,
                        refresh_token: resData.refresh_token,
                        user: resData.user,
                        purpose: 'login',
                        onSuccess: async (mfaData) => {
                            await completeAuthenticatedLogin(mfaData);
                        },
                        onCancel: () => clearAuthSessionPreservePrefs()
                    });
                } else {
                    await completeAuthenticatedLogin(resData);
                }
            } else if (resData.needs_registration && typeof window.promptGoogleRegistration === 'function') {
                window.promptGoogleRegistration();
            } else {
                alert('Google Sign-In Failed: ' + (resData.message || 'Unknown error'));
            }
        } catch (e) {
            console.error('Error logging in via Google:', e);
            alert('Backend connection failed during Google Sign-In.');
        }
    }

    async function selectGoogleAccount(name, email, dept, grade, credentialToken = '') {
        if (typeof window.closeGoogleAuthModal === 'function') {
            window.closeGoogleAuthModal();
        }
        if (!isBackendAvailable()) {
            alert('Google Sign-In requires the Student Hub backend server.');
            return;
        }
        try {
            const response = await fetch(`${getApiBase()}/api/google-login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: name,
                    email: email,
                    dept: dept,
                    grade: grade,
                    credential: credentialToken
                })
            });
            const resData = await response.json();
            if (resData.success) {
                if (resData.mfa_required) {
                    localStorage.setItem(STORAGE_KEYS.mfaPending, 'true');
                    openMfaModal({
                        title: 'Two-Factor Authentication Required',
                        subtitle: 'Enter the 6-digit code from Google or Microsoft Authenticator.',
                        factor_id: resData.factor_id,
                        challenge_id: resData.challenge_id,
                        access_token: resData.access_token,
                        refresh_token: resData.refresh_token,
                        user: resData.user,
                        purpose: 'login',
                        onSuccess: async (mfaData) => {
                            await completeAuthenticatedLogin(mfaData);
                        },
                        onCancel: () => clearAuthSessionPreservePrefs()
                    });
                } else {
                    await completeAuthenticatedLogin(resData);
                }
            } else {
                alert('Google Sign-In Failed: ' + (resData.message || 'Unknown error'));
            }
        } catch (e) {
            alert('Backend connection failed during Google Sign-In.');
        }
    }

    async function submitRealGoogleRegistration(dept, grade) {
        if (typeof window.closeGoogleAuthModal === 'function') {
            window.closeGoogleAuthModal();
        }
        if (!isBackendAvailable() || !window.realGoogleCredential) return;
        try {
            const response = await fetch(`${getApiBase()}/api/google-login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    credential: window.realGoogleCredential,
                    dept: dept,
                    grade: grade
                })
            });
            const resData = await response.json();
            if (resData.success) {
                await completeAuthenticatedLogin(resData);
            } else {
                alert('Google Sign-In Failed during registration: ' + (resData.message || 'Unknown error'));
            }
        } catch (e) {
            alert('Backend connection error during registration.');
        }
    }

    async function saveProfileDropdownsShared() {
        const profileDeptSelect = document.getElementById('profile-dept-select');
        const profileGradeSelect = document.getElementById('profile-grade-select');
        if (!profileDeptSelect || !profileGradeSelect) return;

        const dept = profileDeptSelect.value;
        const grade = profileGradeSelect.value;
        const email = localStorage.getItem(STORAGE_KEYS.email);

        if (isBackendAvailable() && email) {
            try {
                const res = await authFetch(`${getApiBase()}/api/update-profile`, {
                    method: 'POST',
                    body: JSON.stringify({ email, dept, grade })
                });
                const resData = await res.json();
                if (!res.ok || !resData.success) {
                    alert(resData.message || 'Could not update profile.');
                    return;
                }
            } catch (err) {
                console.warn('Error updating profile:', err);
                return;
            }
        }
        localStorage.setItem(STORAGE_KEYS.dept, dept);
        localStorage.setItem(STORAGE_KEYS.grade, grade);
        if (typeof window.updateUserSession === 'function') {
            window.updateUserSession();
        }
    }

    async function deleteAccountShared() {
        const confirmDelete = confirm('Warning: Are you sure you want to permanently delete your student profile and erase all your checked syllabus progress checkpoints?');
        if (!confirmDelete) return;

        const currentEmail = localStorage.getItem(STORAGE_KEYS.email);
        if (isBackendAvailable() && currentEmail) {
            try {
                const res = await authFetch(`${getApiBase()}/api/delete-account`, {
                    method: 'POST',
                    body: JSON.stringify({ email: currentEmail })
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    alert(data.message || 'Could not delete account. AAL2 verification may be required.');
                    return;
                }
            } catch (e) {
                alert('Could not delete account on backend.');
                return;
            }
        }

        clearAuthSessionPreservePrefs();
        alert('Your student account and progress checkpoints have been permanently deleted.');
        window.location.href = 'index.html';
    }

    async function verifyActiveSessionOnLoad() {
        injectSettingsDropdownSecurityButton();

        const loggedIn = localStorage.getItem(STORAGE_KEYS.isLoggedIn) === 'true';
        if (!loggedIn) return;

        if (!isUserAuthenticatedAndVerified()) {
            clearAuthSessionPreservePrefs();
            if (typeof window.updateUserSession === 'function') window.updateUserSession();
            return;
        }

        if (isBackendAvailable() && getAuthToken()) {
            try {
                const res = await fetch(`${getApiBase()}/api/auth/session`, {
                    headers: { 'Authorization': `Bearer ${getAuthToken()}` }
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    clearAuthSessionPreservePrefs();
                    if (typeof window.updateUserSession === 'function') window.updateUserSession();
                    return;
                }
                localStorage.setItem(STORAGE_KEYS.emailVerified, data.email_verified ? 'true' : 'false');
                localStorage.setItem(STORAGE_KEYS.mfaEnabled, data.mfa_enabled ? 'true' : 'false');
                localStorage.setItem(STORAGE_KEYS.aal, data.aal || 'aal1');
                localStorage.setItem(STORAGE_KEYS.authProvider, data.auth_provider || 'email');

                if (!data.email_verified) {
                    clearAuthSessionPreservePrefs();
                    if (typeof window.updateUserSession === 'function') window.updateUserSession();
                    return;
                }
                if (data.aal2_required) {
                    const factorId = (data.factors && data.factors[0]) ? data.factors[0].id : '';
                    const ok = await promptStepUpMfa(factorId);
                    if (!ok) {
                        clearAuthSessionPreservePrefs();
                        window.location.href = 'index.html#auth';
                        return;
                    }
                }
            } catch (e) {
                console.warn('Session check warning:', e);
            }
        }
        refreshSecuritySettingsUI();
    }

    // Export shared API globally
    window.StudentHubAuth = {
        getAuthToken,
        isUserAuthenticatedAndVerified,
        authFetch,
        clearAuthSessionPreservePrefs,
        refreshSecuritySettingsUI,
        resendVerificationEmail,
        promptStepUpMfa,
        validatePasswordStrength,
        validateEmail,
        handleLoginSubmit,
        handleRegisterSubmit,
        handleRealGoogleCredential,
        selectGoogleAccount,
        submitRealGoogleRegistration,
        saveProfileDropdownsShared,
        deleteAccountShared,
        verifyActiveSessionOnLoad
    };

    document.addEventListener('DOMContentLoaded', () => {
        verifyActiveSessionOnLoad();
    });
})();
