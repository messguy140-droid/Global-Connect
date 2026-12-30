
const API = window.GC_API_BASE || "";

const emailInput = document.getElementById("email");
const codeInput = document.getElementById("verificationCode");
const sendBtn = document.getElementById("sendBtn");
const verifyBtn = document.getElementById("verifyBtn");

let verifiedAccessToken = null;

// Send recovery code
sendBtn.addEventListener("click", async () => {
    const email = emailInput.value.trim().toLowerCase();

    if (!email) {
        alert("Please enter your email address.");
        emailInput.focus();
        return;
    }

    sendBtn.disabled = true;
    sendBtn.textContent = "Sending...";

    try {
        const response = await fetch(`${API}/api/auth/forgot-password`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ email })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to send code.");
        }

        alert(data.message || "If your account exists, a verification code has been sent. Check Spam/Junk too.");
        codeInput.focus();

    } catch (error) {
        console.error("Send recovery code error:", error);
        alert(error.message || "Unable to send verification code.");
    } finally {
        sendBtn.disabled = false;
        sendBtn.textContent = "Send Code";
    }
});

// Verify recovery code
verifyBtn.addEventListener("click", async () => {
    const email = emailInput.value.trim().toLowerCase();
    const token = codeInput.value.trim();

    if (!email || !token) {
        alert("Enter your email address and verification code.");
        return;
    }

    verifyBtn.disabled = true;
    verifyBtn.textContent = "Verifying...";

    try {
        const response = await fetch(`${API}/api/auth/verify-reset-code`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ email, token })
        });

        const data = await response.json();

        if (!response.ok || !data.success || !data.access_token) {
            throw new Error(data.message || "Invalid or expired code.");
        }

        // Pass the verified recovery token to the password page.
        sessionStorage.setItem(
            "gc_recovery_access_token",
            data.access_token
        );

        window.location.href = "new-password.html";

    } catch (error) {
        console.error("Verify recovery code error:", error);
        alert(error.message || "Unable to verify code.");
    } finally {
        verifyBtn.disabled = false;
        verifyBtn.textContent = "Verify Code";
    }
});
