
const API = window.GC_API_BASE;

let selectedAnnouncementImage = null;
let selectedEventImage = null;
let allUsers = [];
let toastTimer;

// ======================================
// HELPERS
// ======================================

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function imageURL(path) {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    return API + (path.startsWith("/") ? path : "/" + path);
}

async function apiRequest(url, options = {}) {
    const accessToken = localStorage.getItem("access_token");

    const response = await fetch(url, {
        credentials: "include",
        ...options,
        headers: {
            ...(options.headers || {}),
            ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
        }
    });

    if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
    }

    return response;
}

function toast(message) {
    const box = document.getElementById("toast");
    if (!box) return;

    box.textContent = message;
    box.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        box.classList.remove("show");
    }, 3000);
}

function showLoading() {
    document.getElementById("adminLoading").style.display = "flex";
}

function hideLoading() {
    document.getElementById("adminLoading").style.display = "none";
}

function showEmpty(container, message) {
    container.innerHTML = `
        <div class="empty-state">
            <strong>${escapeHTML(message)}</strong>
        </div>
    `;
}

// ======================================
// NAVIGATION
// ======================================

function showAdminTab(tab) {
    const page = document.getElementById(tab + "Tab");
    if (!page) return;

    document.querySelectorAll(".admin-page").forEach(item => {
        item.classList.remove("active");
    });

    document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.remove("active");
    });

    page.classList.add("active");

    const activeButton = document.querySelector(
        `.nav-item[data-tab="${tab}"]`
    );

    if (activeButton) activeButton.classList.add("active");

    switch (tab) {
        case "overview":
            loadOverview();
            loadAdminFeed();
            break;
        case "feed":
            loadAdminFeed();
            break;
        case "users":
            loadUsers();
            break;
        case "posts":
            loadPosts();
            break;
        case "events":
            loadEvents();
            break;
        case "support":
            // Support conversations will load when the support API is built.
            break;
        case "history":
            break;
    }
}

document.querySelectorAll(".nav-item").forEach(button => {
    button.addEventListener("click", () => {
        showAdminTab(button.dataset.tab);
    });
});

document.querySelectorAll("[data-go]").forEach(button => {
    button.addEventListener("click", () => {
        showAdminTab(button.dataset.go);
    });
});

// ======================================
// OVERVIEW
// ======================================

async function loadOverview() {
    const date = document.getElementById("todayLabel");

    if (date) {
        date.textContent = new Date().toLocaleDateString(undefined, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });
    }

    try {
        const response = await apiRequest(`${API}/api/admin/users`);
        const users = await response.json();

        if (!Array.isArray(users)) return;

        document.getElementById("totalMembers").textContent = users.length;

        const online = users.filter(user => user.online === true).length;
        document.getElementById("onlineMembers").textContent = online;

    } catch (error) {
        console.error("Overview:", error);
        document.getElementById("totalMembers").textContent = "â€”";
        document.getElementById("onlineMembers").textContent = "â€”";
    }

    // These figures will be supplied by the future support and reports APIs.
    document.getElementById("openSupport").textContent = "â€”";
    document.getElementById("openReports").textContent = "â€”";
}

// ======================================
// REFRESH
// ======================================

document.getElementById("refreshBtn").addEventListener("click", () => {
    const active = document.querySelector(".admin-page.active");
    const tab = active ? active.id.replace("Tab", "") : "overview";

    showAdminTab(tab);
    toast("Refreshing workspace...");
});

document.getElementById("reloadUsers").addEventListener("click", loadUsers);

// ======================================
// MEMBERS
// ======================================

async function loadUsers() {
    const container = document.getElementById("usersContainer");

    showLoading();

    try {
        const response = await apiRequest(`${API}/api/admin/users`);
        const users = await response.json();

        if (!Array.isArray(users)) {
            throw new Error("Unexpected member response.");
        }

        allUsers = users;
        renderUsers(allUsers);

        document.getElementById("totalMembers").textContent = users.length;

        document.getElementById("onlineMembers").textContent =
            users.filter(user => user.online === true).length;

    } catch (error) {
        console.error("Members:", error);
        showEmpty(container, "Unable to load members. Please try again.");
    } finally {
        hideLoading();
    }
}

function renderUsers(users) {
    const container = document.getElementById("usersContainer");

    if (!users.length) {
        showEmpty(container, "No members found.");
        return;
    }

    container.innerHTML = users.map(user => {
        const id = escapeHTML(user._id);
        const name = escapeHTML(user.fullName || "Member");
        const email = escapeHTML(user.email || "No email");
        const country = escapeHTML(user.country || "Unknown");
        const membership = escapeHTML(user.membership || "Free");
        const verification = escapeHTML(user.verificationStatus || "Pending");
        const status = escapeHTML(user.status || "Active");

        const photo = user.profilePicture
            ? imageURL(user.profilePicture)
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName || "Member")}&background=17243a&color=e6bd70`;

        return `
            <article class="admin-card">
                <img class="user-photo"
                     src="${escapeHTML(photo)}"
                     alt="${name}"
                     loading="lazy">

                <h3>${name}</h3>
                <p>âœ‰ ${email}</p>
                <p>ðŸŒ ${country}</p>

                <div class="admin-badges">
                    <span class="badge vip">${membership}</span>
                    <span class="badge verified">${verification}</span>
                    <span class="badge">${status}</span>
                </div>

                <div class="card-actions">
                    <button class="verify-btn"
                        data-user-action="verify"
                        data-id="${id}">
                        âœ“ Verify
                    </button>

                    <button class="ban-btn"
                        data-user-action="ban"
                        data-id="${id}">
                        Suspend
                    </button>

                    <button class="delete-btn"
                        data-user-action="delete"
                        data-id="${id}">
                        Delete
                    </button>
                </div>
            </article>
        `;
    }).join("");
}

document.getElementById("userSearch").addEventListener("input", event => {
    const query = event.target.value.trim().toLowerCase();

    const filtered = allUsers.filter(user => {
        return [
            user.fullName,
            user.email,
            user.country
        ].some(value => String(value || "").toLowerCase().includes(query));
    });

    renderUsers(filtered);
});

document.getElementById("usersContainer").addEventListener("click", event => {
    const button = event.target.closest("[data-user-action]");
    if (!button) return;

    const { userAction, id } = button.dataset;

    if (userAction === "verify") updateUser(id, "verify");
    if (userAction === "ban") updateUser(id, "ban");
    if (userAction === "delete") deleteUser(id);
});

async function updateUser(id, action) {
    const message = action === "verify"
        ? "Verify this member?"
        : "Suspend this member?";

    if (!confirm(message)) return;

    try {
        const response = await apiRequest(
            `${API}/api/admin/${action}/${encodeURIComponent(id)}`,
            { method: "PUT" }
        );

        const data = await response.json().catch(() => ({}));

        if (data.success === false) {
            throw new Error(data.message || "Action failed.");
        }

        toast(action === "verify" ? "Member verified." : "Member suspension requested.");
        loadUsers();

    } catch (error) {
        console.error(error);
        toast(error.message || "Unable to update member.");
    }
}

async function deleteUser(id) {
    if (!confirm("Permanently delete this member? This cannot be undone.")) {
        return;
    }

    try {
        const response = await apiRequest(
            `${API}/api/admin/user/${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );

        const data = await response.json().catch(() => ({}));

        if (data.success === false) {
            throw new Error(data.message || "Delete failed.");
        }

        toast("Member deleted.");
        loadUsers();

    } catch (error) {
        console.error(error);
        toast(error.message || "Unable to delete member.");
    }
}

// ======================================
// ANNOUNCEMENTS
// ======================================

document.getElementById("announcementImage").addEventListener("change", event => {
    selectedAnnouncementImage = event.target.files[0] || null;

    document.getElementById("announcementFileName").textContent =
        selectedAnnouncementImage
            ? selectedAnnouncementImage.name
            : "No image selected";
});

document.getElementById("publishAnnouncement").addEventListener("click", createAnnouncement);

async function createAnnouncement() {
    const text = document.getElementById("announcementText").value.trim();

    if (!text && !selectedAnnouncementImage) {
        toast("Write an announcement or select an image.");
        return;
    }

    const form = new FormData();
    form.append("text", text);

    if (selectedAnnouncementImage) {
        form.append("image", selectedAnnouncementImage);
    }

    try {
        const response = await apiRequest(`${API}/api/admin/feed`, {
            method: "POST",
            body: form
        });

        const data = await response.json();

        if (!data.success) {
            throw new Error(data.message || "Could not publish announcement.");
        }

        document.getElementById("announcementText").value = "";
        document.getElementById("announcementImage").value = "";
        document.getElementById("announcementFileName").textContent = "No image selected";
        selectedAnnouncementImage = null;

        toast("Announcement published.");
        loadAdminFeed();

    } catch (error) {
        console.error(error);
        toast(error.message || "Announcement failed.");
    }
}

async function loadAdminFeed() {
    const feed = document.getElementById("adminFeed");

    try {
        const response = await apiRequest(`${API}/api/admin/feed`);
        const posts = await response.json();

        if (!Array.isArray(posts) || !posts.length) {
            showEmpty(feed, "No announcements have been published yet.");
            return;
        }

        feed.innerHTML = posts.map(post => `
            <article class="admin-card">
                <h3>Global Connect Announcement</h3>
                <p>${escapeHTML(post.text || "")}</p>

                ${post.image ? `
                    <img
                        src="${escapeHTML(imageURL(post.image))}"
                        alt="Announcement image"
                        class="feed-image"
                        data-view-image="${escapeHTML(imageURL(post.image))}">
                ` : ""}

                <p>${post.createdAt ? new Date(post.createdAt).toLocaleString() : ""}</p>

                <div class="card-actions">
                    <button class="delete-btn"
                        data-delete-announcement="${escapeHTML(post._id)}">
                        Delete announcement
                    </button>
                </div>
            </article>
        `).join("");

    } catch (error) {
        console.error("Feed:", error);
        showEmpty(feed, "Unable to load announcements.");
    }
}

document.getElementById("adminFeed").addEventListener("click", event => {
    const image = event.target.closest("[data-view-image]");
    if (image) openImage(image.dataset.viewImage);

    const button = event.target.closest("[data-delete-announcement]");
    if (button) deleteAnnouncement(button.dataset.deleteAnnouncement);
});

async function deleteAnnouncement(id) {
    if (!confirm("Delete this announcement?")) return;

    try {
        const response = await apiRequest(
            `${API}/api/admin/feed/${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );

        const data = await response.json();

        if (!data.success) throw new Error(data.message || "Delete failed.");

        toast("Announcement deleted.");
        loadAdminFeed();

    } catch (error) {
        console.error(error);
        toast(error.message || "Unable to delete announcement.");
    }
}

// ======================================
// COMMUNITY POSTS
// ======================================

async function loadPosts() {
    const container = document.getElementById("adminPosts");

    showLoading();

    try {
        const response = await apiRequest(`${API}/api/posts`);
        const posts = await response.json();

        if (!Array.isArray(posts) || !posts.length) {
            showEmpty(container, "No community posts found.");
            return;
        }

        container.innerHTML = posts.map(post => {
            const photo = post.profilePicture
                ? imageURL(post.profilePicture)
                : `https://ui-avatars.com/api/?name=${encodeURIComponent(post.fullName || "Member")}`;

            return `
                <article class="admin-card">
                    <img class="user-photo"
                         src="${escapeHTML(photo)}"
                         alt="Member profile">

                    <h3>${escapeHTML(post.fullName || "Member")}</h3>
                    <p>${escapeHTML(post.text || "")}</p>

                    ${post.image ? `
                        <img
                            src="${escapeHTML(imageURL(post.image))}"
                            alt="Community post"
                            class="feed-image"
                            data-view-image="${escapeHTML(imageURL(post.image))}">
                    ` : ""}

                    <p>
                        â™¥ ${Array.isArray(post.likes) ? post.likes.length : 0}
                        &nbsp; Â· &nbsp;
                        Comments: ${Array.isArray(post.comments) ? post.comments.length : 0}
                    </p>

                    <div class="card-actions">
                        <button class="delete-btn"
                            data-delete-post="${escapeHTML(post._id)}">
                            Delete post
                        </button>
                    </div>
                </article>
            `;
        }).join("");

    } catch (error) {
        console.error("Posts:", error);
        showEmpty(container, "Unable to load community posts.");
    } finally {
        hideLoading();
    }
}

document.getElementById("adminPosts").addEventListener("click", event => {
    const image = event.target.closest("[data-view-image]");
    if (image) openImage(image.dataset.viewImage);

    const button = event.target.closest("[data-delete-post]");
    if (button) deletePost(button.dataset.deletePost);
});

async function deletePost(id) {
    if (!confirm("Permanently delete this community post?")) return;

    try {
        const response = await apiRequest(
            `${API}/api/admin/post/${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );

        const data = await response.json();

        if (!data.success) throw new Error(data.message || "Delete failed.");

        toast("Post deleted.");
        loadPosts();

    } catch (error) {
        console.error(error);
        toast(error.message || "Unable to delete post.");
    }
}

// ======================================
// EVENTS
// ======================================

document.getElementById("eventImage").addEventListener("change", event => {
    selectedEventImage = event.target.files[0] || null;

    const preview = document.getElementById("eventPreview");

    if (!selectedEventImage) {
        preview.hidden = true;
        preview.removeAttribute("src");
        return;
    }

    if (preview.dataset.objectUrl) {
        URL.revokeObjectURL(preview.dataset.objectUrl);
    }

    const objectURL = URL.createObjectURL(selectedEventImage);
    preview.src = objectURL;
    preview.dataset.objectUrl = objectURL;
    preview.hidden = false;
});

document.getElementById("createEventBtn").addEventListener("click", createEvent);

async function createEvent() {
    const title = document.getElementById("eventTitle").value.trim();
    const location = document.getElementById("eventLocation").value.trim();
    const date = document.getElementById("eventDate").value;
    const description = document.getElementById("eventDescription").value.trim();

    if (!title || !location || !date || !description) {
        toast("Please complete all event details.");
        return;
    }

    const form = new FormData();
    form.append("title", title);
    form.append("location", location);
    form.append("date", date);
    form.append("description", description);

    if (selectedEventImage) {
        form.append("image", selectedEventImage);
    }

    try {
        const response = await apiRequest(`${API}/api/events`, {
            method: "POST",
            body: form
        });

        const data = await response.json();

        if (!data.success) {
            throw new Error(data.message || "Event creation failed.");
        }

        document.getElementById("eventTitle").value = "";
        document.getElementById("eventLocation").value = "";
        document.getElementById("eventDate").value = "";
        document.getElementById("eventDescription").value = "";
        document.getElementById("eventImage").value = "";

        const preview = document.getElementById("eventPreview");

        if (preview.dataset.objectUrl) {
            URL.revokeObjectURL(preview.dataset.objectUrl);
        }

        preview.hidden = true;
        preview.removeAttribute("src");
        selectedEventImage = null;

        toast("Event created.");
        loadEvents();

    } catch (error) {
        console.error(error);
        toast(error.message || "Unable to create event.");
    }
}

async function loadEvents() {
    const container = document.getElementById("eventsContainer");

    showLoading();

    try {
        const response = await apiRequest(`${API}/api/events`);
        const events = await response.json();

        if (!Array.isArray(events) || !events.length) {
            showEmpty(container, "No events yet. Create your first event above.");
            return;
        }

        container.innerHTML = events.map(item => `
            <article class="admin-card">
                ${item.image ? `
                    <img
                        src="${escapeHTML(imageURL(item.image))}"
                        alt="Event poster"
                        class="feed-image"
                        data-view-image="${escapeHTML(imageURL(item.image))}">
                ` : ""}

                <h3>${escapeHTML(item.title || "Event")}</h3>
                <p>Location: ${escapeHTML(item.location || "Not specified")}</p>
                <p>Date: ${escapeHTML(item.date || "Not specified")}</p>
                <p>${escapeHTML(item.description || "")}</p>

                <div class="card-actions">
                    <button class="delete-btn"
                        data-delete-event="${escapeHTML(item._id)}">
                        Delete event
                    </button>
                </div>
            </article>
        `).join("");

    } catch (error) {
        console.error("Events:", error);
        showEmpty(container, "Unable to load events.");
    } finally {
        hideLoading();
    }
}

document.getElementById("eventsContainer").addEventListener("click", event => {
    const image = event.target.closest("[data-view-image]");
    if (image) openImage(image.dataset.viewImage);

    const button = event.target.closest("[data-delete-event]");
    if (button) deleteEvent(button.dataset.deleteEvent);
});

async function deleteEvent(id) {
    if (!confirm("Delete this event?")) return;

    try {
        const response = await apiRequest(
            `${API}/api/events/${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );

        const data = await response.json().catch(() => ({}));

        if (data.success === false) {
            throw new Error(data.message || "Delete failed.");
        }

        toast("Event deleted.");
        loadEvents();

    } catch (error) {
        console.error(error);
        toast(error.message || "Unable to delete event.");
    }
}

// ======================================
// IMAGE VIEWER
// ======================================

function openImage(src) {
    document.getElementById("viewerImage").src = src;
    document.getElementById("imageViewer").hidden = false;
}

function closeImageViewer() {
    document.getElementById("imageViewer").hidden = true;
    document.getElementById("viewerImage").removeAttribute("src");
}

document.getElementById("closeImageViewer").addEventListener("click", closeImageViewer);

document.getElementById("imageViewer").addEventListener("click", event => {
    if (event.target.id === "imageViewer") closeImageViewer();
});

// ======================================
// SUPPORT PLACEHOLDER
// Real chat will be connected to the
// support API and Socket.IO later.
// ======================================

document.querySelectorAll(".filter-button").forEach(button => {
    button.addEventListener("click", () => {
        document.querySelectorAll(".filter-button").forEach(item => {
            item.classList.remove("active");
        });

        button.classList.add("active");
        toast("Support inbox will load when the support service is connected.");
    });
});

// ======================================
// LOGOUT
// ======================================

document.getElementById("logoutBtn").addEventListener("click", async () => {
    if (!confirm("Sign out of the admin workspace?")) return;

    // The final migration will connect this to the server-side admin logout.
    localStorage.removeItem("userId");
    localStorage.removeItem("userEmail");

    window.location.href = "admin-login.html";
});

// ======================================
// STARTUP
// ======================================

document.addEventListener("DOMContentLoaded", () => {
    showAdminTab("overview");
});

