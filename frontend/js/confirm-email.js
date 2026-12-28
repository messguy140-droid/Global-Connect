
const API_BASE_URL = `${window.GC_API_BASE}/api/auth`;

const verifyButton = document.getElementById('confirmSignupBtn');
const codeInput = document.getElementById('signupCode');
const message = document.getElementById('verifyMessage');

verifyButton.addEventListener('click', async () => {
    const email = localStorage.getItem('signupEmail');
    const code = codeInput.value.trim();

    if (!email) {
        message.textContent = 'Registration email not found. Please register again.';
        return;
    }

    if (!/^\d{8}$/.test(code)) {
        message.textContent = 'Please enter a valid 8-digit code.';
        return;
    }

    verifyButton.disabled = true;
    verifyButton.textContent = 'Verifying...';
    message.textContent = '';

    try {
        const response = await fetch(`${API_BASE_URL}/verify-signup-code`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email, code })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            message.textContent = result.message || 'Verification failed.';
            return;
        }

        if (result.session) {
            localStorage.setItem('access_token', result.session.access_token);
            localStorage.setItem('refresh_token', result.session.refresh_token);
        }

        if (result.user) {
            localStorage.setItem('userId', result.user.id);
            localStorage.setItem(
                'fullName',
                result.user.user_metadata?.full_name || ''
            );
            localStorage.setItem('email', result.user.email || email);
        }

        localStorage.removeItem('signupEmail');

        alert('Your email has been verified successfully! â¤ï¸');
        window.location.href = result.session ? 'discover.html' : 'login.html';

    } catch (error) {
        console.error('Verification error:', error);
        message.textContent = 'Unable to connect to the server.';
    } finally {
        verifyButton.disabled = false;
        verifyButton.textContent = 'Verify Email';
    }
});

