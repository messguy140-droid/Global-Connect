const API = "https://global-connect-api.onrender.com";

// ======================
// REGISTER
// ======================

async function register() {

    const data = {
        fullName: document.getElementById('fullName').value,
        email: document.getElementById('email').value,
        password: document.getElementById('password').value,
        age: document.getElementById('age').value,
        gender: document.getElementById('gender').value,
        country: document.getElementById('country').value,
        whatsapp: document.getElementById('whatsapp').value,
        occupation: document.getElementById('occupation').value,
        bio: document.getElementById('bio').value
    };

    try {

        const res = await fetch(`${API}/api/auth/register`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(data)
        });

        const result = await res.json();

        if (result.success) {

            alert("Welcome to Global Connect ❤️");
            window.location.href = "login.html";

        } else {

            alert(result.message);

        }

    } catch (err) {

        console.error(err);
        alert("Server connection error.");

    }

}

// ======================
// LOGIN
// ======================

async function login() {

    const email = document.getElementById("email").value;
    const password = document.getElementById("password").value;

    try {

        const res = await fetch(`${API}/api/auth/login`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                email,
                password
            })
        });

        const result = await res.json();

        if (result.success) {

            localStorage.setItem("userId", result.user.id);
            localStorage.setItem("fullName", result.user.fullName);
            localStorage.setItem("email", result.user.email);

            window.location.href = "discover.html";

        } else {

            alert(result.message);

        }

    } catch (err) {

        console.error(err);
        alert("Login failed. Please try again.");

    }

}

// ======================
// SHOW / HIDE PASSWORD
// ======================

function togglePassword() {

    const password = document.getElementById("password");
    const eye = document.querySelector(".togglePassword");

    if (password.type === "password") {

        password.type = "text";
        eye.innerHTML = "🙈";

    } else {

        password.type = "password";
        eye.innerHTML = "👁";

    }

}