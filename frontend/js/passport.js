const API = window.GC_API_BASE || "http://127.0.0.1:3001";

const COUNTRY_NAME_TO_ISO = Object.freeze({
    "kenya": "KE",
    "united states": "US",
    "united states of america": "US",
    "usa": "US",
    "united kingdom": "GB",
    "uk": "GB",
    "canada": "CA",
    "australia": "AU",
    "india": "IN",
    "nigeria": "NG",
    "south africa": "ZA",
    "uganda": "UG",
    "tanzania": "TZ",
    "rwanda": "RW",
    "ghana": "GH",
    "france": "FR",
    "germany": "DE",
    "italy": "IT",
    "spain": "ES",
    "china": "CN",
    "japan": "JP",
    "brazil": "BR",
    "mexico": "MX",
    "egypt": "EG",
    "ethiopia": "ET",
    "somalia": "SO",
    "sudan": "SD",
    "zambia": "ZM",
    "zimbabwe": "ZW",
    "malawi": "MW",
    "mozambique": "MZ",
    "senegal": "SN",
    "cameroon": "CM",
    "ivory coast": "CI",
    "morocco": "MA",
    "algeria": "DZ",
    "tunisia": "TN",
    "saudi arabia": "SA",
    "united arab emirates": "AE",
    "uae": "AE",
    "qatar": "QA",
    "turkey": "TR",
    "turkiye": "TR",
    "türkiye": "TR",
    "russia": "RU",
    "ukraine": "UA",
    "netherlands": "NL",
    "belgium": "BE",
    "switzerland": "CH",
    "sweden": "SE",
    "norway": "NO",
    "denmark": "DK",
    "new zealand": "NZ",
    "singapore": "SG",
    "south korea": "KR",
    "philippines": "PH",
    "indonesia": "ID",
    "malaysia": "MY",
    "thailand": "TH",
    "pakistan": "PK",
    "bangladesh": "BD",
    "nepal": "NP",
    "sri lanka": "LK",
    "ireland": "IE",
    "portugal": "PT",
    "poland": "PL",
    "greece": "GR",
    "argentina": "AR",
    "chile": "CL",
    "colombia": "CO",
    "peru": "PE",
    "venezuela": "VE",
    "jamaica": "JM",
    "cuba": "CU",
    "haiti": "HT",
    "dominican republic": "DO",
    "puerto rico": "PR",
    "palestine": "PS",
    "taiwan": "TW",
    "hong kong": "HK",
    "vietnam": "VN",
    "iran": "IR",
    "iraq": "IQ",
    "israel": "IL",
    "jordan": "JO",
    "lebanon": "LB",
    "kuwait": "KW",
    "oman": "OM",
    "bahrain": "BH",
    "yemen": "YE"
});

document.addEventListener("DOMContentLoaded", () => {
    const openBtn = document.getElementById("openPassportBtn");
    if (openBtn) {
        openBtn.addEventListener("click", () => {
            const cover = document.getElementById("passportCover");
            const body = document.getElementById("passportBody");
            if (cover) {
                cover.classList.add("open");
                cover.style.display = "none";
            }
            if (body) {
                body.style.display = "block";
            }
        });
    }

    loadPassport();
});

function setPassportLoading(isLoading) {
    document.body.classList.toggle("passport-is-loading", Boolean(isLoading));
    const loader = document.getElementById("passportLoading");
    if (loader) {
        loader.style.display = isLoading ? "flex" : "none";
    }
}

async function safeJson(response) {
    const raw = await response.text();
    try {
        return raw ? JSON.parse(raw) : {};
    } catch {
        return { message: raw || "Unexpected server response." };
    }
}

function getAuthToken() {
    return (
        localStorage.getItem("access_token") ||
        localStorage.getItem("token") ||
        ""
    );
}

async function loadPassport() {
    const token = getAuthToken();
    setPassportLoading(true);

    try {
        const headers = { "Accept": "application/json" };
        if (token) {
            headers["Authorization"] = `Bearer ${token}`;
        }

        const userResponse = await fetch(`${API}/api/auth/me`, {
            method: "GET",
            credentials: "include",
            headers
        });

        const userResult = await safeJson(userResponse);

        if (!userResponse.ok || !userResult.user) {
            showPassportError(
                userResult.message || "Please sign in to view your passport."
            );
            return;
        }

        const user = userResult.user;
        const fullName = user.full_name || user.fullName || "Global Connect Member";
        const country = user.country || "";
        const profilePicture = user.profile_picture || user.profilePicture || "";
        const membership = user.membership || "Free";

        const photo = document.getElementById("passportPhoto");
        if (photo) {
            photo.src = profilePicture
                ? resolveMediaUrl(profilePicture)
                : `https://ui-avatars.com/api/?name=${encodeURIComponent(fullName)}&background=0b3d91&color=fff`;
            photo.alt = `${fullName} passport photo`;
        }

        const isoCode = normalizeCountryToISO(country);
        const flag = isoCodeToFlag(isoCode);

        setText("passportName", fullName);
        setText("passportCountry", country ? `${flag} ${country}` : "Not provided");
        setText("passportVIP", membership);

        const stamps = document.getElementById("passportStamps");
        if (stamps) {
            stamps.replaceChildren();
            if (String(membership).toLowerCase() === "vip") {
                stamps.appendChild(createStampElement("VIP", "vip"));
            }
            if (country) {
                stamps.appendChild(createStampElement(`${flag} ${country}`, "international"));
            }
        }

        const profileVerified =
            String(user.verification_status || user.verificationStatus || "")
                .trim()
                .toLowerCase() === "verified";

        if (!profileVerified) {
            showPassportPending(user.passport_number || user.passportNumber || "");
            return;
        }

        const issueResponse = await fetch(`${API}/api/passport/issue`, {
            method: "POST",
            credentials: "include",
            headers
        });

        if (issueResponse.status === 403) {
            showPassportPending(user.passport_number || user.passportNumber || "");
            return;
        }

        const issueResult = await safeJson(issueResponse);

        if (!issueResponse.ok || !issueResult.success) {
            showPassportError(
                issueResult.message || "Your passport could not be issued."
            );
            return;
        }

        const passportNumber = issueResult.passportNumber || "";
        const issuedAt = issueResult.passportIssuedAt;
        const passportVerified = issueResult.passportVerified === true;

        setText("passportNumber", passportNumber || "Not issued");
        setText("passportSince", issuedAt ? formatDate(issuedAt) : "Not available");
        setText("passportVerification", passportVerified ? "Verified" : "Not verified");

        const seal = document.getElementById("verificationSeal");
        if (seal) {
            seal.style.display = passportVerified ? "block" : "none";
        }

        if (stamps && passportVerified) {
            stamps.prepend(createStampElement("Verified", "verified"));
        }

        generatePassportQR(issueResult.verificationUrl, passportNumber);
        revealPassportCover();
    } catch (error) {
        console.error("Passport loading error:", error);
        showPassportError("Could not connect to Global Connect. Please check your session and try again.");
    } finally {
        setPassportLoading(false);
    }
}

function revealPassportCover() {
    const cover = document.getElementById("passportCover");
    const notice = document.getElementById("passportUnavailable");
    const body = document.getElementById("passportBody");

    if (notice) notice.style.display = "none";
    if (cover) {
        cover.classList.remove("open");
        cover.style.display = "flex";
    }
    if (body) {
        body.style.display = "";
    }
}

function showPassportPending(existingPassportNumber = "") {
    const cover = document.getElementById("passportCover");
    const body = document.getElementById("passportBody");
    const notice = document.getElementById("passportUnavailable");
    const qr = document.getElementById("passportQR");
    const seal = document.getElementById("verificationSeal");

    if (cover) {
        cover.classList.remove("open");
        cover.style.display = "none";
    }
    if (body) {
        body.style.display = "none";
    }
    if (qr) {
        qr.removeAttribute("src");
        qr.alt = "Passport verification QR code will appear once verified.";
    }
    if (seal) {
        seal.style.display = "none";
    }

    setText("passportNumber", existingPassportNumber || "Not yet issued");
    setText("passportSince", "Pending verification");
    setText("passportVerification", "Awaiting administrator verification");

    if (notice) {
        notice.style.display = "block";
    }
}

function showPassportError(message) {
    setText("passportName", "Passport unavailable");
    setText("passportNumber", "Not available");
    setText("passportCountry", "-");
    setText("passportVerification", "Unavailable");
    setText("passportSince", "-");
    setText("passportVIP", "-");

    const cover = document.getElementById("passportCover");
    const body = document.getElementById("passportBody");
    const notice = document.getElementById("passportUnavailable");
    const seal = document.getElementById("verificationSeal");
    const qr = document.getElementById("passportQR");

    if (cover) cover.style.display = "none";
    if (body) body.style.display = "none";
    if (seal) seal.style.display = "none";
    if (qr) {
        qr.removeAttribute("src");
        qr.alt = "Passport QR code unavailable.";
    }

    if (notice) {
        notice.style.display = "block";
        const heading = notice.querySelector("h2");
        const paragraph = notice.querySelector("p");
        const status = notice.querySelector(".notice-status");
        if (heading) heading.textContent = "Passport Unavailable";
        if (paragraph) paragraph.textContent = message;
        if (status) status.textContent = "SIGN IN OR RETRY";
    }
}

function generatePassportQR(verificationUrl, passportNumber) {
    const qr = document.getElementById("passportQR");
    if (!qr) return;

    if (!verificationUrl || !passportNumber) {
        qr.removeAttribute("src");
        qr.alt = "Passport verification QR code unavailable.";
        return;
    }

    try {
        const verification = new URL(verificationUrl);
        if (!["http:", "https:"].includes(verification.protocol)) {
            throw new Error("Invalid verification URL.");
        }

        const qrUrl = new URL("https://api.qrserver.com/v1/create-qr-code/");
        qrUrl.searchParams.set("size", "220x220");
        qrUrl.searchParams.set("data", verificationUrl);

        qr.src = qrUrl.toString();
        qr.alt = `QR code for passport ${passportNumber}`;
    } catch (error) {
        console.error("Passport QR error:", error);
        qr.removeAttribute("src");
        qr.alt = "Could not generate passport QR code.";
    }
}

function resolveMediaUrl(path) {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    return API + (path.startsWith("/") ? path : "/" + path);
}

function createStampElement(label, variantClass) {
    const stamp = document.createElement("div");
    stamp.className = `stamp ${variantClass}`;
    stamp.textContent = label;
    return stamp;
}

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) {
        element.textContent = value ?? "";
    }
}

function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "Not available"
        : date.toLocaleDateString();
}

function normalizeCountryToISO(country) {
    const raw = String(country || "").trim();
    if (!raw) return "";
    const upper = raw.toUpperCase();
    if (/^[A-Z]{2}$/.test(upper)) return upper;

    const folded = raw.toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, " ")
        .trim();

    return COUNTRY_NAME_TO_ISO[folded] || "";
}

function isoCodeToFlag(isoCode) {
    const code = String(isoCode || "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return "";
    return String.fromCodePoint(
        ...[...code].map(char => 127397 + char.charCodeAt(0))
    );
}