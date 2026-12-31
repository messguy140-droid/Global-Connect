"use strict";

const API = window.GC_API_BASE || "";

async function isVIP() {
    const token = localStorage.getItem("access_token");

    if ((!token && !localStorage.getItem("refresh_token"))) return false;

    try {
        const response = await fetch(`${API}/api/vip/status`, {
            method: "GET",
            headers: {
                "Authorization": `Bearer ${token}`,
                "Content-Type": "application/json"
            }
        });

        if (!response.ok) return false;

        const data = await response.json();
        return data.success === true && data.isVip === true;
    } catch (error) {
        console.error("VIP status check failed:", error);
        return false;
    }
}

async function requireVIP(featureName = "this feature") {
    const vip = await isVIP();

    if (!vip) {
        alert(
            `💎 ${featureName} is available only for VIP Members.\n\nUpgrade to continue.`
        );
        window.location.href = "premium.html";
        return false;
    }

    return true;
}
