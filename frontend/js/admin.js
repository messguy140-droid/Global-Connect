const API = "https://global-connect-api.onrender.com";

// ======================================
// TAB SWITCHING
// ======================================

function showAdminTab(tab){

    document
        .querySelectorAll(".admin-page")
        .forEach(page=>{

            page.style.display="none";

        });

    document
        .querySelectorAll(".admin-tab")
        .forEach(btn=>{

            btn.classList.remove("active");

        });

    document
        .getElementById(tab+"Tab")
        .style.display="block";

    event.target.classList.add("active");

    if(tab==="users"){

        loadUsers();

    }

    if(tab==="matches"){

        loadRequests();

    }

    if(tab==="posts"){

        loadPosts();

    }

    if(tab==="events"){

        loadEvents();

    }

    if(tab==="vip"){

        loadPremiumRequests();

    }

}

// ======================================
// LOADING
// ======================================

function showLoading(){

    document
        .getElementById("adminLoading")
        .style.display="flex";

}

function hideLoading(){

    document
        .getElementById("adminLoading")
        .style.display="none";

}

// ======================================
// TOAST
// ======================================

function toast(message){

    const box=document.getElementById("toast");

    box.innerHTML=message;

    box.style.display="block";

    setTimeout(()=>{

        box.style.display="none";

    },3000);

}

// ======================================
// IMAGE VIEWER
// ======================================

function openImage(src){

    document
        .getElementById("viewerImage")
        .src=src;

    document
        .getElementById("imageViewer")
        .style.display="flex";

}

function closeImageViewer(){

    document
        .getElementById("imageViewer")
        .style.display="none";

}

// ======================================
// DELETE MODAL
// ======================================

function closeDeleteModal(){

    document
        .getElementById("deleteModal")
        .style.display="none";

}

// ======================================
// REFRESH BUTTON
// ======================================

document

.getElementById("refreshBtn")

.onclick=function(){

    location.reload();

};

// ======================================
// USERS
// ======================================

async function loadUsers(){

    showLoading();

    try{

        const res = await fetch(

            `${API}/api/admin/users`

        );

        const users = await res.json();

        const container =

        document.getElementById("usersContainer");

        hideLoading();

        if(users.length===0){

            container.innerHTML=

            "<h3>No users found.</h3>";

            return;

        }

        container.innerHTML = users.map(user=>`

        <div class="admin-card">

            <img
            src="${
                user.profilePicture
                ? API+user.profilePicture
                : 'https://ui-avatars.com/api/?name='+
                encodeURIComponent(user.fullName)
            }">

            <h3>

                ${user.fullName}

            </h3>

            <p>

                📧 ${user.email||"No email"}

            </p>

            <p>

                🌍 ${user.country||"Unknown"}

            </p>

            <div class="admin-badges">

                <span class="badge vip">

                    ${user.membership||"Free"}

                </span>

                <span class="badge verified">

                    ${user.verificationStatus||"Pending"}

                </span>

            </div>

            <div class="card-actions">

                <button

                class="verify-btn"

                onclick="updateUser('${user._id}','verify')">

                ✔ Verify

                </button>

                <button

                class="vip-btn"

                onclick="updateUser('${user._id}','premium')">

                💎 VIP

                </button>

                <button

                class="ban-btn"

                onclick="updateUser('${user._id}','ban')">

                🚫 Ban

                </button>

                <button

                class="delete-btn"

                onclick="deleteUser('${user._id}')">

                🗑 Delete

                </button>

            </div>

        </div>

        `).join("");

    }

    catch(err){

        hideLoading();

        console.log(err);

    }

}

// ======================================
// UPDATE USER
// ======================================

async function updateUser(id,action){

    const endpoint =

    action==="verify"

    ? "verify"

    : action==="premium"

    ? "premium"

    : "ban";

    await fetch(

        `${API}/api/admin/${endpoint}/${id}`,

        {

            method:"PUT"

        }

    );

    toast("User Updated");

    loadUsers();

}

// ======================================
// DELETE USER
// ======================================

async function deleteUser(id){

    if(

        !confirm(

        "Delete this user permanently?"

        )

    ) return;

    await fetch(

        `${API}/api/admin/user/${id}`,

        {

            method:"DELETE"

        }

    );

    toast("User Deleted");

    loadUsers();

}

// ======================================
// MATCH REQUESTS
// ======================================

async function loadRequests(){

    showLoading();

    try{

        const res = await fetch(

            `${API}/api/admin/match-requests`

        );

        const matches = await res.json();

        const container = document.getElementById("matchesContainer");

        hideLoading();

        if(matches.length===0){

            container.innerHTML="<h3>No pending match requests.</h3>";

            return;

        }

        container.innerHTML = matches.map(match=>`

        <div class="admin-card">

            <h3>

                ❤️ ${match.sender.fullName}

                ↔

                ${match.receiver.fullName}

            </h3>

            <p>

                Status:
                <b>${match.status}</b>

            </p>

            <hr style="margin:15px 0;">

            <p>

                👨 Sender:
                ${match.sender.fullName}

            </p>

            <button

                class="vip-btn"

                onclick="openWhatsApp('${match.sender.whatsapp}')">

                💬 Message Sender

            </button>

            <br><br>

            <p>

                👩 Receiver:
                ${match.receiver.fullName}

            </p>

            <button

                class="vip-btn"

                onclick="openWhatsApp('${match.receiver.whatsapp}')">

                💬 Message Receiver

            </button>

            <div class="card-actions">

                <button

                    class="approve-btn"

                    onclick="approveMatch('${match._id}')">

                    ✅ Approve

                </button>

                <button

                    class="reject-btn"

                    onclick="rejectMatch('${match._id}')">

                    ❌ Reject

                </button>

            </div>

        </div>

        `).join("");

    }

    catch(err){

        hideLoading();

        console.log(err);

    }

}

// ======================================
// APPROVE MATCH
// ======================================

async function approveMatch(id){

    const res = await fetch(

        `${API}/api/admin/approve-match/${id}`,

        {

            method:"PUT"

        }

    );

    const data = await res.json();

    if(data.success){

        toast("✅ Match Approved");

        loadRequests();

    }

    else{

        toast("❌ Failed");

    }

}

// ======================================
// REJECT MATCH
// ======================================

async function rejectMatch(id){

    await fetch(

        `${API}/api/admin/reject-match/${id}`,

        {

            method:"PUT"

        }

    );

    toast("❌ Match Rejected");

    loadRequests();

}

// ======================================
// WHATSAPP
// ======================================

function openWhatsApp(number){

    if(!number){

        alert("No phone number.");

        return;

    }

    const clean = number

    .toString()

    .replace(/[^0-9]/g,'');

    window.open(

        `https://wa.me/${clean}`,

        "_blank"

    );

}

// ======================================
// ADMIN FEED
// ======================================

let selectedAnnouncementImage = null;

// Select image
document

.getElementById("feedPhotoBtn")

.onclick=function(){

    document

    .getElementById("announcementImage")

    .click();

};

document

.getElementById("announcementImage")

.onchange=function(){

    selectedAnnouncementImage=this.files[0];

    if(selectedAnnouncementImage){

        toast("📷 Image Selected");

    }

};

// Publish Announcement
document

.getElementById("publishAnnouncement")

.onclick=createAnnouncement;

async function createAnnouncement(){

    const text=

    document

    .getElementById("announcementText")

    .value

    .trim();

    if(text==="" && !selectedAnnouncementImage){

        alert("Write something first.");

        return;

    }

    const form=new FormData();

    form.append("text",text);

    if(selectedAnnouncementImage){

        form.append(

            "image",

            selectedAnnouncementImage

        );

    }

    try{

        const res=await fetch(

            `${API}/api/admin/feed`,

            {

                method:"POST",

                body:form

            }

        );

        const data=await res.json();

        if(data.success){

            toast("📢 Announcement Published");

            document

            .getElementById("announcementText")

            .value="";

            selectedAnnouncementImage=null;

            loadAdminFeed();

        }

        else{

            showToast("✅ Message sent");

        }

    }

    catch(err){

        console.log(err);

    }

}

// ======================================
// LOAD ADMIN FEED
// ======================================

async function loadAdminFeed(){

    try{

        const res=await fetch(

            `${API}/api/admin/feed`

        );

        const posts=await res.json();

        const feed=

        document

        .getElementById("adminFeed");

        if(posts.length===0){

            feed.innerHTML=

            "<h3>No announcements yet.</h3>";

            return;

        }

        feed.innerHTML=posts.map(post=>`

        <div class="admin-card">

            <h3>

                📢 Global Connect

            </h3>

            <p>

                ${post.text||""}

            </p>

            ${

                post.image

                ?

                `<img
                onclick="openImage('${API+post.image}')"
                src="${API+post.image}"
                style="width:100%;border-radius:15px;margin-top:15px;">`

                :

                ""

            }

            <div class="card-actions">

                <button

                class="delete-btn"

                onclick="deleteAnnouncement('${post._id}')">

                🗑 Delete

                </button>

            </div>

        </div>

        `).join("");

    }

    catch(err){

        console.log(err);

    }

}

// ======================================
// DELETE ANNOUNCEMENT
// ======================================

async function deleteAnnouncement(id){

    if(!confirm("Delete Announcement?")) return;

    await fetch(

        `${API}/api/admin/feed/${id}`,

        {

            method:"DELETE"

        }

    );

    toast("Announcement Deleted");

    loadAdminFeed();

}

loadAdminFeed();

// ======================================
// ADMIN POSTS
// ======================================

async function loadPosts(){

    showLoading();

    try{

        const res = await fetch(

            `${API}/api/posts`

        );

        const posts = await res.json();

        hideLoading();

        const container = document.getElementById("adminPosts");

        if(posts.length===0){

            container.innerHTML="<h3>No posts found.</h3>";

            return;

        }

        container.innerHTML = posts.map(post=>`

        <div class="admin-card">

            <img

            src="${
                post.profilePicture
                ? API+post.profilePicture
                : "https://ui-avatars.com/api/?name="+encodeURIComponent(post.fullName)
            }">

            <h3>${post.fullName}</h3>

            <p>${post.text || ""}</p>

            ${

                post.image

                ?

                `<img
                onclick="openImage('${API+post.image}')"
                src="${API+post.image}"
                style="width:100%;border-radius:12px;margin-top:12px;">`

                :

                ""

            }

            <p>

                ❤️ ${post.likes.length}

                &nbsp;&nbsp;

                💬 ${post.comments.length}

            </p>

            <div class="card-actions">

                <button

                class="delete-btn"

                onclick="deletePost('${post._id}')">

                🗑 Delete Post

                </button>

            </div>

        </div>

        `).join("");

    }

    catch(err){

        hideLoading();

        console.log(err);

    }

}

// ======================================
// DELETE POST
// ======================================

async function deletePost(id){

    if(!confirm("Delete this post permanently?"))

    return;

    try{

        const res = await fetch(

            `${API}/api/admin/post/${id}`,

            {

                method:"DELETE"

            }

        );

        const data = await res.json();

        if(data.success){

            toast("🗑 Post Deleted");

            loadPosts();

        }

        else{

            alert(data.message);

        }

    }

    catch(err){

        console.log(err);

    }

}

// ======================================
// EVENTS
// ======================================

async function loadEvents(){

    showLoading();

    try{

        const res = await fetch(

            `${API}/api/events`

        );

        const events = await res.json();

        hideLoading();

        const container =

        document.getElementById("eventsContainer");

        if(!events || events.length===0){

            container.innerHTML=`

            <div class="admin-card">

                <h3>

                    🎫 No Events Yet

                </h3>

                <p>

                    Create the first event.

                </p>

            </div>

            `;

            return;

        }

        container.innerHTML = events.map(event=>`

        <div class="admin-card">

            <h3>

                ${event.title}

            </h3>

            <p>

                📍 ${event.location}

            </p>

            <p>

                📅 ${event.date}

            </p>

            <p>

                ${event.description}

            </p>

            <div class="card-actions">

                <button

                class="delete-btn"

                onclick="deleteEvent('${event._id}')">

                🗑 Delete

                </button>

            </div>

        </div>

        `).join("");

    }

    catch(err){

        hideLoading();

        console.log(err);

    }

}

// ======================================
// CREATE EVENT
// ======================================

document

.getElementById("createEventBtn")

.onclick=createEvent;

async function createEvent(){

    const form = new FormData();

    form.append(

        "title",

        document.getElementById("eventTitle").value

    );

    form.append(

        "location",

        document.getElementById("eventLocation").value

    );

    form.append(

        "date",

        document.getElementById("eventDate").value

    );

    form.append(

        "description",

        document.getElementById("eventDescription").value

    );

    if(selectedEventImage){

        form.append(

            "image",

            selectedEventImage

        );

    }

    try{

        const res = await fetch(

            `${API}/api/events`,

            {

                method:"POST",

                body:form

            }

        );

        const data = await res.json();

        if(data.success){

            toast("🎉 Event Created");

            document.getElementById("eventTitle").value="";
            document.getElementById("eventLocation").value="";
            document.getElementById("eventDate").value="";
            document.getElementById("eventDescription").value="";

            selectedEventImage=null;

            document.getElementById("eventPreview").style.display="none";

            loadEvents();

        }

        else{

            alert(data.message);

        }

    }

    catch(err){

        console.log(err);

    }

}

// ======================================
// EVENT POSTER
// ======================================

let selectedEventImage = null;

// Open file picker
document

.getElementById("chooseEventImage")

.onclick=function(){

    document

    .getElementById("eventImage")

    .click();

};

// Image selected
document

.getElementById("eventImage")

.addEventListener(

"change",

function(){

    selectedEventImage=this.files[0];

    if(!selectedEventImage) return;

    const preview=

    document

    .getElementById("eventPreview");

    preview.src=

    URL.createObjectURL(

        selectedEventImage

    );

    preview.style.display="block";

});

// ======================================
// DELETE EVENT
// ======================================

async function deleteEvent(id){

    if(!confirm("Delete Event?"))

    return;

    await fetch(

        `${API}/api/events/${id}`,

        {

            method:"DELETE"

        }

    );

    toast("🗑 Event Deleted");

    loadEvents();

}

// ======================================
// LOAD PREMIUM REQUESTS
// ======================================

async function loadPremiumRequests(){

    const container =

    document.getElementById(

        "vipRequestsContainer"

    );

    try{

        const res =

        await fetch(

"http://localhost:3000/api/admin/premium-requests"

        );

        const requests =

        await res.json();

        if(requests.length===0){

            container.innerHTML=

            "<h3>No VIP Requests Yet.</h3>";

            return;

        }

        container.innerHTML="";

        requests.forEach(request=>{

            container.innerHTML += `

            <div class="card">

                <h3>

                    ⭐ ${request.user.fullName}

                </h3>

                <p>

                    📧 ${request.user.email}

                </p>

                <p>

                    💳 ${request.paymentMethod}

                </p>

                <p>

                    💵 $${request.amount}

                </p>

                <p>

                    📅 ${new Date(request.createdAt).toLocaleString()}

                </p>

                <p>

                    Status:

                    <b>${request.status}</b>

                </p>

                <button

                class="approve">

                onclick="approvePremium('${request._id}')">

                ✅ Approve

                </button>

            </div>

            `;

        });

    }

    catch(err){

        console.log(err);

    }

}

// ======================================
// APPROVE VIP
// ======================================

async function approvePremium(id){

    if(!confirm(

"Approve this VIP request?"

    )) return;

    const res=

    await fetch(

`http://localhost:3000/api/admin/approve-premium/${id}`,

{

method:"PUT"

}

    );

    const data=

    await res.json();

    if(data.success){

        alert(

"✅ User is now VIP."

        );

        loadPremiumRequests();

    }

    else{

        alert(

"Failed."

        );

    }

}