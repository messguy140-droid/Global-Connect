const API = "https://global-connect-api.onrender.com";
const userId = localStorage.getItem("userId");

loadNotifications();

async function loadNotifications() {
    try {
        const res = await fetch(`${API}/api/notifications/${userId}`);
        const notifications = await res.json();
        
        const box = document.getElementById("notifications");
        box.innerHTML = "";

        if (notifications.length === 0) {
            box.innerHTML = `
                <h3 style="text-align:center; color:#888; margin-top:20px;">
                    No notifications yet ❤️
                </h3>
            `;
            return;
        }

        notifications.forEach(n => {
            box.innerHTML += `
                <div class="notification-card" onclick="openNotification('${n.type}', '${n.targetId}')">
                    <div class="notification-title">${n.title}</div>
                    <div class="notification-message">${n.message}</div>
                    <div class="notification-time">
                        ${new Date(n.createdAt).toLocaleString()}
                    </div>
                </div>
            `;
        });
    } catch (err) {
        console.error("Error loading notifications:", err);
        document.getElementById("notifications").innerHTML = `
            <h3 style="text-align:center; color:red; margin-top:20px;">
                Failed to load notifications ☹️
            </h3>
        `;
    }
}

function openNotification(type, targetId) {
    // Check the notification type and redirect accordingly
    if (type === 'chat') {
        // Redirect to the specific chat with that user
        window.location.href = `chat.html?id=${targetId}`;
    } else if (type === 'match') {
        // Redirect to your matches page
        window.location.href = `mymatches.html`;
    } else {
        // Fallback for unknown types
        console.log("Unknown notification type:", type);
    }
}