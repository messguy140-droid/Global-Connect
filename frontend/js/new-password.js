const API = "https://global-connect-api.onrender.com";

const btn = document.getElementById("saveBtn");

btn.onclick = async function(){

    const email = localStorage.getItem("resetEmail");

    const password = document.getElementById("password").value.trim();

    const confirm = document.getElementById("confirmPassword").value.trim();

    if(password.length < 6){

        alert("Password must be at least 6 characters.");

        return;

    }

    if(password !== confirm){

        alert("Passwords do not match.");

        return;

    }

    btn.disabled = true;

    btn.innerHTML = "⏳ Updating...";

    try{

        const res = await fetch(`${API}/api/auth/reset-password`,{

            method:"POST",

            headers:{
                "Content-Type":"application/json"
            },

            body:JSON.stringify({

                email,

                password

            })

        });

        const data = await res.json();

        if(data.success){

            localStorage.removeItem("resetEmail");

            alert("Password updated successfully!");

            window.location.href="login.html";

        }

        else{

            showToast("✅ Message sent");

        }

    }

    catch(err){

        console.log(err);

        alert("Unable to update password.");

    }

    btn.disabled = false;

    btn.innerHTML = "Update Password";

}