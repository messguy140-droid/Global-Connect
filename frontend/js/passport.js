const API = "https://global-connect-api.onrender.com";

const userId = localStorage.getItem("userId");

loadPassport();

async function loadPassport() {
    try {
        const res = await fetch(`${API}/api/profile/${userId}`);
        const user = await res.json();

        const photo = user.profilePicture
            ? API + user.profilePicture
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName)}&background=0b3d91&color=fff`;

        document.getElementById("passportPhoto").src = photo;

        document.getElementById("passportName").innerHTML =
            user.fullName;

        const flags = {
            "Kenya": "🇰🇪",
            "Uganda": "🇺🇬",
            "Tanzania": "🇹🇿",
            "Rwanda": "🇷🇼",
            "Burundi": "🇧🇮",
            "South Sudan": "🇸🇸",
            "Ethiopia": "🇪🇹",
            "Somalia": "🇸🇴",
            "Nigeria": "🇳🇬",
            "Ghana": "🇬🇭",
            "South Africa": "🇿🇦",
            "United States": "🇺🇸",
            "USA": "🇺🇸",
            "United Kingdom": "🇬🇧",
            "UK": "🇬🇧",
            "Canada": "🇨🇦",
            "Australia": "🇦🇺",
            "Germany": "🇩🇪",
            "France": "🇫🇷",
            "Italy": "🇮🇹",
            "Spain": "🇪🇸",
            "Japan": "🇯🇵",
            "China": "🇨🇳",
            "India": "🇮🇳"
        };

        const flag = flags[user.country] || "🌍";

        document.getElementById("passportCountry").innerHTML =
            `${flag} ${user.country}`;

        document.getElementById("passportVerification").innerHTML =
            user.verificationStatus;

        // Hide seal if not verified
        if (user.verificationStatus !== "Verified") {
            document.getElementById("verificationSeal").style.display = "none";
        }

        document.getElementById("passportVIP").innerHTML =
            user.vip && user.vip.active
            ? user.vip.plan
            : "Free";

        // Passport Logic
        if (!user.passportNumber) {
            const pass = await fetch(`${API}/api/passport/generate`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    userId
                })
            });
            const passport = await pass.json();
            document.getElementById("passportNumber").innerHTML =
                passport.passportNumber;
        } else {
            document.getElementById("passportNumber").innerHTML =
                user.passportNumber;
        }

        // Passport Stamps Logic
        const stamps = [];
        if (user.verificationStatus === "Verified") {
            stamps.push('<div class="stamp verified">✅ Verified</div>');
        }
        if (user.vip && user.vip.active) {
            stamps.push('<div class="stamp vip">💎 VIP</div>');
        }
        if (user.country) {
            stamps.push('<div class="stamp international">🌍 ' + user.country + '</div>');
        }
        document.getElementById("passportStamps").innerHTML = stamps.join("");

        // QR Code Logic
        const passportNo = document.getElementById("passportNumber").innerHTML;
        document.getElementById("passportQR").src =
            "https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=" +
            encodeURIComponent(
                "http://192.168.1.138:5500/frontend/passport-verify.html?passport=" +
                passportNo
            );

        const joined =
            new Date(user._id.getTimestamp?.() || Date.now());

        document.getElementById("passportSince").innerHTML =
            joined.toLocaleDateString();

    } catch (err) {
        console.log(err);
    }
}

document
.getElementById("openPassportBtn")
.onclick = function(){

document
.getElementById("passportCover")
.classList.add("open");

};