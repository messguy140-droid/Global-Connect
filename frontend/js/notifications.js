
const API = window.GC_API_BASE;

const userId = localStorage.getItem("userId");
const token = localStorage.getItem("access_token");

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function authHeaders(extra = {}) {
    return token
        ? { Authorization: `Bearer ${token}`, ...extra }
        : { ...extra };
}

function formatNotifTime(value) {
    if (!value) return "Just now";

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? "Just now"
        : date.toLocaleString();
}

async function markNotificationRead(notificationId) {
    if (!notificationId || (!token && !localStorage.getItem("refresh_token"))) return;

    try {
        const response = await fetch(
            `${API}/api/notifications/${encodeURIComponent(notificationId)}/read`,
            {
                method: "PATCH",
                headers: authHeaders()
            }
        );

        if (!response.ok) {
            console.error("Could not mark notification as read.");
        }
    } catch (error) {
        console.error("Mark notification read error:", error);
    }
}

async function loadNotifications() {
    const box = document.getElementById("notifications");

    if (!box) return;

    if (!userId) {
        box.innerHTML = `
            <div class="notif-state">
                Please log in to view your notifications.
            </div>
        `;
        return;
    }

    try {
        const response = await fetch(
            `${API}/api/notifications/${encodeURIComponent(userId)}`,
            {
                headers: authHeaders()
            }
        );

        if (response.status === 401) {
            localStorage.removeItem("access_token");
            window.location.href = "login.html";
            return;
        }

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }

        const payload = await response.json();

        const notifications = Array.isArray(payload)
            ? payload
            : (payload.notifications || payload.data || []);

        const isVip = payload.membership === "VIP";

        if (!Array.isArray(notifications) || notifications.length === 0) {
            box.innerHTML = `
                <div class="notif-state">
                    No notifications yet.
                </div>
            `;
            return;
        }

        box.innerHTML = notifications.map(notification => {
            const type = String(notification.type || "")
                .toLowerCase();

            const title = escapeHTML(
                notification.title || "Notification"
            );

            const message = escapeHTML(
                notification.message || ""
            );

            const time = escapeHTML(
                formatNotifTime(notification.created_at)
            );

            const notificationId = escapeHTML(
                notification.id || ""
            );

            const isRead = notification.is_read === true;

            const unreadClass = isRead ? "" : "unread";

            // VIP liker information is supplied only by the backend.
            const liker = type === "like" && isVip
                ? notification.sender
                : null;

            const likerName = liker
                ? escapeHTML(liker.fullName || "Member")
                : "";

            const likerPicture = liker?.profilePicture
                ? escapeHTML(liker.profilePicture)
                : "";

            const profileButton = liker
                ? `
                    <button
                        type="button"
                        class="notif-profile-btn"
                        data-profile-id="${escapeHTML(liker.id)}">
                        View Profile
                    </button>
                    <button
                        type="button"
                        class="notif-message-btn"
                        data-message-id="${escapeHTML(liker.id)}">
                        Message
                    </button>
                `
                : "";

            const upgradeButton = type === "like" && !isVip
                ? `
                    <button
                        type="button"
                        class="notif-upgrade-btn">
                        Upgrade to VIP
                    </button>
                `
                : "";

            const avatar = liker
                ? (
                    likerPicture
                        ? `<img
                            class="notif-avatar"
                            src="${likerPicture}"
                            alt="${likerName}"
                            loading="lazy">`
                        : `<div class="notif-avatar notif-avatar-placeholder">
                            ${escapeHTML(likerName.charAt(0).toUpperCase())}
                        </div>`
                )
                : "";

            return `
                <div
                    class="notification-card ${unreadClass}"
                    data-notification-id="${notificationId}"
                    data-type="${escapeHTML(type)}"
                    data-target-id="${escapeHTML(notification.target_id || "")}">

                    ${avatar}

                    <div class="notification-content">
                        <div class="notification-title">
                            ${likerName || title}
                        </div>

                        <div class="notification-message">
                            ${liker
                                ? "Liked your profile. You can view their profile or message them."
                                : message}
                        </div>

                        <div class="notification-time">
                            ${time}
                        </div>

                        <div class="notification-actions">
                            ${profileButton}
                            ${upgradeButton}
                            ${type === "like" && liker
                                ? profileButton.replace(
                                    /<button[\s\S]*?<\/button>/,
                                    ""
                                )
                                : ""}
                        </div>
                    </div>
                </div>
            `;
        }).join("");

        // Attach event handlers after rendering.
        box.querySelectorAll(".notification-card").forEach(card => {
            const notificationId = card.dataset.notificationId;
            const type = card.dataset.type;
            const targetId = card.dataset.targetId;

            card.addEventListener("click", async event => {
                if (event.target.closest("button")) return;

                if (card.classList.contains("unread")) {
                    await markNotificationRead(notificationId);
                    card.classList.remove("unread");
                }

                openNotification(type, targetId);
            });
        });

        box.querySelectorAll(".notif-profile-btn").forEach(button => {
            button.addEventListener("click", async () => {
                const profileId = button.dataset.profileId;

                await markNotificationRead(
                    button.closest(".notification-card")
                        ?.dataset.notificationId
                );

                window.location.href =
                    `profile.html?id=${encodeURIComponent(profileId)}`;
            });
        });

        box.querySelectorAll(".notif-message-btn").forEach(button => {
            button.addEventListener("click", async () => {
                const memberId = button.dataset.messageId;

                await markNotificationRead(
                    button.closest(".notification-card")
                        ?.dataset.notificationId
                );

                window.location.href =
                    `chat.html?id=${encodeURIComponent(memberId)}`;
            });
        });

        box.querySelectorAll(".notif-upgrade-btn").forEach(button => {
            button.addEventListener("click", () => {
                window.location.href = "vip.html";
            });
        });

    } catch (error) {
        console.error("Error loading notifications:", error);

        box.innerHTML = `
            <div class="notif-state">
                Failed to load notifications.
            </div>
        `;
    }
}

function openNotification(type, targetId) {
    const normalized = String(type || "").toLowerCase();

    if (normalized === "chat" || normalized === "message") {
        window.location.href = targetId
            ? `chat.html?id=${encodeURIComponent(targetId)}`
            : "messages.html";

    } else if (
        normalized === "match" ||
        normalized === "request"
    ) {
        window.location.href = "mymatches.html";

    } else if (normalized === "like") {
        // Free members receive no target ID for likes.
        // VIP liker actions are handled by their dedicated buttons.
        window.location.href = "discover.html?tab=likes-you";


    } else if (normalized === "event") {
        window.location.href = "discover.html?tab=events";

    } else if (normalized === "announcement") {
        window.location.href = "discover.html?tab=posts";

    } else {

        console.log("Unknown notification type:", type, targetId);
    }
}

loadNotifications();
