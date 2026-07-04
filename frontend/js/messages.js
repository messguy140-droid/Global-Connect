const API = "https://global-connect-api.onrender.com";

const userId = localStorage.getItem("userId");

const chatList = document.getElementById("chatList");

loadChats();

async function loadChats(){

    try{

        const res = await fetch(`${API}/api/messages-list/${userId}`);

        const chats = await res.json();

        chatList.innerHTML = "";

        if(chats.length===0){

            chatList.innerHTML = `

            <div class="empty-chat">

                <div class="empty-icon">💬</div>

                <h2>No Conversations Yet</h2>

                <p>

                    When you match with someone,

                    your conversations will appear here.

                </p>

            </div>

            `;

            return;

        }

        chats.forEach(chat=>{

            const photo = chat.profilePicture

                ? API + chat.profilePicture

                : `https://ui-avatars.com/api/?name=${encodeURIComponent(chat.fullName)}&background=ff4d6d&color=fff`;

            const time = formatTime(chat.time);

            const preview = chat.lastMessage || "Start chatting...";

            const unread = chat.unread || 0;

            chatList.innerHTML += `

            <div class="chat-card"

                onclick="openChat('${chat._id}')">

                <div class="chat-avatar">

                    <img src="${photo}">

                    ${chat.online ? `<div class="chat-online"></div>` : ""}

                </div>

                <div class="chat-info">

                    <div class="chat-top">

                        <div class="chat-name">

                            ${chat.fullName}

                        </div>

                        <div class="chat-time">

                            ${time}

                        </div>

                    </div>

                    <div class="chat-message">

                        ${chat.seen ? "✓✓ " : "✓ "}${preview}

                    </div>

                </div>

                ${Number(unread) > 0 ? `

                <div class="unread">
                   
                    ${Number(unread)}

                </div>

                ` : ""}

            </div>

            `;

        });

    }

    catch(err){

        console.log(err);

    }

}

function openChat(id){

    window.location.href = `chat.html?id=${id}`;

}

function formatTime(date){

    const d = new Date(date);

    const now = new Date();

    const diff = (now - d) / 1000;

    if(diff < 60){

        return "Now";

    }

    if(diff < 3600){

        return Math.floor(diff / 60) + "m";

    }

    if(diff < 86400){

        return Math.floor(diff / 3600) + "h";

    }

    return d.toLocaleDateString([],{

        day:"numeric",

        month:"short"

    });

}