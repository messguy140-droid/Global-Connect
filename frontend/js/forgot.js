const API = "https://global-connect-api.onrender.com";

const emailInput = document.getElementById("email");

const sendBtn = document.getElementById("sendBtn");

sendBtn.onclick = async function(){

    const email = emailInput.value.trim();

    if(email===""){

        alert("Please enter your email.");

        return;

    }

    sendBtn.disabled = true;

    sendBtn.innerHTML = "⏳ Sending...";

    try{

        const res = await fetch(`${API}/api/auth/send-reset-code`,{

            method:"POST",

            headers:{
                "Content-Type":"application/json"
            },

            body:JSON.stringify({

                email

            })

        });

        const data = await res.json();

        if(data.success){

            localStorage.setItem("resetEmail",email);

            alert("Verification code sent to your email.");

            window.location.href = "verify-code.html";

        }

        else{

            alert(data.message);

        }

    }

    catch(err){

        console.log(err);

        alert("Unable to send verification code.");

    }

    sendBtn.disabled = false;

    sendBtn.innerHTML = "Send Verification Code";

};