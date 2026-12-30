
const API = window.GC_API_BASE || "";

const btn = document.getElementById("saveBtn");
const passwordInput = document.getElementById("password");
const confirmInput = document.getElementById("confirmPassword");

const recoveryToken = sessionStorage.getItem(
    "gc_recovery_access_token"
);

if (!recoveryToken) {
    btn.disabled = true;
    alert("Please verify your recovery code first.");
    window.location.replace("forgot.html");
}

btn.addEventListener("click", async () => {
    if (!recoveryToken) return;

    const password = passwordInput.value;
    const confirm = confirmInput.value;

    if (password.length < 8 || password.length > 72) {
        alert("Password must contain between 8 and 72 characters.");
        return;
    }

    if (password !== confirm) {
        alert("Passwords do not match.");
        return;
    }

    btn.disabled = true;
    btn.textContent = "Updating...";

    try {
        const response = await fetch(`${API}/api/auth/update-password`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${recoveryToken}`
            },
            body: JSON.stringify({ password })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Password update failed.");
        }

        sessionStorage.removeItem("gc_recovery_access_token");

        passwordInput.value = "";
        confirmInput.value = "";

        alert("Your password has been updated successfully!");

        window.location.replace("login.html");

    } catch (error) {
        console.error("Password update error:", error);
        alert(error.message || "Unable to update your password.");
    } finally {
        btn.disabled = false;
        btn.textContent = "Update Password";
    }
});
