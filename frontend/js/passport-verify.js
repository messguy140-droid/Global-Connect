const API = window.GC_API_BASE || "http://127.0.0.1:3001";

document.addEventListener("DOMContentLoaded", () => {
    bindLookupForm();
    loadPassport();
});

function getAuthToken() {
    return (
        localStorage.getItem("access_token") ||
        localStorage.getItem("token") ||
        ""
    );
}

async function safeJson(response) {
    const raw = await response.text();
    try {
        return raw ? JSON.parse(raw) : {};
    } catch {
        return { message: raw || "Unexpected server response." };
    }
}

function bindLookupForm() {
    const form = document.getElementById("verifyLookupForm");
    if (!form) return;

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const input = document.getElementById("passportInput");
        const value = (input?.value || "").trim().toUpperCase();
        if (!value) return;

        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set("passport", value);
        window.history.replaceState({}, "", nextUrl.toString());
        loadPassport(value);
    });
}

async function loadPassport(overridePassportNumber = "") {
    const loading = document.getElementById("passportLoading");
    const content = document.getElementById("passportContent");

    if (loading) loading.hidden = false;
    if (content) content.hidden = true;

    const params = new URLSearchParams(window.location.search);
    let passportNumber = (overridePassportNumber || params.get("passport") || "").trim().toUpperCase();

    const token = getAuthToken();
    const authHeaders = { "Accept": "application/json" };
    if (token) {
        authHeaders["Authorization"] = `Bearer ${token}`;
    }

    // If opened from inside the account without ?passport=, check the signed-in user's passport first.
    if (!passportNumber && token) {
        try {
            const meRes = await fetch(`${API}/api/auth/me`, {
                method: "GET",
                credentials: "include",
                headers: authHeaders
            });
            const meData = await safeJson(meRes);
            const ownNumber = meData?.user?.passport_number || meData?.user?.passportNumber || "";

            if (ownNumber) {
                passportNumber = String(ownNumber).trim().toUpperCase();
            } else if (meRes.ok && meData?.user) {
                showError(
                    "PENDING VERIFICATION",
                    "Your account does not have an issued passport yet. Once an administrator verifies your profile, your passport number will appear here.",
                    "pending"
                );
                return;
            }
        } catch {
            // Fall through to manual lookup prompt.
        }
    }

    const input = document.getElementById("passportInput");
    if (input && passportNumber) {
        input.value = passportNumber;
    }

    if (!passportNumber || ["NULL", "UNDEFINED"].includes(passportNumber)) {
        showError(
            "ENTER PASSPORT NUMBER",
            "Enter a Global Connect passport number (e.g. GC-XXXXXXXXXXXX) below to verify it.",
            "pending"
        );
        return;
    }

    try {
        const response = await fetch(
            `${API}/api/passport/${encodeURIComponent(passportNumber)}`,
            {
                method: "GET",
                headers: { "Accept": "application/json" }
            }
        );

        const data = await safeJson(response);

        if (!response.ok || !data.success) {
            showError(
                response.status === 404 ? "PASSPORT NOT FOUND" : "VERIFICATION FAILED",
                data.message || "This passport could not be verified.",
                "invalid"
            );
            return;
        }

        setText("name", data.fullName || "Unknown Member");
        setText("country", data.country || "Not provided");
        setText("passportNumber", data.passportNumber || passportNumber);
        setText("vip", data.membership || "Free");
        setText(
            "issuedAt",
            data.passportIssuedAt ? formatDate(data.passportIssuedAt) : "Not available"
        );

        const isVerified =
            data.passportVerified === true ||
            (
                data.passportVerified === undefined &&
                String(data.verificationStatus || "").toLowerCase() === "verified"
            );

        setStatus(
            isVerified ? "VERIFIED" : "NOT VERIFIED",
            isVerified ? "verified" : "invalid"
        );

        const photo = document.getElementById("photo");
        if (photo) {
            if (data.profilePicture) {
                photo.src = resolveMediaUrl(data.profilePicture);
                photo.hidden = false;
            } else {
                photo.removeAttribute("src");
                photo.hidden = true;
            }
            photo.alt = `${data.fullName || "Member"} passport photo`;
        }

        if (loading) loading.hidden = true;
        if (content) content.hidden = false;
    } catch (error) {
        console.error("Passport verification error:", error);
        showError(
            "VERIFICATION UNAVAILABLE",
            "We could not contact the verification server. Please try again later.",
            "invalid"
        );
    }
}

function resolveMediaUrl(path) {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    return API + (path.startsWith("/") ? path : "/" + path);
}

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value ?? "";
}

function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Not available" : date.toLocaleDateString();
}

function setStatus(message, state) {
    const status = document.getElementById("status");
    const result = document.getElementById("verificationResult");
    if (status) status.textContent = message;
    if (result) {
        result.classList.remove("verified", "pending", "invalid");
        result.classList.add(state);
    }
}

function showError(title, message, state = "invalid") {
    const loading = document.getElementById("passportLoading");
    const content = document.getElementById("passportContent");

    if (loading) loading.hidden = true;
    if (content) content.hidden = false;

    setText("name", title);
    setText("passportNumber", "-");
    setText("country", "-");
    setText("vip", "-");
    setText("issuedAt", "-");

    const photo = document.getElementById("photo");
    if (photo) {
        photo.hidden = true;
        photo.removeAttribute("src");
    }

    setStatus(title, state);

    const securityNote = document.querySelector(".security-note");
    if (securityNote) securityNote.textContent = message;
}