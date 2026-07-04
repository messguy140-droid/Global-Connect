const API = "https://global-connect-api.onrender.com";

const params = new URLSearchParams(window.location.search);

const passport = params.get("passport");

loadPassport();

async function loadPassport(){

    try{

        const res = await fetch(`${API}/api/passport/${passport}`);

        const data = await res.json();

        if(!data.success){

            document.body.innerHTML="<h2>❌ Passport Not Found</h2>";

            return;

        }

        document.getElementById("name").innerHTML=data.fullName;

        document.getElementById("country").innerHTML=data.country;

        document.getElementById("passport").innerHTML=data.passportNumber;

        document.getElementById("vip").innerHTML=data.membership;

        document.getElementById("status").innerHTML=data.verificationStatus;

        document.getElementById("photo").src=
        data.profilePicture
        ? API+data.profilePicture
        : `https://ui-avatars.com/api/?name=${encodeURIComponent(data.fullName)}`;

    }

    catch(err){

        console.log(err);

    }

}