const API = "https://global-connect-api.onrender.com";

const verifyBtn = document.getElementById("verifyBtn");

const codeInput = document.getElementById("code");

verifyBtn.onclick = async function(){

    const code = codeInput.value.trim();

    const email = localStorage.getItem("resetEmail");

    if(code.length !== 6){

        alert("Please enter the 6-digit code.");

        return;

    }

    verifyBtn.disabled = true;

    verifyBtn.innerHTML = "⏳ Verifying...";

    try{

        const res = await fetch(`${API}/api/auth/verify-reset-code`,{

            method:"POST",

            headers:{
                "Content-Type":"application/json"
            },

            body:JSON.stringify({

                email,

                code

            })

        });

        const data = await res.json();

        if(data.success){

            window.location.href="new-password.html";

        }

        else{

            showToast("✅ Message sent");

        }

    }

    catch(err){

        console.log(err);

        alert("Verification failed.");

    }

    verifyBtn.disabled=false;

    verifyBtn.innerHTML="Verify Code";

}