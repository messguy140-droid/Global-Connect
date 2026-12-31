const API = window.GC_API_BASE || "";

const userId = localStorage.getItem("userId");
const token = localStorage.getItem("access_token");

const ALLOWED_LOOKING_FOR = [
    "Man",
    "Woman",
    "Man to Man",
    "Woman to Woman"
];

const FALLBACK_COUNTRIES = [
    ["Afghanistan", "+93"], ["Albania", "+355"], ["Algeria", "+213"], ["Andorra", "+376"],
    ["Angola", "+244"], ["Antigua and Barbuda", "+1"], ["Argentina", "+54"], ["Armenia", "+374"],
    ["Australia", "+61"], ["Austria", "+43"], ["Azerbaijan", "+994"], ["Bahamas", "+1"],
    ["Bahrain", "+973"], ["Bangladesh", "+880"], ["Barbados", "+1"], ["Belarus", "+375"],
    ["Belgium", "+32"], ["Belize", "+501"], ["Benin", "+229"], ["Bhutan", "+975"],
    ["Bolivia", "+591"], ["Bosnia and Herzegovina", "+387"], ["Botswana", "+267"], ["Brazil", "+55"],
    ["Brunei", "+673"], ["Bulgaria", "+359"], ["Burkina Faso", "+226"], ["Burundi", "+257"],
    ["Cabo Verde", "+238"], ["Cambodia", "+855"], ["Cameroon", "+237"], ["Canada", "+1"],
    ["Central African Republic", "+236"], ["Chad", "+235"], ["Chile", "+56"], ["China", "+86"],
    ["Colombia", "+57"], ["Comoros", "+269"], ["Congo (Republic)", "+242"], ["Congo (DRC)", "+243"],
    ["Costa Rica", "+506"], ["Côte d'Ivoire", "+225"], ["Croatia", "+385"], ["Cuba", "+53"],
    ["Cyprus", "+357"], ["Czech Republic", "+420"], ["Denmark", "+45"], ["Djibouti", "+253"],
    ["Dominica", "+1"], ["Dominican Republic", "+1"], ["Ecuador", "+593"], ["Egypt", "+20"],
    ["El Salvador", "+503"], ["Equatorial Guinea", "+240"], ["Eritrea", "+291"], ["Estonia", "+372"],
    ["Eswatini", "+268"], ["Ethiopia", "+251"], ["Fiji", "+679"], ["Finland", "+358"],
    ["France", "+33"], ["Gabon", "+241"], ["Gambia", "+220"], ["Georgia", "+995"],
    ["Germany", "+49"], ["Ghana", "+233"], ["Greece", "+30"], ["Grenada", "+1"],
    ["Guatemala", "+502"], ["Guinea", "+224"], ["Guinea-Bissau", "+245"], ["Guyana", "+592"],
    ["Haiti", "+509"], ["Honduras", "+504"], ["Hungary", "+36"], ["Iceland", "+354"],
    ["India", "+91"], ["Indonesia", "+62"], ["Iran", "+98"], ["Iraq", "+964"],
    ["Ireland", "+353"], ["Israel", "+972"], ["Italy", "+39"], ["Jamaica", "+1"],
    ["Japan", "+81"], ["Jordan", "+962"], ["Kazakhstan", "+7"], ["Kenya", "+254"],
    ["Kiribati", "+686"], ["Korea (North)", "+850"], ["Korea (South)", "+82"], ["Kuwait", "+965"],
    ["Kyrgyzstan", "+996"], ["Laos", "+856"], ["Latvia", "+371"], ["Lebanon", "+961"],
    ["Lesotho", "+266"], ["Liberia", "+231"], ["Libya", "+218"], ["Liechtenstein", "+423"],
    ["Lithuania", "+370"], ["Luxembourg", "+352"], ["Madagascar", "+261"], ["Malawi", "+265"],
    ["Malaysia", "+60"], ["Maldives", "+960"], ["Mali", "+223"], ["Malta", "+356"],
    ["Marshall Islands", "+692"], ["Mauritania", "+222"], ["Mauritius", "+230"], ["Mexico", "+52"],
    ["Micronesia", "+691"], ["Moldova", "+373"], ["Monaco", "+377"], ["Mongolia", "+976"],
    ["Montenegro", "+382"], ["Morocco", "+212"], ["Mozambique", "+258"], ["Myanmar", "+95"],
    ["Namibia", "+264"], ["Nauru", "+674"], ["Nepal", "+977"], ["Netherlands", "+31"],
    ["New Zealand", "+64"], ["Nicaragua", "+505"], ["Niger", "+227"], ["Nigeria", "+234"],
    ["North Macedonia", "+389"], ["Norway", "+47"], ["Oman", "+968"], ["Pakistan", "+92"],
    ["Palau", "+680"], ["Palestine", "+970"], ["Panama", "+507"], ["Papua New Guinea", "+675"],
    ["Paraguay", "+595"], ["Peru", "+51"], ["Philippines", "+63"], ["Poland", "+48"],
    ["Portugal", "+351"], ["Qatar", "+974"], ["Romania", "+40"], ["Russia", "+7"],
    ["Rwanda", "+250"], ["Saint Kitts and Nevis", "+1"], ["Saint Lucia", "+1"],
    ["Saint Vincent and the Grenadines", "+1"], ["Samoa", "+685"], ["San Marino", "+378"],
    ["São Tomé and Príncipe", "+239"], ["Saudi Arabia", "+966"], ["Senegal", "+221"],
    ["Serbia", "+381"], ["Seychelles", "+248"], ["Sierra Leone", "+232"], ["Singapore", "+65"],
    ["Slovakia", "+421"], ["Slovenia", "+386"], ["Solomon Islands", "+677"], ["Somalia", "+252"],
    ["South Africa", "+27"], ["South Sudan", "+211"], ["Spain", "+34"], ["Sri Lanka", "+94"],
    ["Sudan", "+249"], ["Suriname", "+597"], ["Sweden", "+46"], ["Switzerland", "+41"],
    ["Syria", "+963"], ["Taiwan", "+886"], ["Tajikistan", "+992"], ["Tanzania", "+255"],
    ["Thailand", "+66"], ["Timor-Leste", "+670"], ["Togo", "+228"], ["Tonga", "+676"],
    ["Trinidad and Tobago", "+1"], ["Tunisia", "+216"], ["Turkey", "+90"], ["Turkmenistan", "+993"],
    ["Tuvalu", "+688"], ["Uganda", "+256"], ["Ukraine", "+380"], ["United Arab Emirates", "+971"],
    ["United Kingdom", "+44"], ["United States", "+1"], ["Uruguay", "+598"], ["Uzbekistan", "+998"],
    ["Vanuatu", "+678"], ["Vatican City", "+379"], ["Venezuela", "+58"], ["Vietnam", "+84"],
    ["Yemen", "+967"], ["Zambia", "+260"], ["Zimbabwe", "+263"]
];

let profileData = {};
let memberPhotos = [];

loadProfile();

// ===================================
// HELPERS
// ===================================

function setValue(id, value) {
    const element = document.getElementById(id);
    if (element) element.value = value ?? "";
}

function getValue(id) {
    const element = document.getElementById(id);
    return element ? element.value.trim() : "";
}

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value ?? "";
}

function normalizeCountryName(value) {
    return String(value || "")
        .replace(/\s*\([^)]*\)\s*$/, "")
        .trim();
}


// ===================================
// COUNTRY AND WHATSAPP
// ===================================

// Load the shared country list if it is not already available, with a fallback list.
async function ensureCountriesLoaded() {
    if (
        Array.isArray(window.GC_COUNTRIES) &&
        window.GC_COUNTRIES.length > 0
    ) {
        return window.GC_COUNTRIES;
    }

    try {
        await new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-gc-countries="1"]');
            if (existing) {
                if (Array.isArray(window.GC_COUNTRIES) && window.GC_COUNTRIES.length > 0) {
                    resolve(window.GC_COUNTRIES);
                    return;
                }
                existing.addEventListener("load", () => resolve(window.GC_COUNTRIES), { once: true });
                existing.addEventListener("error", reject, { once: true });
                return;
            }

            const script = document.createElement("script");
            script.src = "./js/countries.js";
            script.dataset.gcCountries = "1";

            script.onload = () => {
                if (Array.isArray(window.GC_COUNTRIES) && window.GC_COUNTRIES.length > 0) {
                    resolve(window.GC_COUNTRIES);
                } else {
                    reject(new Error("Country list was not exported."));
                }
            };

            script.onerror = () => {
                reject(new Error("Could not load js/countries.js"));
            };

            document.head.appendChild(script);
        });
    } catch (error) {
        console.warn("Using fallback country list:", error);
    }

    if (!Array.isArray(window.GC_COUNTRIES) || window.GC_COUNTRIES.length === 0) {
        window.GC_COUNTRIES = FALLBACK_COUNTRIES;
    }

    return window.GC_COUNTRIES;
}

function populateEditCountries(savedCountry = "") {
    const select = document.getElementById("countryValue");

    if (!select) {
        console.error("Country dropdown #countryValue was not found.");
        return;
    }

    const countries = (Array.isArray(window.GC_COUNTRIES) && window.GC_COUNTRIES.length > 0)
        ? window.GC_COUNTRIES
        : FALLBACK_COUNTRIES;

    select.innerHTML = "";

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select your country";
    select.appendChild(placeholder);

    countries.forEach(([name, code]) => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = `${name} (${code})`;
        option.dataset.code = code;
        select.appendChild(option);
    });

    const cleanSaved = normalizeCountryName(savedCountry);
    const matched = countries.find(
        ([name]) => name.toLowerCase() === cleanSaved.toLowerCase()
    );
    const resolvedCountry = matched ? matched[0] : cleanSaved;

    if (
        resolvedCountry &&
        !countries.some(([name]) => name === resolvedCountry)
    ) {
        const option = document.createElement("option");
        option.value = resolvedCountry;
        option.textContent = resolvedCountry;
        select.appendChild(option);
    }

    select.value = resolvedCountry || "";

    syncEditDialCode();

    console.log("Countries populated:", countries.length);
}

function getEditDialCode() {
    const select = document.getElementById("countryValue");
    const option = select?.options[select.selectedIndex];

    return option?.dataset.code || "";
}

function syncEditDialCode() {
    const dialCode = document.getElementById("editDialCode");
    const whatsapp = document.getElementById("whatsappValue");

    const code = getEditDialCode();

    if (dialCode) {
        dialCode.textContent = code || "+";
    }

    if (whatsapp) {
        whatsapp.placeholder = "Phone number";
    }
}

function displayNationalWhatsApp(fullNumber, country) {
    const number = String(fullNumber || "").trim();

    if (!number) return "";

    const countries = window.GC_COUNTRIES || FALLBACK_COUNTRIES;
    const cleanCountry = normalizeCountryName(country).toLowerCase();
    const selectedCountry = countries.find(
        item => item[0].toLowerCase() === cleanCountry
    );

    if (!selectedCountry) return number;

    const dialCode = selectedCountry[1];
    const codeDigits = dialCode.replace(/\D/g, "");
    const digits = number.replace(/\D/g, "");

    if (number.startsWith("+") && digits.startsWith(codeDigits)) {
        return digits.slice(codeDigits.length);
    }

    return number;
}

function buildEditWhatsAppNumber() {
    const raw = getValue("whatsappValue");

    if (!raw) return "";

    const digits = raw.replace(/\D/g, "");

    if (!digits) return "";

    if (raw.startsWith("+")) {
        return "+" + digits;
    }

    const dialCode = getEditDialCode();

    if (!dialCode) {
        return "+" + digits;
    }

    const codeDigits = dialCode.replace(/\D/g, "");

    if (digits.startsWith(codeDigits)) {
        return "+" + digits;
    }

    return dialCode + digits.replace(/^0+/, "");
}

// Populate countries immediately, without waiting for the profile API.
document.addEventListener("DOMContentLoaded", async () => {
    try {
        await ensureCountriesLoaded();
        populateEditCountries(profileData.country || "");
    } catch (error) {
        console.error("Country dropdown error:", error);
    }
});

document.getElementById("countryValue")?.addEventListener(
    "change",
    syncEditDialCode
);


// ===================================
// LOAD PROFILE
// ===================================

async function loadProfile() {
    try {
        if ((!token && !localStorage.getItem("refresh_token")) || !userId) {
            window.location.href = "login.html";
            return;
        }

        try {
            await ensureCountriesLoaded();
            populateEditCountries();
        } catch (error) {
            console.error("Country dropdown error:", error);
        }

        const res = await fetch(`${API}/api/auth/me`, {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        const result = await res.json();

        if (!res.ok || !result.success || !result.user) {
            throw new Error(result.message || "Could not load profile.");
        }

        const user = result.user;

        profileData = {
            id: user.id,
            fullName: user.full_name || "",
            email: user.email || "",
            age: user.age ?? "",
            gender: user.gender || "",
            country: user.country || "",
            whatsapp: user.whatsapp || "",
            occupation: user.occupation || "",
            bio: user.bio || "",
            lookingFor: user.looking_for || "",
            hobbies: user.interests || "",
            profilePicture: user.profile_picture || "",
            membership: user.membership || "FREE",
            verificationStatus: user.verification_status || "Pending",
            passportVerified: user.passport_verified || false
        };

        // Main profile image.
        const photo = document.getElementById("profilePhoto");

        if (photo) {
            photo.src = profileData.profilePicture ||
                "https://ui-avatars.com/api/?name=" +
                encodeURIComponent(profileData.fullName || "Member");
        }

        // Profile information.
        setText("profileName", profileData.fullName);
        setText("profileEmail", profileData.email);
        setText("membership", profileData.membership);
        setText("verification", profileData.verificationStatus);
        setText("profileBio", profileData.bio || "No bio yet.");
        setText("profileLooking", profileData.lookingFor || "Not specified");
        setText("profileHobbies", profileData.hobbies || "Not specified");
        setText("profileWhatsapp", profileData.whatsapp || "Hidden");

        // Edit Profile fields.
        setValue("nameValue", profileData.fullName);
        setValue("emailValue", profileData.email);
        setValue("ageValue", profileData.age);
        setValue("occupationValue", profileData.occupation);
        setValue("bioValue", profileData.bio);
        setValue("lookingValue", profileData.lookingFor);
        setValue("hobbiesValue", profileData.hobbies);

        // Country dropdown must be populated before selecting saved country.
        populateEditCountries(profileData.country);

        // Display the saved WhatsApp number without repeating the dial code.
        setValue(
            "whatsappValue",
            displayNationalWhatsApp(profileData.whatsapp, profileData.country)
        );

        // Email is never editable.
        const emailInput = document.getElementById("emailValue");
        if (emailInput) {
            emailInput.readOnly = true;
        }

        // Gender selector.
        document.querySelectorAll('input[name="gender"]').forEach(input => {
            input.checked = input.value === profileData.gender;
        });

        await loadProfilePhotos();

    } catch (err) {
        console.error("Profile loading error:", err);
        alert("Unable to load your profile. Please try again.");
    }
}

// ===================================
// PROFILE PHOTO GALLERY
// ===================================

async function loadProfilePhotos() {
    const gallery = document.getElementById("editPhotoGallery");
    const count = document.getElementById("editPhotoCount");

    if (!gallery || !userId || (!token && !localStorage.getItem("refresh_token"))) return;

    gallery.textContent = "Loading photos...";

    try {
        const res = await fetch(
            `${API}/api/profile/photos/${encodeURIComponent(userId)}`,
            {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        );

        const result = await res.json();

        if (!res.ok || !result.success) {
            throw new Error(result.message || "Could not load photos.");
        }

        memberPhotos = Array.isArray(result.photos)
            ? result.photos
            : [];

        renderProfilePhotos();

    } catch (error) {
        console.error("Gallery loading error:", error);
        gallery.textContent = "Unable to load your photos. Please refresh.";

        if (count) count.textContent = "0 photos";
    }
}

function renderProfilePhotos() {
    const gallery = document.getElementById("editPhotoGallery");
    const count = document.getElementById("editPhotoCount");

    if (!gallery) return;

    gallery.innerHTML = "";

    const primaryUrl = profileData.profilePicture;
    const photos = [...memberPhotos];

    // Include a legacy primary photo if it is not in the gallery.
    if (
        primaryUrl &&
        !photos.some(photo => photo.image_url === primaryUrl)
    ) {
        photos.unshift({
            id: null,
            image_url: primaryUrl,
            legacyPrimary: true
        });
    }

    if (count) {
        count.textContent =
            `${photos.length} ${photos.length === 1 ? "photo" : "photos"}`;
    }

    if (!photos.length) {
        const empty = document.createElement("p");
        empty.className = "edit-gallery-empty";
        empty.textContent = "You haven't uploaded any gallery photos yet.";
        gallery.appendChild(empty);
        return;
    }

    photos.forEach(photo => {
        const isPrimary = photo.image_url === primaryUrl;

        const item = document.createElement("div");
        item.className = "edit-gallery-item";

        const image = document.createElement("img");
        image.src = photo.public_url || photo.image_url;
        image.alt = "Your profile gallery photo";
        image.loading = "lazy";

        item.appendChild(image);

        const actions = document.createElement("div");
        actions.className = "edit-gallery-actions";

        if (isPrimary) {
            const primaryLabel = document.createElement("button");
            primaryLabel.type = "button";
            primaryLabel.className = "primary-photo";
            primaryLabel.textContent = "Main Photo";
            primaryLabel.disabled = true;
            actions.appendChild(primaryLabel);

        } else if (photo.id) {
            const primaryButton = document.createElement("button");
            primaryButton.type = "button";
            primaryButton.className = "primary-photo";
            primaryButton.textContent = "Set as Main";
            primaryButton.addEventListener("click", () => {
                setPrimaryPhoto(photo.id);
            });
            actions.appendChild(primaryButton);
        }

        if (photo.id) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.className = "delete-photo";
            deleteButton.textContent = "Delete";
            deleteButton.addEventListener("click", () => {
                deleteProfilePhoto(photo.id);
            });
            actions.appendChild(deleteButton);
        }

        item.appendChild(actions);
        gallery.appendChild(item);
    });
}

// ===================================
// PHOTO UPLOAD
// ===================================

const photoInput = document.getElementById("photoInput");
const galleryPhotoInput = document.getElementById("galleryPhotoInput");
const addGalleryPhotoBtn = document.getElementById("addGalleryPhotoBtn");

function choosePhoto(event) {
    if (event) event.preventDefault();
    photoInput?.click();
}

if (photoInput) {
    photoInput.addEventListener("change", () => uploadPhoto(photoInput));
}

if (galleryPhotoInput) {
    galleryPhotoInput.addEventListener("change", () => {
        uploadPhoto(galleryPhotoInput);
    });
}

if (addGalleryPhotoBtn) {
    addGalleryPhotoBtn.addEventListener("click", () => {
        galleryPhotoInput?.click();
    });
}

async function uploadPhoto(input) {
    const file = input?.files?.[0];

    if (!file) return;

    const currentPhotoCount = memberPhotos.length;

    if (currentPhotoCount >= 6) {
        alert("You can upload a maximum of 6 profile photos.");
        input.value = "";
        return;
    }

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/gif"
    ];

    if (!allowedTypes.includes(file.type)) {
        alert("Please select a JPEG, PNG, WebP or GIF image.");
        input.value = "";
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        alert("Your photo must be smaller than 5 MB.");
        input.value = "";
        return;
    }

    try {
        const formData = new FormData();
        formData.append("image", file);

        const res = await fetch(`${API}/api/profile/photos`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: formData
        });

        const result = await res.json();

        if (!res.ok || !result.success) {
            throw new Error(result.message || "Photo upload failed.");
        }

        if (result.photo?.image_url && !profileData.profilePicture) {
            profileData.profilePicture = result.photo.image_url;
        }

        const mainPhoto = document.getElementById("profilePhoto");

        if (mainPhoto && profileData.profilePicture) {
            mainPhoto.src = profileData.profilePicture;
        }

        alert("Photo uploaded successfully.");
        await loadProfilePhotos();

    } catch (error) {
        console.error("Photo upload error:", error);
        alert(error.message || "Unable to upload your photo.");

    } finally {
        input.value = "";
    }
}

// ===================================
// SET MAIN PROFILE PHOTO
// ===================================

async function setPrimaryPhoto(photoId) {
    if (!confirm("Set this photo as your main profile picture?")) {
        return;
    }

    try {
        const res = await fetch(
            `${API}/api/profile/photos/${encodeURIComponent(photoId)}/primary`,
            {
                method: "PUT",
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        );

        const result = await res.json();

        if (!res.ok || !result.success) {
            throw new Error(result.message || "Could not update main photo.");
        }

        profileData.profilePicture = result.profilePicture;

        const mainPhoto = document.getElementById("profilePhoto");

        if (mainPhoto) {
            mainPhoto.src = profileData.profilePicture;
        }

        alert("Main profile photo updated.");
        await loadProfilePhotos();

    } catch (error) {
        console.error("Set primary photo error:", error);
        alert(error.message || "Unable to update main photo.");
    }
}

// ===================================
// DELETE GALLERY PHOTO
// ===================================

async function deleteProfilePhoto(photoId) {
    if (!confirm("Are you sure you want to delete this photo?")) {
        return;
    }

    try {
        const res = await fetch(
            `${API}/api/profile/photos/${encodeURIComponent(photoId)}`,
            {
                method: "DELETE",
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        );

        const result = await res.json();

        if (!res.ok || !result.success) {
            throw new Error(result.message || "Could not delete photo.");
        }

        await loadProfile();
        alert("Photo deleted successfully.");

    } catch (error) {
        console.error("Delete photo error:", error);
        alert(error.message || "Unable to delete photo.");
    }
}

// ===================================
// LOGOUT
// ===================================

function logout() {
    localStorage.clear();
    window.location.href = "login.html";
}

// ===================================
// SHARE APP
// ===================================

function shareApp() {
    navigator.clipboard.writeText(window.location.origin)
        .then(() => alert("Platform link copied."))
        .catch(() => alert("Unable to copy the platform link."));
}

// ===================================
// EDIT PROFILE FIELDS
// ===================================

function editName() {
    const value = prompt("Enter your name", profileData.fullName);
    if (value !== null) profileData.fullName = value.trim();
}

function editAge() {
    const value = prompt("Enter age", profileData.age);
    if (value !== null) profileData.age = value.trim();
}

function editCountry() {
    alert("Please change your country using the country dropdown.");
}

function editCity() {
    alert("City is not yet available in the Supabase profile database.");
}

function editOccupation() {
    const value = prompt("Occupation", profileData.occupation);
    if (value !== null) profileData.occupation = value.trim();
}

function editBio() {
    const value = prompt("Bio", profileData.bio);
    if (value !== null) profileData.bio = value.trim();
}

function editLooking() {
    const value = prompt("Looking For", profileData.lookingFor);
    if (value !== null) profileData.lookingFor = value.trim();
}

function editHobbies() {
    const value = prompt("Interests", profileData.hobbies);
    if (value !== null) profileData.hobbies = value.trim();
}

function editWhatsapp() {
    alert("Please edit your WhatsApp number in the WhatsApp field.");
}

// ===================================
// SAVE PROFILE
// ===================================

async function saveProfile() {
    const btn = document.getElementById("saveBtn");

    if (!btn) return;

    const ageValue = getValue("ageValue");
    const age = ageValue === "" ? null : Number(ageValue);

    const genderInput = document.querySelector(
        'input[name="gender"]:checked'
    );

    const lookingFor = getValue("lookingValue");

    if (age !== null && (!Number.isInteger(age) || age < 18 || age > 120)) {
        alert("Age must be a whole number between 18 and 120.");
        return;
    }

    if (!genderInput) {
        alert("Please select your gender.");
        return;
    }

    if (lookingFor && !ALLOWED_LOOKING_FOR.includes(lookingFor)) {
        alert("Please select a valid Looking For option.");
        return;
    }

    const updates = {
        fullName: getValue("nameValue"),
        age,
        gender: genderInput.value,
        country: getValue("countryValue"),
        occupation: getValue("occupationValue"),
        bio: getValue("bioValue"),
        lookingFor,
        interests: getValue("hobbiesValue"),
        whatsapp: buildEditWhatsAppNumber()
    };

    if (!updates.fullName) {
        alert("Please enter your full name.");
        return;
    }

    if (!updates.country) {
        alert("Please select your country.");
        return;
    }

    if (!updates.whatsapp) {
        alert("Please enter your WhatsApp number.");
        return;
    }

    try {
        btn.disabled = true;
        btn.textContent = "SAVING...";

        const res = await fetch(`${API}/api/profile`, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify(updates)
        });

        const result = await res.json();

        if (!res.ok || !result.success) {
            throw new Error(result.message || "Profile update failed.");
        }

        alert("Your profile has been updated successfully.");
        await loadProfile();

    } catch (error) {
        console.error("Profile update error:", error);
        alert(error.message || "Unable to save your profile.");

    } finally {
        btn.disabled = false;
        btn.textContent = "💾 SAVE CHANGES";
    }
}

// ===================================
// PASSPORT
// ===================================

function viewPassport() {
    window.location.href = "passport.html";
}
