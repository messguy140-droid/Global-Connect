const API = "https://global-connect-api.onrender.com";
const userId = localStorage.getItem("userId");
const grid = document.getElementById("matchesGrid");

loadMatches();

async function loadMatches() {
    try {
        const res = await fetch(`${API}/api/my-matches/${userId}`);
        const matches = await res.json();
        grid.innerHTML = "";

        if (matches.length === 0) {
            grid.innerHTML = `<div style="text-align:center; padding: 20px; color: #888;">No Matches Yet ❤️</div>`;
            return;
        }

        matches.forEach(match => {
            const person = match.sender._id === userId ? match.receiver : match.sender;
            const profilePic = person.profilePicture 
                ? API + person.profilePicture 
                : 'https://ui-avatars.com/api/?name=' + encodeURIComponent(person.fullName);

            grid.innerHTML += `
            <div class="match-card">
                <img src="${profilePic}" class="match-img" alt="${person.fullName}">
                <h3>${person.fullName}, ${person.age || '?'}</h3>
                
                <div class="match-info">
                    <p><span>📍</span> ${person.country || 'Location not set'}</p>
                    ${person.occupation ? `<p><span>💼</span> ${person.occupation}</p>` : ''}
                    ${person.hobbies ? `<p><span>🎨</span> ${person.hobbies}</p>` : ''}
                    ${person.interest ? `<p><span>✨</span> ${person.interest}</p>` : ''}
                </div>

                <div class="actions">
                    ${
                        match.status === "Approved"
                        ? `<button class="msg-btn" onclick="openChat('${person._id}')">Send Message</button>`
                        : `<button class="msg-btn" style="background:#ddd;" disabled>⏳ Waiting</button>`
                    }
                </div>
            </div>
            `;
        });
    } catch(err) {
        console.error("Error loading matches:", err);
    }
}

function openChat(id) {
    window.location.href = `chat.html?id=${id}`;
}