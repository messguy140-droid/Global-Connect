
"use strict";

/*
 * GLOBAL CONNECT ADMIN WORKSPACE
 * API routes marked as pending will be implemented in the backend migration.
 */

const API = window.GLOBAL_CONNECT_API || "http://localhost:3001";

let selectedAnnouncementImage = null;
let selectedEventImage = null;
let allUsers = [];
let allAnnouncements = [];
let allEvents = [];
let allPosts = [];
let allReports = [];
let allConversations = [];
let selectedConversationId = null;
let currentSupportFilter = "open";
let toastTimer = null;

const $ = id => document.getElementById(id);

function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function getId(item) {
    return item?.id || item?._id || item?.conversation_id || "";
}

function getUserId(user) {
    const id = user?.id || user?._id || "";

    return typeof id === "string" ? id.trim() : "";
}

function imageURL(path) {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    return API + (path.startsWith("/") ? path : "/" + path);
}

function getToken() {
    return localStorage.getItem("access_token") || "";
}

async function apiRequest(path, options = {}) {
    const token = getToken();
    const headers = new Headers(options.headers || {});

    if (token) headers.set("Authorization", `Bearer ${token}`);

    const response = await fetch(
        path.startsWith("http") ? path : `${API}${path}`,
        {
            credentials: "include",
            ...options,
            headers
        }
    );

    const contentType = response.headers.get("content-type") || "";
    let data = {};

    if (contentType.includes("application/json")) {
        data = await response.json().catch(() => ({}));
    } else {
        data = await response.text().catch(() => "");
    }

    if (!response.ok) {
        const message = typeof data === "object"
            ? data.message || data.error
            : data;

        throw new Error(message || `Request failed (${response.status})`);
    }

    if (data && typeof data === "object" && data.success === false) {
        throw new Error(data.message || "The requested action failed.");
    }

    return data;
}

function toast(message) {
    const box = $("toast");
    if (!box) return;

    box.textContent = message;
    box.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove("show"), 3200);
}

function showLoading() {
    if ($("adminLoading")) $("adminLoading").style.display = "flex";
}

function hideLoading() {
    if ($("adminLoading")) $("adminLoading").style.display = "none";
}

function showEmpty(container, message) {
    if (!container) return;

    container.innerHTML = `
        <div class="empty-state">
            <strong>${escapeHTML(message)}</strong>
        </div>
    `;
}

function getArray(data, keys = []) {
    if (Array.isArray(data)) return data;

    for (const key of keys) {
        if (Array.isArray(data?.[key])) return data[key];
    }

    return [];
}

function formatDate(value) {
    if (!value) return "Date unavailable";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return escapeHTML(value);

    return escapeHTML(date.toLocaleString());
}

function statusText(value) {
    return String(value || "Active").toLowerCase();
}

function isBanned(user) {
    const status = statusText(user.status || user.account_status);
    return ["banned", "suspended", "blocked", "disabled"].includes(status);
}

function isVip(user) {
    return String(user.membership || "Free").toLowerCase() === "vip";
}

function requireId(id, label = "record") {
    if (!id) {
        toast(`Unable to identify this ${label}.`);
        return false;
    }

    return true;
}

// ======================================
// NAVIGATION
// ======================================

function showAdminTab(tab) {
    const page = $(`${tab}Tab`);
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

    const loaders = {
        overview: loadOverview,
        feed: loadAdminFeed,
        users: loadUsers,
        support: loadSupportConversations,
        history: loadSupportHistory,
        posts: loadPosts,
        events: loadEvents,
        reports: loadReports,
        settings: loadContactDetails
    };

    if (loaders[tab]) loaders[tab]();
}

document.querySelectorAll(".nav-item[data-tab]").forEach(button => {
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
    if ($("todayLabel")) {
        $("todayLabel").textContent = new Date().toLocaleDateString(
            undefined,
            {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric"
            }
        );
    }

    try {
        const data = await apiRequest("/api/admin/stats");

        $("totalMembers").textContent = data.totalMembers ?? "—";
        $("onlineMembers").textContent = data.onlineMembers ?? "—";
        $("openSupport").textContent = data.openSupport ?? "—";
        $("openReports").textContent = data.openReports ?? "—";
        $("vipMembers").textContent = data.vipMembers ?? "—";
        $("bannedMembers").textContent = data.bannedMembers ?? "—";

        if ($("supportStatusText") && data.supportAvailable !== undefined) {
            $("supportStatusText").textContent = data.supportAvailable
                ? "Support is currently available."
                : "Support is currently unavailable.";
        }

        if ($("adminStatus") && data.supportAvailable !== undefined) {
            $("adminStatus").textContent = data.supportAvailable
                ? "Available"
                : "Unavailable";

            $("adminStatus").className = data.supportAvailable
                ? "status-pill online"
                : "status-pill offline";
        }

    } catch (error) {
        console.warn("Admin statistics endpoint not connected yet:", error);

        // Existing member endpoint remains usable while stats is implemented.
        try {
            const users = getArray(
                await apiRequest("/api/admin/users"),
                ["users", "data"]
            );

            $("totalMembers").textContent = users.length;
            $("onlineMembers").textContent = "—";
            $("vipMembers").textContent = users.filter(isVip).length;
            $("bannedMembers").textContent = users.filter(isBanned).length;
        } catch {
            $("totalMembers").textContent = "—";
            $("onlineMembers").textContent = "—";
            $("vipMembers").textContent = "—";
            $("bannedMembers").textContent = "—";
        }

        $("openSupport").textContent = "—";
        $("openReports").textContent = "—";
    }
}

// ======================================
// REFRESH
// ======================================

if ($("refreshBtn")) {
    $("refreshBtn").addEventListener("click", () => {
        const active = document.querySelector(".admin-page.active");
        const tab = active ? active.id.replace("Tab", "") : "overview";

        showAdminTab(tab);
        toast("Refreshing workspace...");
    });
}

if ($("reloadUsers")) {
    $("reloadUsers").addEventListener("click", loadUsers);
}

if ($("reloadPosts")) {
    $("reloadPosts").addEventListener("click", loadPosts);
}

if ($("reloadReports")) {
    $("reloadReports").addEventListener("click", loadReports);
}

if ($("settingsRefresh")) {
    $("settingsRefresh").addEventListener("click", loadContactDetails);
}

// ======================================
// MEMBERS
// ======================================

async function loadUsers() {
    const container = $("usersContainer");
    showLoading();

    try {
        const data = await apiRequest("/api/admin/users");
        allUsers = getArray(data, ["users", "data"]);

        renderUsers();
        updateMemberStatsFromList();

    } catch (error) {
        console.error("Members:", error);
        showEmpty(container, error.message || "Unable to load members.");
    } finally {
        hideLoading();
    }
}

function updateMemberStatsFromList() {
    if ($("totalMembers")) $("totalMembers").textContent = allUsers.length;
    if ($("vipMembers")) $("vipMembers").textContent = allUsers.filter(isVip).length;
    if ($("bannedMembers")) $("bannedMembers").textContent = allUsers.filter(isBanned).length;
}

function renderUsers() {
    const container = $("usersContainer");
    if (!container) return;

    const query = ($("userSearch")?.value || "").trim().toLowerCase();
    const filter = $("userStatusFilter")?.value || "all";

    const filtered = allUsers.filter(user => {
        const searchable = [
            user.fullName,
            user.full_name,
            user.email,
            user.country,
            user.username
        ].join(" ").toLowerCase();

        const matchesSearch = searchable.includes(query);

        const matchesStatus =
            filter === "all" ||
            (filter === "banned" && isBanned(user)) ||
            (filter === "active" && !isBanned(user));

        return matchesSearch && matchesStatus;
    });

    if (!filtered.length) {
        showEmpty(container, "No members match your search.");
        return;
    }

    container.innerHTML = filtered.map(user => {
        const id = getUserId(user);
        const name = user.fullName || user.full_name || user.username || "Member";
        const email = user.email || "No email";
        const country = user.country || "Unknown";
        const membership = user.membership || "Free";
        const verification = user.verificationStatus ||
            user.verification_status || "Pending";
        const banned = isBanned(user);

        const photo = user.profilePicture ||
            user.profile_picture ||
            `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=17243a&color=e6bd70`;

        return `
            <article class="admin-card">
                <img class="user-photo"
                     src="${escapeHTML(imageURL(photo))}"
                     alt="${escapeHTML(name)}"
                     loading="lazy">

                <h3>${escapeHTML(name)}</h3>
                <p>${escapeHTML(email)}</p>
                <p>${escapeHTML(country)}</p>

                <div class="admin-badges">
                    <span class="badge ${isVip(user) ? "vip" : ""}">
                        ${escapeHTML(membership)}
                    </span>
                    <span class="badge verified">
                        ${escapeHTML(verification)}
                    </span>
                    <span class="badge ${banned ? "banned" : ""}">
                        ${banned ? "Banned" : "Active"}
                    </span>
                </div>

                <p class="inline-note">
                    Joined: ${formatDate(user.created_at || user.createdAt)}
                </p>

                <div class="card-actions">
                    <button data-member-action="verify" data-id="${escapeHTML(id)}">
                        Verify
                    </button>

                    <button data-member-action="${banned ? "unban" : "ban"}"
                            data-id="${escapeHTML(id)}">
                        ${banned ? "Unban" : "Ban"}
                    </button>

                    <button class="vip-btn"
                            data-member-action="${isVip(user) ? "revoke-vip" : "grant-vip"}"
                            data-id="${escapeHTML(id)}">
                        ${isVip(user) ? "Revoke VIP" : "Grant VIP"}
                    </button>

                    <button class="delete-btn"
                            data-member-action="delete"
                            data-id="${escapeHTML(id)}">
                        Delete
                    </button>
                </div>
            </article>
        `;
    }).join("");
}

if ($("userSearch")) {
    $("userSearch").addEventListener("input", renderUsers);
}

if ($("userStatusFilter")) {
    $("userStatusFilter").addEventListener("change", renderUsers);
}

if ($("usersContainer")) {
    $("usersContainer").addEventListener("click", event => {
        const button = event.target.closest("[data-member-action]");
        if (!button) return;

        const id = button.dataset.id;
        const action = button.dataset.memberAction;

        if (!requireId(id, "member")) return;

        const actions = {
            verify: () => verifyMember(id),
            ban: () => banMember(id),
            unban: () => unbanMember(id),
            delete: () => deleteMember(id),
            "grant-vip": () => grantVip(id),
            "revoke-vip": () => revokeVip(id)
        };

        if (actions[action]) actions[action]();
    });
}

async function verifyMember(id) {
    if (!confirm("Verify this member?")) return;

    try {
        await apiRequest(`/api/admin/verify/${encodeURIComponent(id)}`, {
            method: "PUT"
        });

        toast("Member verified.");
        await loadUsers();
    } catch (error) {
        toast(error.message || "Verification endpoint is not ready.");
    }
}

async function banMember(id) {
    const userId = String(id || "").trim();

    if (!userId) {
        toast("Member ID is missing.");
        return;
    }

    if (!confirm("Ban this member and restrict account access?")) {
        return;
    }

    try {
        console.log("Sending ban request:", {
            userId,
            url: `${API}/api/admin/ban/${encodeURIComponent(userId)}`
        });

        const result = await apiRequest(
            `/api/admin/ban/${encodeURIComponent(userId)}`,
            {
                method: "PUT"
            }
        );

        console.log("Ban response:", result);

        toast("Member banned successfully.");

        await loadUsers();

    } catch (error) {
        console.error("Ban member failed:", error);
        toast(error.message || "Unable to ban member.");
    }
}

async function unbanMember(id) {
    if (!confirm("Restore this member's account access?")) return;

    try {
        await apiRequest(`/api/admin/unban/${encodeURIComponent(id)}`, {
            method: "PUT"
        });

        toast("Member unbanned.");
        await loadUsers();
    } catch (error) {
        toast(error.message || "Unable to unban member.");
    }
}

async function deleteMember(id) {
    if (!confirm(
        "Permanently delete this member and their account? This action cannot be undone."
    )) return;

    try {
        await apiRequest(`/api/admin/user/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });

        toast("Member deleted.");
        await loadUsers();
    } catch (error) {
        toast(error.message || "Unable to delete member.");
    }
}

// ======================================
// VIP MANAGEMENT
// ======================================

async function grantVip(id) {
    const daysInput = prompt("How many days should this VIP grant last?", "60");
    if (daysInput === null) return;

    const days = Number(daysInput);

    if (!Number.isInteger(days) || days < 1 || days > 365) {
        toast("Enter a whole number between 1 and 365 days.");
        return;
    }

    const reason = prompt("Reason for this manual VIP grant:", "Admin grant");
    if (reason === null) return;

    if (!confirm(`Grant this member VIP for ${days} days?`)) return;

    try {
        await apiRequest("/api/admin/vip/grant", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                targetUserId: id,
                days,
                reason: reason.trim()
            })
        });

        toast(`VIP granted for ${days} days.`);
        await loadUsers();
    } catch (error) {
        toast(error.message || "Unable to grant VIP.");
    }
}

async function revokeVip(id) {
    if (!confirm(
        "Revoke this member's active manually granted VIP subscription?"
    )) return;

    try {
        await apiRequest("/api/admin/vip/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ targetUserId: id })
        });

        toast("Manual VIP grant revoked.");
        await loadUsers();
    } catch (error) {
        toast(error.message || "Unable to revoke VIP.");
    }
}

// ======================================
// ANNOUNCEMENTS
// ======================================

if ($("announcementImage")) {
    $("announcementImage").addEventListener("change", event => {
        selectedAnnouncementImage = event.target.files[0] || null;

        $("announcementFileName").textContent =
            selectedAnnouncementImage?.name || "No image selected";
    });
}

if ($("publishAnnouncement")) {
    $("publishAnnouncement").addEventListener("click", createAnnouncement);
}

async function createAnnouncement() {
    const text = $("announcementText")?.value.trim() || "";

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
        await apiRequest("/api/admin/feed", {
            method: "POST",
            body: form
        });

        $("announcementText").value = "";
        $("announcementImage").value = "";
        $("announcementFileName").textContent = "No image selected";
        selectedAnnouncementImage = null;

        toast("Announcement published.");
        await loadAdminFeed();
    } catch (error) {
        toast(error.message || "Unable to publish announcement.");
    }
}

async function loadAdminFeed() {
    const feed = $("adminFeed");
    if (!feed) return;

    try {
        const data = await apiRequest("/api/admin/feed");
        allAnnouncements = getArray(data, ["announcements", "data"]);
        renderAnnouncements();
    } catch (error) {
        console.error("Announcements:", error);
        showEmpty(feed, error.message || "Unable to load announcements.");
    }
}

function renderAnnouncements() {
    const feed = $("adminFeed");

    if (!allAnnouncements.length) {
        showEmpty(feed, "No announcements have been published yet.");
        return;
    }

    feed.innerHTML = allAnnouncements.map(post => {
        const id = getId(post);
        const image = post.image || post.image_url || "";
        const created = post.createdAt || post.created_at;

        return `
            <article class="admin-card">
                <h3>Global Connect Announcement</h3>
                <p>${escapeHTML(post.text || "")}</p>

                ${image ? `
                    <img src="${escapeHTML(imageURL(image))}"
                         alt="Announcement image"
                         class="feed-image"
                         data-view-image="${escapeHTML(imageURL(image))}">
                ` : ""}

                <p class="inline-note">${formatDate(created)}</p>

                <div class="card-actions">
                    <button class="delete-btn"
                            data-delete-announcement="${escapeHTML(id)}">
                        Delete announcement
                    </button>
                </div>
            </article>
        `;
    }).join("");
}

if ($("adminFeed")) {
    $("adminFeed").addEventListener("click", event => {
        const image = event.target.closest("[data-view-image]");
        if (image) openImage(image.dataset.viewImage);

        const button = event.target.closest("[data-delete-announcement]");
        if (button) deleteAnnouncement(button.dataset.deleteAnnouncement);
    });
}

async function deleteAnnouncement(id) {
    if (!requireId(id, "announcement")) return;
    if (!confirm("Delete this announcement?")) return;

    try {
        await apiRequest(`/api/admin/feed/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });

        toast("Announcement deleted.");
        await loadAdminFeed();
    } catch (error) {
        toast(error.message || "Unable to delete announcement.");
    }
}

// ======================================
// COMMUNITY POSTS
// ======================================

async function loadPosts() {
    const container = $("adminPosts");
    if (!container) return;

    showLoading();

    try {
        const data = await apiRequest("/api/posts");
        allPosts = getArray(data, ["posts", "data"]);
        renderPosts();
    } catch (error) {
        console.error("Posts:", error);
        showEmpty(container, error.message || "Unable to load community posts.");
    } finally {
        hideLoading();
    }
}

function renderPosts() {
    const container = $("adminPosts");

    if (!allPosts.length) {
        showEmpty(container, "No community posts found.");
        return;
    }

    container.innerHTML = allPosts.map(post => {
        const id = getId(post);
        const name = post.fullName || post.full_name || "Member";
        const profile = post.profilePicture || post.profile_picture;
        const photo = profile
            ? imageURL(profile)
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}`;

        const image = post.image || post.image_url || "";

        return `
            <article class="admin-card">
                <img class="user-photo"
                     src="${escapeHTML(photo)}"
                     alt="Member profile">

                <h3>${escapeHTML(name)}</h3>
                <p>${escapeHTML(post.text || post.content || "")}</p>

                ${image ? `
                    <img src="${escapeHTML(imageURL(image))}"
                         alt="Community post"
                         class="feed-image"
                         data-view-image="${escapeHTML(imageURL(image))}">
                ` : ""}

                <p class="inline-note">
                    Likes: ${Array.isArray(post.likes) ? post.likes.length : 0}
                    · Comments: ${Array.isArray(post.comments) ? post.comments.length : 0}
                </p>

                <div class="card-actions">
                    <button class="delete-btn"
                            data-delete-post="${escapeHTML(id)}">
                        Delete post
                    </button>
                </div>
            </article>
        `;
    }).join("");
}

if ($("adminPosts")) {
    $("adminPosts").addEventListener("click", event => {
        const image = event.target.closest("[data-view-image]");
        if (image) openImage(image.dataset.viewImage);

        const button = event.target.closest("[data-delete-post]");
        if (button) deletePost(button.dataset.deletePost);
    });
}

async function deletePost(id) {
    if (!requireId(id, "post")) return;
    if (!confirm("Permanently delete this community post?")) return;

    try {
        await apiRequest(`/api/admin/post/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });

        toast("Post deleted.");
        await loadPosts();
    } catch (error) {
        toast(error.message || "Unable to delete post.");
    }
}

// ======================================
// EVENTS
// ======================================

if ($("eventImage")) {
    $("eventImage").addEventListener("change", event => {
        selectedEventImage = event.target.files[0] || null;

        const preview = $("eventPreview");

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
}

if ($("createEventBtn")) {
    $("createEventBtn").addEventListener("click", createEvent);
}

async function createEvent() {
    const title = $("eventTitle").value.trim();
    const location = $("eventLocation").value.trim();
    const date = $("eventDate").value;
    const description = $("eventDescription").value.trim();

    if (!title || !location || !date || !description) {
        toast("Complete all event details.");
        return;
    }

    const form = new FormData();
    form.append("title", title);
    form.append("location", location);
    form.append("date", new Date(date).toISOString());
    form.append("description", description);

    if (selectedEventImage) {
        form.append("image", selectedEventImage);
    }

    try {
        await apiRequest("/api/admin/events", {
            method: "POST",
            body: form
        });

        $("eventTitle").value = "";
        $("eventLocation").value = "";
        $("eventDate").value = "";
        $("eventDescription").value = "";
        $("eventImage").value = "";

        if ($("eventPreview").dataset.objectUrl) {
            URL.revokeObjectURL($("eventPreview").dataset.objectUrl);
        }

        $("eventPreview").hidden = true;
        $("eventPreview").removeAttribute("src");
        selectedEventImage = null;

        toast("Event created.");
        await loadEvents();
    } catch (error) {
        toast(error.message || "Unable to create event.");
    }
}

async function loadEvents() {
    const container = $("eventsContainer");
    if (!container) return;

    showLoading();

    try {
        const data = await apiRequest("/api/events");
        allEvents = getArray(data, ["events", "data"]);
        renderEvents();
    } catch (error) {
        console.error("Events:", error);
        showEmpty(container, error.message || "Unable to load events.");
    } finally {
        hideLoading();
    }
}

function renderEvents() {
    const container = $("eventsContainer");

    if (!allEvents.length) {
        showEmpty(container, "No events yet. Create your first event above.");
        return;
    }

    container.innerHTML = allEvents.map(item => {
        const id = getId(item);
        const image = item.image || item.image_url || "";

        return `
            <article class="admin-card">
                ${image ? `
                    <img src="${escapeHTML(imageURL(image))}"
                         alt="Event poster"
                         class="feed-image"
                         data-view-image="${escapeHTML(imageURL(image))}">
                ` : ""}

                <h3>${escapeHTML(item.title || "Event")}</h3>
                <p>Location: ${escapeHTML(item.location || "Not specified")}</p>
                <p>Date: ${formatDate(item.date || item.event_date)}</p>
                <p>${escapeHTML(item.description || "")}</p>

                <div class="card-actions">
                    <button class="delete-btn"
                            data-delete-event="${escapeHTML(id)}">
                        Delete event
                    </button>
                </div>
            </article>
        `;
    }).join("");
}

if ($("eventsContainer")) {
    $("eventsContainer").addEventListener("click", event => {
        const image = event.target.closest("[data-view-image]");
        if (image) openImage(image.dataset.viewImage);

        const button = event.target.closest("[data-delete-event]");
        if (button) deleteEvent(button.dataset.deleteEvent);
    });
}

async function deleteEvent(id) {
    if (!requireId(id, "event")) return;
    if (!confirm("Delete this event?")) return;

    try {
        await apiRequest(`/api/admin/events/${encodeURIComponent(id)}`, {
            method: "DELETE"
        });

        toast("Event deleted.");
        await loadEvents();
    } catch (error) {
        toast(error.message || "Unable to delete event.");
    }
}

// ======================================
// SUPPORT INBOX
// ======================================

async function loadSupportConversations() {
    const container = $("supportConversationList");
    if (!container) return;

    try {
        const data = await apiRequest("/api/admin/support/conversations");
        allConversations = getArray(data, ["conversations", "data"]);

        renderSupportConversations();

        const openCount = allConversations.filter(item =>
            String(item.status || "open").toLowerCase() !== "resolved"
        ).length;

        $("supportNavCount").textContent = openCount;
        $("conversationCount").textContent = allConversations.length;

        if ($("supportAvailability")) {
            $("supportAvailability").textContent = "Connected";
            $("supportAvailability").className = "status-pill online";
        }
    } catch (error) {
        console.error("Support inbox:", error);
        showEmpty(container, error.message || "Unable to load support conversations.");
    }
}

function renderSupportConversations() {
    const container = $("supportConversationList");
    const query = ($("supportSearch")?.value || "").trim().toLowerCase();

    const filtered = allConversations.filter(item => {
        const status = String(item.status || "open").toLowerCase();

        const matchesFilter =
            currentSupportFilter === "all" ||
            (currentSupportFilter === "open" && status !== "resolved") ||
            (currentSupportFilter === "resolved" && status === "resolved");

        const member = item.member || item.profiles || {};
        const name = item.full_name || item.fullName ||
            member.full_name || member.fullName || item.member_name || "";

        const searchable = [
            name,
            item.subject,
            item.last_message,
            item.status
        ].join(" ").toLowerCase();

        return matchesFilter && searchable.includes(query);
    });

    $("conversationCount").textContent = filtered.length;

    if (!filtered.length) {
        showEmpty(container, "No conversations in this view.");
        return;
    }

    container.innerHTML = filtered.map(item => {
        const id = getId(item);
        const member = item.member || item.profiles || {};
        const name = item.full_name || item.fullName ||
            member.full_name || member.fullName || item.member_name || "Member";

        const active = String(id) === String(selectedConversationId);

        return `
            <div class="conversation-item ${active ? "active" : ""}"
                 data-conversation-id="${escapeHTML(id)}">
                <strong>${escapeHTML(name)}</strong>
                <small>${escapeHTML(item.subject || item.last_message || "Support conversation")}</small>
                <small>${escapeHTML(item.status || "open")} · ${formatDate(item.updated_at || item.created_at)}</small>
            </div>
        `;
    }).join("");
}

if ($("supportSearch")) {
    $("supportSearch").addEventListener("input", renderSupportConversations);
}

document.querySelectorAll(".filter-button").forEach(button => {
    button.addEventListener("click", () => {
        document.querySelectorAll(".filter-button").forEach(item => {
            item.classList.remove("active");
        });

        button.classList.add("active");
        currentSupportFilter = button.dataset.filter || "open";
        renderSupportConversations();
    });
});

if ($("supportConversationList")) {
    $("supportConversationList").addEventListener("click", event => {
        const item = event.target.closest("[data-conversation-id]");
        if (!item) return;

        openSupportConversation(item.dataset.conversationId);
    });
}

async function openSupportConversation(id) {
    if (!requireId(id, "conversation")) return;

    selectedConversationId = id;
    renderSupportConversations();

    const conversation = allConversations.find(item =>
        String(getId(item)) === String(id)
    );

    const member = conversation?.member || conversation?.profiles || {};
    const name = conversation?.full_name ||
        conversation?.fullName ||
        member.full_name ||
        member.fullName ||
        conversation?.member_name ||
        "Member";

    $("supportChatPlaceholder").hidden = true;
    $("supportChatArea").hidden = false;
    $("supportMemberName").textContent = name;
    $("supportMemberAvatar").textContent = name.charAt(0).toUpperCase();
    $("supportMemberStatus").textContent =
        conversation?.status || "Support conversation";

    $("supportReply").disabled = false;
    $("sendSupportReply").disabled = false;

    await loadSupportMessages(id);
}

async function loadSupportMessages(id) {
    const container = $("supportMessages");
    showLoading();

    try {
        const data = await apiRequest(
            `/api/admin/support/conversations/${encodeURIComponent(id)}/messages`
        );

        const messages = getArray(data, ["messages", "data"]);

        if (!messages.length) {
            showEmpty(container, "No messages in this conversation yet.");
            return;
        }

        container.innerHTML = messages.map(message => {
            const adminMessage =
                message.sender_role === "admin" ||
                message.is_admin === true ||
                message.sender_id === message.admin_id;

            return `
                <div class="message-bubble ${adminMessage ? "admin" : ""}">
                    ${escapeHTML(message.message || message.content || message.text || "")}
                    <small>${formatDate(message.created_at || message.createdAt)}</small>
                </div>
            `;
        }).join("");

        container.scrollTop = container.scrollHeight;
    } catch (error) {
        showEmpty(container, error.message || "Unable to load messages.");
    } finally {
        hideLoading();
    }
}

if ($("sendSupportReply")) {
    $("sendSupportReply").addEventListener("click", sendSupportReply);
}

async function sendSupportReply() {
    if (!requireId(selectedConversationId, "conversation")) return;

    const message = $("supportReply").value.trim();

    if (!message) {
        toast("Write a reply first.");
        return;
    }

    const button = $("sendSupportReply");
    button.disabled = true;

    try {
        await apiRequest(
            `/api/admin/support/conversations/${encodeURIComponent(selectedConversationId)}/messages`,
            {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message })
            }
        );

        $("supportReply").value = "";
        await loadSupportMessages(selectedConversationId);
        toast("Reply sent.");
    } catch (error) {
        toast(error.message || "Unable to send reply.");
    } finally {
        button.disabled = false;
    }
}

if ($("supportReply")) {
    $("supportReply").addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            sendSupportReply();
        }
    });
}

if ($("resolveSupportBtn")) {
    $("resolveSupportBtn").addEventListener("click", resolveSupportConversation);
}

async function resolveSupportConversation() {
    if (!requireId(selectedConversationId, "conversation")) return;
    if (!confirm("Mark this support conversation as resolved?")) return;

    try {
        await apiRequest(
            `/api/admin/support/conversations/${encodeURIComponent(selectedConversationId)}`,
            {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ status: "resolved" })
            }
        );

        toast("Conversation resolved.");
        $("supportChatArea").hidden = true;
        $("supportChatPlaceholder").hidden = false;
        selectedConversationId = null;

        await loadSupportConversations();
    } catch (error) {
        toast(error.message || "Unable to resolve conversation.");
    }
}

// ======================================
// SUPPORT HISTORY
// ======================================

async function loadSupportHistory() {
    const container = $("supportHistoryList");
    if (!container) return;

    try {
        const data = await apiRequest(
            "/api/admin/support/conversations?status=resolved"
        );

        const conversations = getArray(data, ["conversations", "data"])
            .filter(item =>
                String(item.status || "").toLowerCase() === "resolved"
            );

        if (!conversations.length) {
            showEmpty(container, "No resolved support conversations yet.");
            return;
        }

        container.innerHTML = conversations.map(item => {
            const member = item.member || item.profiles || {};
            const name = item.full_name || item.fullName ||
                member.full_name || member.fullName || "Member";

            return `
                <article class="history-item">
                    <strong>${escapeHTML(name)}</strong>
                    <p>${escapeHTML(item.subject || "Support conversation")}</p>
                    <small>${formatDate(item.updated_at || item.created_at)}</small>
                </article>
            `;
        }).join("");
    } catch (error) {
        showEmpty(container, error.message || "Unable to load support history.");
    }
}

// ======================================
// REPORTS
// ======================================

async function loadReports() {
    const container = $("reportsContainer");
    if (!container) return;

    try {
        const status = $("reportStatusFilter")?.value || "open";
        const data = await apiRequest(
            `/api/admin/reports?status=${encodeURIComponent(status)}`
        );

        allReports = getArray(data, ["reports", "data"]);
        renderReports();
    } catch (error) {
        console.error("Reports:", error);
        showEmpty(container, error.message || "Reports API is not connected yet.");
    }
}

function renderReports() {
    const container = $("reportsContainer");
    const query = ($("reportSearch")?.value || "").trim().toLowerCase();

    const filtered = allReports.filter(report => {
        const text = [
            report.subject,
            report.description,
            report.reason,
            report.reported_member,
            report.reporter_name,
            report.status
        ].join(" ").toLowerCase();

        return text.includes(query);
    });

    if (!filtered.length) {
        showEmpty(container, "No reports found.");
        return;
    }

    container.innerHTML = filtered.map(report => {
        const id = getId(report);

        return `
            <article class="admin-card">
                <h3>${escapeHTML(report.subject || report.reason || "Member report")}</h3>
                <p>${escapeHTML(report.description || report.details || "No details provided.")}</p>
                <p>Reporter: ${escapeHTML(report.reporter_name || "Member")}</p>
                <p>Reported member: ${escapeHTML(report.reported_member_name || report.reported_member || "Not specified")}</p>
                <p>Status: ${escapeHTML(report.status || "Open")}</p>
                <p class="inline-note">${formatDate(report.created_at)}</p>
                <div class="card-actions">
                    <button data-report-action="resolve" data-id="${escapeHTML(id)}">Resolve</button>
                    <button class="delete-btn" data-report-action="dismiss" data-id="${escapeHTML(id)}">Dismiss</button>
                </div>
            </article>
        `;
    }).join("");
}

if ($("reportSearch")) {
    $("reportSearch").addEventListener("input", renderReports);
}

if ($("reportStatusFilter")) {
    $("reportStatusFilter").addEventListener("change", loadReports);
}

if ($("reportsContainer")) {
    $("reportsContainer").addEventListener("click", async event => {
        const button = event.target.closest("[data-report-action]");
        if (!button) return;

        const id = button.dataset.id;
        const action = button.dataset.reportAction;

        if (!requireId(id, "report")) return;
        if (!confirm(`${action === "resolve" ? "Resolve" : "Dismiss"} this report?`)) return;

        try {
            await apiRequest(`/api/admin/reports/${encodeURIComponent(id)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    status: action === "resolve" ? "resolved" : "dismissed"
                })
            });

            toast("Report updated.");
            await loadReports();
        } catch (error) {
            toast(error.message || "Unable to update report.");
        }
    });
}

// ======================================
// CONTACT SETTINGS
// ======================================

async function loadContactDetails() {
    try {
        const data = await apiRequest("/api/admin/contact-details");
        const details = data.contact || data.data || data;

        $("supportEmailInput").value = details.support_email || "";
        $("supportPhoneInput").value = details.support_phone || "";

        $("currentSupportEmail").textContent =
            details.support_email || "Not set";

        $("currentSupportPhone").textContent =
            details.support_phone || "Not set";
    } catch (error) {
        console.error("Contact settings:", error);
        toast(error.message || "Unable to load contact details.");
    }
}

if ($("saveContactDetails")) {
    $("saveContactDetails").addEventListener("click", saveContactDetails);
}

async function saveContactDetails() {
    const email = $("supportEmailInput").value.trim();
    const phone = $("supportPhoneInput").value.trim();

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        toast("Enter a valid support email address.");
        return;
    }

    if (phone && !/^\+?[0-9()\-\s]{7,20}$/.test(phone)) {
        toast("Enter a valid support phone number.");
        return;
    }

    try {
        await apiRequest("/api/admin/contact-details", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                support_email: email,
                support_phone: phone
            })
        });

        $("currentSupportEmail").textContent = email || "Not set";
        $("currentSupportPhone").textContent = phone || "Not set";

        toast("Support contact details saved.");
    } catch (error) {
        toast(error.message || "Unable to save contact details.");
    }
}

// ======================================
// IMAGE VIEWER
// ======================================

function openImage(src) {
    if (!$("imageViewer") || !$("viewerImage")) return;

    $("viewerImage").src = src;
    $("imageViewer").hidden = false;
}

function closeImageViewer() {
    if (!$("imageViewer") || !$("viewerImage")) return;

    $("imageViewer").hidden = true;
    $("viewerImage").removeAttribute("src");
}

if ($("closeImageViewer")) {
    $("closeImageViewer").addEventListener("click", closeImageViewer);
}

if ($("imageViewer")) {
    $("imageViewer").addEventListener("click", event => {
        if (event.target.id === "imageViewer") closeImageViewer();
    });
}

document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeImageViewer();
});

// ======================================
// LOGOUT
// ======================================

if ($("logoutBtn")) {
    $("logoutBtn").addEventListener("click", async () => {
        if (!confirm("Sign out of the admin workspace?")) return;

        try {
            await apiRequest("/api/auth/logout", {
                method: "POST"
            });
        } catch (error) {
            console.warn("Server logout returned an error:", error);
        }

        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("userId");
        localStorage.removeItem("userEmail");
        localStorage.removeItem("user");

        sessionStorage.clear();
        window.location.href = "login.html";
    });
}

// ======================================
// STARTUP
// ======================================

document.addEventListener("DOMContentLoaded", async () => {
    try {
        showLoading();

        // Verify the current authenticated session.
        const auth = await apiRequest("/api/auth/me");

        // Administrator status comes from trusted Supabase app_metadata.
        if (auth.isAdmin !== true) {
            throw new Error("Administrator access is required.");
        }

        console.log("Administrator session verified.");

        await loadOverview();
        await loadAdminFeed();

    } catch (error) {
        console.error("Admin startup error:", error);

        toast(
            error.message || "Unable to verify administrator session."
        );

        // Temporarily stay on this page so the error can be inspected.
        const loading = document.getElementById("adminLoading");

        if (loading) {
            loading.style.display = "none";
        }

    } finally {
        hideLoading();
    }
});
