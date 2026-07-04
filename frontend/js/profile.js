const API = "https://global-connect-api.onrender.com";

const userId = localStorage.getItem("userId");

loadProfile();

async function loadProfile(){

    try{

        const res = await fetch(`${API}/api/profile/${userId}`);

        const user = await res.json();

        profileData = user;

        // =========================
        // PROFILE PHOTO
        // =========================

        if(document.getElementById("profilePhoto")){

            document.getElementById("profilePhoto").src =
            user.profilePicture
            ? API + user.profilePicture
            : "https://ui-avatars.com/api/?name=" +
            encodeURIComponent(user.fullName);

        }

        // =========================
        // PROFILE PAGE
        // =========================

        if(document.getElementById("profileName"))
            document.getElementById("profileName").innerHTML =
            user.fullName;

        if(document.getElementById("profileEmail"))
            document.getElementById("profileEmail").innerHTML =
            user.email;

        if(document.getElementById("membership"))
            document.getElementById("membership").innerHTML =
            user.membership || "FREE";

        if(document.getElementById("verification"))
            document.getElementById("verification").innerHTML =
            user.verificationStatus || "Pending";

        if(document.getElementById("profileBio"))
            document.getElementById("profileBio").innerHTML =
            user.bio || "No bio yet.";

        if(document.getElementById("profileLooking"))
            document.getElementById("profileLooking").innerHTML =
            user.lookingFor || "Not specified";

        if(document.getElementById("profileHobbies"))
            document.getElementById("profileHobbies").innerHTML =
            user.hobbies || "Not specified";

        if(document.getElementById("profileWhatsapp"))
            document.getElementById("profileWhatsapp").innerHTML =
            user.whatsapp || "Hidden";

        // =========================
        // EDIT PROFILE PAGE
        // =========================

        if(document.getElementById("nameValue"))
            document.getElementById("nameValue").value =
            user.fullName || "";

        if(document.getElementById("ageValue"))
            document.getElementById("ageValue").value =
            user.age || "";

        if(document.getElementById("occupationValue"))
            document.getElementById("occupationValue").value =
            user.occupation || "";

        if(document.getElementById("countryValue"))
            document.getElementById("countryValue").value =
            user.country || "";

        if(document.getElementById("cityValue"))
            document.getElementById("cityValue").value =
            user.city || "";

        if(document.getElementById("bioValue"))
            document.getElementById("bioValue").value =
            user.bio || "";

        if(document.getElementById("lookingValue"))
            document.getElementById("lookingValue").value =
            user.lookingFor || "";

        if(document.getElementById("hobbiesValue"))
            document.getElementById("hobbiesValue").value =
            user.hobbies || "";

        if(document.getElementById("languagesValue"))
            document.getElementById("languagesValue").value =
            user.languages || "";

        if(document.getElementById("whatsappValue"))
            document.getElementById("whatsappValue").value =
            user.whatsapp || "";

        // Highlight Gender Button

        if(user.gender){

            document
                .querySelectorAll(".gender-btn")
                .forEach(btn=>{

                    if(btn.innerText.includes(user.gender)){

                        btn.classList.add("active");

                    }

                });

        }

    }

    catch(err){

        console.log(err);

    }

}

function logout(){

    localStorage.clear();

    window.location.href="login.html";

}

function shareApp(){

    navigator.clipboard.writeText(window.location.origin);

    alert("Platform link copied ❤️");

}

let profileData = {};

function editName(){

    const value = prompt("Enter your name", profileData.fullName);

    if(value){

        profileData.fullName = value;

        document.getElementById("nameValue").innerHTML = value + " >";

    }

}

function editAge(){

    const value = prompt("Enter age", profileData.age);

    if(value){

        profileData.age = value;

        document.getElementById("ageValue").innerHTML = value + " >";

    }

}

function editCountry(){

    const value = prompt("Country", profileData.country);

    if(value){

        profileData.country = value;

        document.getElementById("countryValue").innerHTML = value + " >";

    }

}

function editCity(){

    const value = prompt("City", profileData.city);

    if(value){

        profileData.city = value;

        document.getElementById("cityValue").innerHTML = value + " >";

    }

}

function editOccupation(){

    const value = prompt("Occupation", profileData.occupation);

    if(value){

        profileData.occupation = value;

        document.getElementById("occupationValue").innerHTML = value + " >";

    }

}

function editBio(){

    const value = prompt("Bio", profileData.bio);

    if(value){

        profileData.bio = value;

    }

}

function editLooking(){

    const value = prompt("Looking For", profileData.lookingFor);

    if(value){

        profileData.lookingFor = value;

        document.getElementById("lookingValue").innerHTML = value + " >";

    }

}

function editHobbies(){

    const value = prompt("Hobbies", profileData.hobbies);

    if(value){

        profileData.hobbies = value;

    }

}

function editWhatsapp(){

    const value = prompt("WhatsApp", profileData.whatsapp);

    if(value){

        profileData.whatsapp = value;

    }

}

async function saveProfile(){

    if(document.getElementById("nameValue"))
        profileData.fullName = document.getElementById("nameValue").value;

    if(document.getElementById("ageValue"))
        profileData.age = document.getElementById("ageValue").value;

    if(document.getElementById("countryValue"))
        profileData.country = document.getElementById("countryValue").value;

    if(document.getElementById("cityValue"))
        profileData.city = document.getElementById("cityValue").value;

    if(document.getElementById("occupationValue"))
        profileData.occupation = document.getElementById("occupationValue").value;

    if(document.getElementById("bioValue"))
        profileData.bio = document.getElementById("bioValue").value;

    if(document.getElementById("lookingValue"))
        profileData.lookingFor = document.getElementById("lookingValue").value;

    if(document.getElementById("hobbiesValue"))
        profileData.hobbies = document.getElementById("hobbiesValue").value;

    if(document.getElementById("languagesValue"))
        profileData.languages = document.getElementById("languagesValue").value;

    if(document.getElementById("whatsappValue"))
        profileData.whatsapp = document.getElementById("whatsappValue").value;

    try{

        const res = await fetch(`${API}/api/profile/${userId}`,{
            method:"PUT",
            headers:{
                "Content-Type":"application/json"
            },
            body:JSON.stringify(profileData)
        });

        const data = await res.json();

        if(data.success){

            alert("✅ Profile Updated Successfully!");

            window.location.href="profile.html";

        }else{

            alert(data.message);

        }

    }catch(err){

        console.log(err);

        alert("Unable to save profile.");

    }

}

// ===================================
// CHANGE PROFILE PHOTO
// ===================================

function choosePhoto(e){

    e.preventDefault();

    document
        .getElementById("photoInput")
        .click();

}

document
    .getElementById("photoInput")
    .addEventListener("change", uploadPhoto);

async function uploadPhoto(){

    const file =
        document
            .getElementById("photoInput")
            .files[0];

    if(!file){

        return;

    }

    const formData = new FormData();

    formData.append("photo", file);

    try{

        const res = await fetch(

            `${API}/api/profile/upload/${userId}`,

            {

                method:"POST",

                body:formData

            }

        );

        const data = await res.json();

        if(data.success){

            document
                .getElementById("profilePhoto")
                .src =
                API +
                data.photo +
                "?t=" +
                new Date().getTime();

            alert("✅ Profile photo updated successfully.");

        }

        else{

            alert(data.message);

        }

    }

    catch(err){

        console.log(err);

        alert("Unable to upload photo.");

    }

}

function viewPassport(){

window.location.href = "passport.html";

}
