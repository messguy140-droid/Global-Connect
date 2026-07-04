const API = "https://global-connect-api.onrender.com";

const userId = localStorage.getItem("userId");

const grid = document.querySelector(".discover-grid");

loadUsers();

async function loadUsers() {
    try {
        const res = await fetch(`${API}/api/discover/${userId}`);
        const users = await res.json();

        grid.innerHTML = "";

        users.forEach(user => {
            const photo = user.profilePicture
                ? API + user.profilePicture
                : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName)}&background=ff4d6d&color=fff`;

            const badge =
                user.membership === "Premium"
                ? "💎 Premium"
                : "🆓 Free";

            const verified =
                user.verificationStatus === "Verified"
                ? "<span style='color:#1DA1F2;'>✔</span>"
                : "";

            grid.innerHTML += `
            <div class="profile-card">
                <img
                    class="profile-photo"
                    src="${photo}"
                    alt="${user.fullName}"
                >
                <div class="profile-overlay">
                    <div class="top-badges">
                        <span class="member-badge">
                            ${badge}
                        </span>
                        <span class="online-dot"></span>
                    </div>
                    <div class="bottom-info">
                        <h3>
                            ${user.fullName}, ${user.age}
                            ${verified}
                        </h3>
                        <p>
                            🌍 ${user.country || "Unknown"}
                        </p>
                    </div>
                </div>
                <div class="card-buttons">
                    <button
                        class="like-btn"
                        onclick="likeUser('${user._id}',this)">
                        ❤️
                    </button>
                    <button
                        class="view-btn"
                        onclick="viewProfile('${user._id}')">
                        👀
                    </button>
                </div>
            </div>
            `;
        });
    }
    catch (err) {
        console.log(err);
        alert("Unable to load users.");
    }
}

async function likeUser(id, btn){
    try{
        const res = await fetch(`${API}/api/like`,{
            method:"POST",
            headers:{
                "Content-Type":"application/json"
            },
            body:JSON.stringify({
                fromUser:userId,
                toUser:id
            })
        });
        const data = await res.json();
        btn.innerHTML="❤️ Liked";
        btn.style.background="#28a745";
        btn.disabled=true;
    }
    catch(err){
        console.log(err);
    }
}

async function viewProfile(id){

    try{

        const res = await fetch(`${API}/api/profile/${id}`);

        const user = await res.json();

        const photo = user.profilePicture
            ? API + user.profilePicture
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName)}&background=ff4d6d&color=fff&size=600`;

        document.getElementById("modalPhoto").src = photo;

        document.getElementById("modalName").innerHTML =
            `${user.fullName}, ${user.age}`;

        document.getElementById("modalCountry").innerHTML =
            `🌍 ${user.country || "Unknown Country"}`;

        document.getElementById("modalGender").innerHTML =
            `👤 ${user.gender || "Not specified"}`;

        document.getElementById("modalJob").innerHTML =
            `💼 ${user.occupation || "Not specified"}`;

        document.getElementById("modalBio").innerHTML =
            user.bio || "Looking for genuine connections ❤️";

        document.getElementById("verifyBadge").style.display =
            user.verificationStatus === "Verified"
            ? "inline-block"
            : "none";

        document.getElementById("premiumBadge").style.display =
            user.membership === "Premium"
            ? "inline-block"
            : "none";

        document.getElementById("matchBtn").onclick = function(){

            sendMatch(user._id);

        };

        document.getElementById("profileModal").style.display="flex";

    }

    catch(err){

        console.log(err);

    }

}

function closeProfile(){

    document.getElementById("profileModal").style.display="none";

}

window.onclick=function(e){

    const modal=document.getElementById("profileModal");

    if(e.target===modal){

        closeProfile();

    }

}

async function sendMatch(id){

    const btn = document.getElementById("matchBtn");

    btn.disabled = true;
    btn.innerHTML = "⏳ Sending...";

    try{

        const res = await fetch(`${API}/api/match-request`,{

            method:"POST",

            headers:{
                "Content-Type":"application/json"
            },

            body:JSON.stringify({

                senderId:userId,

                receiverId:id

            })

        });

        const data = await res.json();

        showToast(data.message);

        btn.innerHTML = "❤️ Request Sent";

        btn.style.background = "#28a745";

        setTimeout(()=>{

            closeProfile();

            btn.disabled = false;

            btn.innerHTML = "❤️ Send Match Request";

            btn.style.background = "#ff4d6d";

        },1500);

    }

    catch(err){

        console.log(err);

        showToast("Something went wrong.");

        btn.disabled = false;

        btn.innerHTML = "❤️ Send Match Request";

        btn.style.background = "#ff4d6d";

    }

}

function showToast(message){

    let toast = document.getElementById("toast");

    if(!toast){

        toast = document.createElement("div");

        toast.id = "toast";

        document.body.appendChild(toast);

    }

    toast.innerHTML = message;

    toast.classList.add("show");

    setTimeout(()=>{

        toast.classList.remove("show");

    },2000);

}

// ============================
// DISCOVER TABS
// ============================

function showTab(tab){

    document.getElementById("peopleTab").style.display="none";

    document.getElementById("storiesTab").style.display="none";

    document.getElementById("postsTab").style.display="none";

    document.getElementById("eventsTab").style.display="none";

    document.getElementById(tab+"Tab").style.display="block";

    if(tab==="events"){

         loadEvents();

    }     

    document.querySelectorAll(".tab-btn")
    .forEach(btn=>btn.classList.remove("active"));

    event.target.classList.add("active");

}

let selectedPostImage = null;

function pickPostImage(){

    document
        .getElementById("postImageInput")
        .click();

}

document

.getElementById("postImageInput")

.addEventListener("change",function(){

    selectedPostImage = this.files[0];

    if(!selectedPostImage) return;

    document

    .getElementById("previewImage")

    .src = URL.createObjectURL(selectedPostImage);

    document

    .getElementById("imagePreview")

    .style.display="block";

});

// ======================
// CREATE POST
// ======================

async function createPost(){

    const text =
        document
        .getElementById("postInput")
        .value
        .trim();

    const form = new FormData();

    form.append("userId",userId);

    form.append("text",text);

    if(selectedPostImage){

        form.append(

            "image",

            selectedPostImage

        );

    }

    try{

        const res = await fetch(

            `${API}/api/posts/upload`,

            {

                method:"POST",

                body:form

            }

        );

        const data = await res.json();

        if(data.success){

            document
            .getElementById("postInput")
            .value="";

            selectedPostImage = null;

            document
            .getElementById("imagePreview")
            .style.display="none";

            loadPosts();

        }

        else{

            showToast("✅ Message sent");

        }

    }

    catch(err){

        console.log(err);

    }

}

// ======================
// LOAD POSTS
// ======================

async function loadPosts(){

    const feed = document.querySelector(".posts-feed");

    if(!feed) return;

    feed.innerHTML="";

    try{

        // =====================================
        // ADMIN ANNOUNCEMENTS
        // =====================================

        const adminRes = await fetch(

            `${API}/api/admin/feed`

        );

        const announcements = await adminRes.json();

        announcements.forEach(post=>{

            feed.innerHTML += `

            <div class="post-card admin-post">

                <div class="post-header">

                    <img

                    class="post-avatar"

                    src="images/logo.png">

                    <div>

                        <h4>

                            📢 Global Connect

                        </h4>

                        <small>

                            Official Announcement

                        </small>

                    </div>

                </div>

                <div class="post-text">

                    ${post.text || ""}

                </div>

                ${

                    post.image

                    ?

                    `

                    <img

                    class="post-image"

                    src="${API + post.image}">

                    `

                    :

                    ""

                }

            </div>

            `;

        });

        // =====================================
        // COMMUNITY POSTS
        // =====================================

        const res = await fetch(

            `${API}/api/posts`

        );

        const posts = await res.json();

        if(posts.length===0 && announcements.length===0){

            feed.innerHTML = `

            <div class="empty-posts">

                <h2>📝 No posts yet</h2>

                <p>

                    Be the first person to share something ❤️

                </p>

            </div>

            `;

            return;

        }

        posts.forEach(post=>{

            const photo =

                post.profilePicture

                ?

                API + post.profilePicture

                :

                `https://ui-avatars.com/api/?name=${encodeURIComponent(post.fullName)}`;

            feed.innerHTML += `

<div class="post-card">

<div class="post-header">

<img

class="post-avatar"

src="${photo}">

<div>

<h4>${post.fullName}</h4>

<small>

${new Date(post.createdAt).toLocaleString()}

</small>

</div>

</div>

<div class="post-text">

${post.text || ""}

</div>

${

post.image

?

`

<img

class="post-image"

src="${API + post.image}">

`

:

""

}

<div class="post-actions">

<button

onclick="likePost('${post._id}')">

❤️ <span id="likes-${post._id}">

${post.likes.length}

</span>

</button>

<button

onclick="openComments('${post._id}')">

💬 ${post.comments.length}

</button>

<button>

📤 Share

</button>

</div>

</div>

`;

        });

    }

    catch(err){

        console.log(err);

    }

}

loadPosts();

// =====================================
// LOAD EVENTS
// =====================================

async function loadEvents(){

    const container = document.querySelector(".events-feed");

    if(!container) return;

    try{

        const res = await fetch(

            `${API}/api/events`

        );

        const events = await res.json();

        if(events.length===0){

            container.innerHTML=`

            <div class="empty-posts">

                <h2>

                    🎫 No Events Yet

                </h2>

                <p>

                    Be the first person to create one ❤️

                </p>

            </div>

            `;

            return;

        }

        container.innerHTML="";

        events.forEach(event=>{

            container.innerHTML += `

            <div class="event-card">

                ${

                    event.image

                    ?

                    `<img
                        class="event-image"
                        src="${API + event.image}">
                    `

                    :

                    ""

                }

                <h2>

                    🎫 ${event.title}

                </h2>

                <p>

                    📍 ${event.location}

                </p>

                <p>

                    📅 ${new Date(event.date).toLocaleDateString()}

                </p>

                <p>

                    👥 ${event.attendees || 0} Going

                </p>

                <p>

                    ${event.description}

                </p>

                <button

                    class="buy-ticket-btn"

                    onclick="buyTicket('${event.title}')">

                    💬 Reserve Seat

                </button>

            </div>

            `;

        });

    }

    catch(err){

        console.log(err);

    }

}

// ======================
// LIKE POST
// ======================

async function likePost(postId){

    try{

        const res = await fetch(

            `${API}/api/posts/like/${postId}`,

            {

                method:"PUT",

                headers:{

                    "Content-Type":"application/json"

                },

                body:JSON.stringify({

                    userId:userId

                })

            }

        );

        const data = await res.json();

        if(data.success){

            document.getElementById(

                `likes-${postId}`

            ).innerHTML = data.likes;

        }

    }

    catch(err){

        console.log(err);

    }

}

// ====================================
// COMMENTS
// ====================================

let currentPost = "";

// Open Comments

function openComments(postId){

    currentPost = postId;

    document
        .getElementById("commentsModal")
        .style.display = "flex";

    loadComments();

}

// Close

function closeComments(){

    document
        .getElementById("commentsModal")
        .style.display = "none";

}

// Load Comments

async function loadComments(){

    const res = await fetch(`${API}/api/posts`);

    const posts = await res.json();

    const post = posts.find(

        p=>p._id===currentPost

    );

    const list = document.getElementById("commentsList");

    list.innerHTML="";

    if(!post){

        return;

    }

    if(post.comments.length===0){

        list.innerHTML=`

        <p style="text-align:center;color:#777;">

            No comments yet ❤️

        </p>

        `;

        return;

    }

    post.comments.forEach(comment=>{

        const photo = comment.profilePicture

        ?

        API + comment.profilePicture

        :

        `https://ui-avatars.com/api/?name=${encodeURIComponent(comment.fullName)}`;

        list.innerHTML += `

<div class="comment-item">

<img src="${photo}">

<div>

<b>

${comment.fullName}

</b>

<br>

${comment.text}

</div>

</div>

`;

    });

}

// Send Comment

document

.getElementById("sendCommentBtn")

.onclick = async function(){

    const text =

        document

        .getElementById("commentText")

        .value

        .trim();

    if(text===""){

        return;

    }

    const res = await fetch(

        `${API}/api/posts/comment/${currentPost}`,

        {

            method:"POST",

            headers:{

                "Content-Type":"application/json"

            },

            body:JSON.stringify({

                userId:userId,

                text:text

            })

        }

    );

    const data = await res.json();

    if(data.success){

        document

        .getElementById("commentText")

        .value="";

        loadComments();

        loadPosts();

    }

};

// =======================================
// STORIES
// =======================================

let selectedStory = null;
let groupedStories = {};
let currentStoryGroup = [];
let currentStoryIndex = 0;
let seenStories =

JSON.parse(

localStorage.getItem("seenStories")

) || [];

// Pick Story Image

function pickStoryImage(){

    document

    .getElementById("storyImage")

    .click();

}

document

.getElementById("storyImage")

.addEventListener("change",function(){

    selectedStory = this.files[0];

    if(selectedStory){

        uploadStory();

    }

});

// Upload Story

async function uploadStory(){

    const caption =

        document

        .getElementById("storyCaption")

        .value;

    const form = new FormData();

    form.append("userId",userId);

    form.append("caption",caption);

    form.append("image",selectedStory);

    try{

        const res = await fetch(

            `${API}/api/stories/upload`,

            {

                method:"POST",

                body:form

            }

        );

        const data = await res.json();

        if(data.success){

            document

            .getElementById("storyCaption")

            .value="";

            selectedStory=null;

            loadStories();

        }

    }

    catch(err){

        console.log(err);

    }

}

// Load Stories

async function loadStories() {
    try {
        const res = await fetch(`${API}/api/stories`);
        const stories = await res.json();
        
        groupedStories = {};

        // 1. Grouping logic (keep as is)
        stories.forEach(story => {
            if (!groupedStories[story.userId]) {
                groupedStories[story.userId] = {
                    fullName: story.fullName,
                    profilePicture: story.profilePicture,
                    stories: []
                };
            }
            groupedStories[story.userId].stories.push(story);
        });

        const feed = document.getElementById("storiesFeed");
        if (!feed) return; // Safety check: prevents errors if element is missing
        
        feed.innerHTML = "";

        // 2. Rendering logic (corrected scope)
        Object.keys(groupedStories).forEach(userId => {
            const user = groupedStories[userId];
            
            // Corrected scope: Use the userId from the current loop iteration
            const ringClass = seenStories.includes(userId) 
                ? "story-avatar seen" 
                : "story-avatar";

            const photo = user.profilePicture 
                ? API + user.profilePicture 
                : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName)}`;

            feed.innerHTML += `
            <div class="story-card" onclick="openStoryGroup('${userId}')">
                <img class="${ringClass}" src="${photo}">
                <p>
                    ${user.fullName}
                </p>
            </div>
            `;
        });
    } catch(err) {
        console.log(err);
    }
}

function openStoryGroup(userId){

    currentStoryGroup =

    groupedStories[userId].stories;

    currentStoryIndex = 0;

    if(!seenStories.includes(userId)){

        seenStories.push(userId);

        localStorage.setItem(

            "seenStories",

            JSON.stringify(seenStories)

        );

    }

    showCurrentStory();

}

function previousStory(){

    if(currentStoryIndex===0){

        return;

    }

    currentStoryIndex--;

    showCurrentStory();

}

// Load immediately

loadStories();

// =======================================
// STORY VIEWER
// =======================================

let storyTimer;

function openStoryGroup(userId){

    currentStoryGroup =

    groupedStories[userId].stories;

    currentStoryIndex = 0;

    showCurrentStory();

}

function showCurrentStory(){

    const story = currentStoryGroup[currentStoryIndex];

    const viewer =
    document.getElementById("storyViewer");

    viewer.style.display = "flex";

    const image =
    document.getElementById("storyImageView");

    const video =
    document.getElementById("storyVideoView");

    const url = API + story.image;

    // Show Image or Video
    if(

        story.image.endsWith(".mp4") ||

        story.image.endsWith(".webm") ||

        story.image.endsWith(".mov")

    ){

        image.style.display = "none";

        video.style.display = "block";

        video.src = url;

        video.play();

    }

    else{

        video.pause();

        video.style.display = "none";

        image.style.display = "block";

        image.src = url;

    }

    document

    .getElementById("storyUserName")

    .innerHTML = story.fullName;

    document

    .getElementById("storyUserPhoto")

    .src = story.profilePicture

        ? API + story.profilePicture

        : `https://ui-avatars.com/api/?name=${encodeURIComponent(story.fullName)}`;

    const created = new Date(story.createdAt);

    const now = new Date();

    const mins = Math.floor((now - created) / 60000);

    document

    .getElementById("storyTime")

    .innerHTML =

    mins < 1 ? "Just now" : `${mins} min ago`;

    document

    .getElementById("storyCaptionText")

    .innerHTML = story.caption || "";

    startStoryTimer();

}

function startStoryTimer(){

    clearInterval(storyTimer);

    const container =

    document.getElementById(

        "storyProgressContainer"

    );

    container.innerHTML="";

    for(

        let i=0;

        i<currentStoryGroup.length;

        i++

    ){

        container.innerHTML +=

        `<div class="story-segment">

            <div

            class="story-fill"

            id="fill${i}">

            </div>

        </div>`;

    }

    for(

        let i=0;

        i<currentStoryIndex;

        i++

    ){

        document

        .getElementById(`fill${i}`)

        .style.width="100%";

    }

    const current =

    document.getElementById(

        `fill${currentStoryIndex}`

    );

    const video =

    document.getElementById(

        "storyVideoView"

    );

    if(

        video.style.display==="block"

    ){

        current.style.width="100%";

        video.onended=function(){

            nextStory();

        };

        return;

    }

    let percent=0;

    storyTimer=setInterval(()=>{

        percent+=2;

        current.style.width=

        percent+"%";

        if(percent>=100){

            clearInterval(storyTimer);

            nextStory();

        }

    },100);

}

function nextStory(){

    currentStoryIndex++;

    if(currentStoryIndex >= currentStoryGroup.length){

        closeStory();

        return;

    }

    showCurrentStory();

}

function closeStory(){

    clearInterval(storyTimer);

    const video =

    document.getElementById("storyVideoView");

    video.pause();

    video.currentTime=0;

    video.onended=null;

    document

    .getElementById("storyViewer")

    .style.display="none";

}

// ===========================
// NOTIFICATIONS
// ===========================

loadNotificationCount();
setInterval(loadNotificationCount,10000);

async function loadNotificationCount(){

    try{

        const res = await fetch(

            `${API}/api/notifications/${userId}`

        );

        const notifications = await res.json();

        const badge = document.getElementById("notificationBadge");

        if(notifications.length > 0){

            badge.innerHTML = notifications.length;

            badge.style.display = "flex";

        }

        else{

            badge.style.display = "none";

        }

    }

    catch(err){

        console.log(err);

    }

}

function openNotifications(){

    window.location.href = "notifications.html";

}

function buyTicket(eventName){

    const message = encodeURIComponent(

        `Hi 👋 I would like to buy a ticket for ${eventName}.`

    );

    window.open(

        `https://wa.me/447529576642?text=${message}`,

        "_blank"

    );

}