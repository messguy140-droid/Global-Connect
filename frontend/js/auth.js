// ======================
// SUPABASE API SETTINGS
// ======================

const API_BASE_URL = `${window.GC_API_BASE}/api/auth`;

const ALLOWED_LOOKING_FOR = new Set([
    'Man',
    'Woman',
    'Man to Man',
    'Woman to Woman'
]);

function normalizeWhatsappNumber(rawValue) {
    const raw = String(rawValue || '').trim();
    if (!raw) return '';

    const dialCodeEl = document.getElementById('dialCode');
    const dialCode = dialCodeEl ? dialCodeEl.textContent.trim() : '';
    const digits = raw.replace(/\D/g, '');
    if (!digits) return '';

    if (raw.startsWith('+')) {
        return '+' + digits;
    }

    if (dialCode) {
        const codeDigits = dialCode.replace(/\D/g, '');
        if (digits.startsWith(codeDigits)) {
            return '+' + digits;
        }
        return `${dialCode}${digits.replace(/^0+/, '')}`;
    }

    return digits;
}


// ======================
// REGISTER
// ======================

async function register() {
    const lookingForEl = document.getElementById('lookingFor');
    const lookingFor = (
        lookingForEl?.value ||
        document.querySelector('input[name="looking_for"]:checked')?.value ||
        ''
    ).trim();

    const data = {
        full_name: document.getElementById('fullName')?.value.trim() || '',
        email: document.getElementById('email')?.value.trim().toLowerCase() || '',
        password: document.getElementById('password')?.value || '',
        age: document.getElementById('age')?.value,
        gender: document.getElementById('gender')?.value,
        looking_for: lookingFor,
        country: document.getElementById('country')?.value?.trim(),
        whatsapp: normalizeWhatsappNumber(document.getElementById('whatsapp')?.value),
        occupation: document.getElementById('occupation')?.value?.trim(),
        bio: document.getElementById('bio')?.value?.trim()
    };

    if (!data.full_name || !data.email || !data.password) {
        alert('Please enter your full name, email and password.');
        return;
    }

    if (data.password.length < 8) {
        alert('Password must contain at least 8 characters.');
        return;
    }

    if (data.looking_for && !ALLOWED_LOOKING_FOR.has(data.looking_for)) {
        alert('Please select a valid Looking For option.');
        return;
    }

    try {
        const res = await fetch(`${API_BASE_URL}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });

        const result = await res.json();

        if (!res.ok || !result.success) {
            alert(result.message || 'Registration failed.');
            return;
        }

        if (result.session?.access_token) {
            localStorage.setItem('access_token', result.session.access_token);
            localStorage.setItem('refresh_token', result.session.refresh_token || '');
            localStorage.setItem('userId', result.user.id);
            localStorage.setItem(
                'fullName',
                result.user.user_metadata?.full_name || data.full_name
            );
            localStorage.setItem('email', result.user.email || data.email);
            if (data.looking_for) {
                localStorage.setItem('lookingFor', data.looking_for);
            }

            alert('Account created successfully!');
            window.location.href = 'discover.html';
            return;
        }

        localStorage.setItem('signupEmail', data.email);
        if (data.looking_for) {
            localStorage.setItem('pendingLookingFor', data.looking_for);
        }

        alert('Account created! Check your email for your 6-digit verification code.');

        window.location.href = 'confirm-email.html';

    } catch (err) {
        console.error('Registration error:', err);
        alert('Unable to connect to the server.');
    }
}


// ======================
// LOGIN - MEMBERS & ADMINS
// ======================

async function login() {
    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const button = document.getElementById('loginButton');

    const email = emailInput?.value.trim().toLowerCase();
    const password = passwordInput?.value;

    if (!email || !password) {
        alert('Please enter your email and password.');
        return;
    }

    if (button) {
        button.disabled = true;
        button.textContent = 'Signing in...';
    }

    try {
        const res = await fetch(`${API_BASE_URL}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password })
        });

        const result = await res.json();

        if (!res.ok || !result.success) {
            alert(result.message || 'Login failed.');
            return;
        }

        if (!result.session?.access_token || !result.user?.id) {
            alert('Login did not return a valid session. Please try again.');
            return;
        }

        const user = result.user;

        // Only trusted Supabase app_metadata determines administrator status.
        // Never use email matching or user-editable user_metadata for authorization.
        const isAdmin = user.app_metadata?.role === 'admin';

        localStorage.setItem('access_token', result.session.access_token);
        localStorage.setItem('refresh_token', result.session.refresh_token || '');
        localStorage.setItem('userId', user.id);
        localStorage.setItem(
            'fullName',
            user.user_metadata?.full_name || ''
        );
        localStorage.setItem('email', user.email || email);

        // Route each account to its correct workspace.
        window.location.replace(isAdmin ? 'admin.html' : 'discover.html');

    } catch (err) {
        console.error('Login error:', err);
        alert('Unable to connect to the server.');
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = 'Sign In to Your Account';
        }
    }
}


// ======================
// PASSWORD VISIBILITY
// ======================

function togglePasswordVisibility() {
    const password = document.getElementById('password');
    const button = document.getElementById('togglePassword');

    if (!password || !button) return;

    const showing = password.type === 'text';

    password.type = showing ? 'password' : 'text';
    button.textContent = showing ? 'SHOW' : 'HIDE';
    button.setAttribute(
        'aria-label',
        showing ? 'Show password' : 'Hide password'
    );
}