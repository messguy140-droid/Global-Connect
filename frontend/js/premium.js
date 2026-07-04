const API = "https://global-connect-api.onrender.com";

const userId = localStorage.getItem("userId");

loadVIP();

// ==========================
// LOAD VIP STATUS
// ==========================

async function loadVIP() {

    try {

        const res = await fetch(`${API}/api/vip/${userId}`);

        const data = await res.json();

        if (!data.success) return;

        const badge = document.getElementById("vipBadge");

        const plan = document.getElementById("vipPlan");

        const expiry = document.getElementById("vipExpiry");

        if (data.vip.active) {

            badge.innerHTML = "💎 VIP MEMBER";

            badge.style.background = "#FFD700";

            badge.style.color = "#111";

            plan.innerHTML = data.vip.plan;

            expiry.innerHTML =
                "Expires: " +
                new Date(data.vip.expiresAt).toLocaleDateString();

            document.getElementById("buyBtn").style.display = "none";

        } else {

            badge.innerHTML = "FREE MEMBER";

            plan.innerHTML = "Free";

            expiry.innerHTML = "";

        }

    }

    catch (err) {

        console.log(err);

    }

}

// ==========================
// BUY VIP
// ==========================

function buyVIP() {

    window.open(
        "YOUR NOVAPAY LINK",
        "_blank"
    );

}

// ==========================
// PAYMENT COMPLETE
// ==========================

async function paymentCompleted() {

    try {

        const res = await fetch(`${API}/api/vip/activate`, {

            method: "POST",

            headers: {

                "Content-Type": "application/json"

            },

            body: JSON.stringify({

                userId: userId,

                plan: "Gold"

            })

        });

        const data = await res.json();

        if (data.success) {

            alert("🎉 Welcome to Global Connect VIP!");

            location.reload();

        }

    }

    catch (err) {

        console.log(err);

    }

}

// ==========================
// BACK
// ==========================

function goBack() {

    window.location.href = "profile.html";

}