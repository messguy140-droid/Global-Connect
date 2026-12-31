
const API = window.GC_API_BASE;

const PREMIUM_AMOUNT = 15;
const PREMIUM_CURRENCY = "USD";
const PREMIUM_DURATION_DAYS = 60;

document.addEventListener("DOMContentLoaded", () => {
    loadVIP();

    const buyButton = document.getElementById("buyBtn");

    if (buyButton) {
        buyButton.addEventListener("click", buyVIP);
    }
});

// ======================================
// AUTHENTICATION
// ======================================

function getAuthToken() {
    return localStorage.getItem("access_token");
}

function authHeaders() {
    const token = getAuthToken();

    if ((!token && !localStorage.getItem("refresh_token"))) {
        throw new Error("Please log in again to continue.");
    }

    return {
        "Authorization": `Bearer ${token}`,
        "Content-Type": "application/json"
    };
}

// ======================================
// LOAD VERIFIED VIP STATUS
// ======================================

async function loadVIP() {
    const badge = document.getElementById("vipBadge");
    const plan = document.getElementById("vipPlan");
    const expiry = document.getElementById("vipExpiry");

    if ((!getAuthToken() && !localStorage.getItem("refresh_token"))) {
        if (badge) badge.textContent = "LOGIN REQUIRED";
        if (plan) plan.textContent = "Please log in to check your membership.";
        return;
    }

    try {
        const response = await fetch(`${API}/api/vip/status`, {
            method: "GET",
            headers: authHeaders()
        });

        const data = await response.json();

        if (!response.ok || data.success !== true) {
            throw new Error(data.message || "Could not load VIP status.");
        }

        if (data.isVip === true) {
            if (badge) badge.textContent = "VIP ACTIVE";
            if (plan) plan.textContent = "Your VIP membership is active.";

            if (expiry) {
                expiry.textContent = data.expiresAt
                    ? `Expires: ${new Date(data.expiresAt).toLocaleString()}`
                    : "Active membership";
            }

        } else {
            if (badge) badge.textContent = "FREE MEMBER";
            if (plan) plan.textContent = "Upgrade to VIP to unlock premium features.";
            if (expiry) expiry.textContent = "No active VIP membership.";
        }

    } catch (error) {
        console.error("VIP status error:", error);

        if (badge) badge.textContent = "STATUS UNAVAILABLE";
        if (plan) plan.textContent = error.message;
    }
}

// ======================================
// START PAYSTACK PAYMENT
// ======================================

async function buyVIP() {
    const button = document.getElementById("buyBtn");

    if ((!getAuthToken() && !localStorage.getItem("refresh_token"))) {
        alert("Please log in before purchasing VIP.");
        window.location.href = "login.html";
        return;
    }

    if (button) {
        button.disabled = true;
        button.textContent = "Connecting to Paystack...";
    }

    try {
        const response = await fetch(
            `${API}/api/vip/paystack/initialize`,
            {
                method: "POST",
                headers: authHeaders(),
                body: JSON.stringify({})
            }
        );

        const data = await response.json();

        if (!response.ok || data.success !== true) {
            throw new Error(data.message || "Payment initialization failed.");
        }

        if (!data.authorizationUrl) {
            throw new Error("Paystack did not return a payment link.");
        }

        const paymentUrl = new URL(data.authorizationUrl);

        if (
            paymentUrl.protocol !== "https:" ||
            !paymentUrl.hostname.endsWith("paystack.com")
        ) {
            throw new Error("Invalid Paystack payment address.");
        }

        window.location.href = paymentUrl.href;

    } catch (error) {
        console.error("VIP payment error:", error);
        alert(error.message || "Unable to start payment.");

        if (button) {
            button.disabled = false;
            button.textContent = `Upgrade to VIP - $${PREMIUM_AMOUNT} ${PREMIUM_CURRENCY}`;
        }
    }
}

// ======================================
// EXPOSE FUNCTIONS FOR HTML
// ======================================

window.loadVIP = loadVIP;
window.buyVIP = buyVIP;
