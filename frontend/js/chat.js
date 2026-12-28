const API = "https://global-connect-api.onrender.com";
const userId = localStorage.getItem("userId");

const socket = io(API);

socket.emit("join", userId);

const params = new URLSearchParams(window.location.search);
const otherUser = params.get("id");

// ==========================
// Voice Recording
// ==========================

let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let stream = null;

// Add this line here so the function can find it
let isSendingVoice = false;

// Safety check: if no ID, redirect back to matches
if (!otherUser) {
    window.location.href = "mymatches.html";
}

const messagesBox = document.getElementById("messages");
const input = document.getElementById("message");
const typingIndicator = document.getElementById("typingIndicator");
let selectedMessage = null;
let typingTimeout;

const reactionMenu = document.getElementById("reactionMenu");
const emojiBtn = document.getElementById("emojiBtn");

const emojiPicker = document.getElementById("emojiPicker");

loadHeader();
loadMessages();

// Typing Indicator Logic
socket.on("typing", (data) => {
    if (String(data.senderId) === String(otherUser)) {
        typingIndicator.style.display = "block";
    }
});

socket.on("stopTyping", (data) => {
    if (String(data.senderId) === String(otherUser)) {
        typingIndicator.style.display = "none";
    }
});

input.addEventListener("input",()=>{
    socket.emit("typing",{
        senderId:userId,
        receiverId:otherUser
    });
    clearTimeout(typingTimeout);
    typingTimeout=setTimeout(()=>{
        socket.emit("stopTyping",{
            senderId:userId,
            receiverId:otherUser
        });
    },1000);
});

async function loadHeader() {
    try {
        const res = await fetch(`${API}/api/profile/${otherUser}`);
        const user = await res.json();
        const photo = user.profilePicture
            ? API + user.profilePicture
            : `https://ui-avatars.com/api/?name=${encodeURIComponent(user.fullName)}&background=ff4d6d&color=fff`;

        document.getElementById("chatPhoto").src = photo;
        document.getElementById("chatName").innerHTML = user.fullName;

        const status = await fetch(`${API}/api/user/status/${otherUser}`);
        const s = await status.json();
        document.getElementById("chatStatus").innerHTML = s.online ? "🟢 Online" : "Last seen recently";
    } catch (err) {
        console.log(err);
    }
}

async function loadMessages() {
    try {
        const res = await fetch(`${API}/api/messages/${userId}/${otherUser}`);
        const messages = await res.json();
        
        messagesBox.innerHTML = "";
        
        messages.forEach(msg => {
            const mine = String(msg.senderId) === String(userId);
            const date = new Date(msg.createdAt);
            const timeString = date.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit"
            });
            
            let statusTicks = "";
            if (mine) {
                statusTicks = msg.seen ? "✓✓" : "✓";
            }
            
            let content = "";
            
            // Image
            if (msg.image) {
                const imgPath = msg.image.startsWith("http") ? msg.image : API + msg.image;
                content += `
                    <img src="${imgPath}" class="chat-image" onclick="openImage('${imgPath}')">
                `;
            }
            
            // Voice Note (Cleaned up: only one block now)
            if (msg.voice) {
                // Check if we already have this audio in the DOM to avoid re-initializing
                // Or just make sure you aren't creating them if they aren't needed
                content += `
                    <audio controls class="voice-player">
                        <source src="${API + msg.voice}" type="audio/webm">
                    </audio>
                `;
            }
            
            // Text
            if (msg.message) {
                content += `
                    <div class="bubble-text">
                        ${msg.message}
                    </div>
                `;
            }
            
            messagesBox.innerHTML += `
                <div class="message-row ${mine ? "me" : "them"}" oncontextmenu="showReactionMenu(event,'${msg._id}')">
                    <div class="bubble">
                        ${content}
                        ${msg.reaction ? `
                            <div class="message-reaction">
                                ${msg.reaction}
                            </div>
                        ` : ""}
                        <div class="bubble-footer">
                            <span class="time">${timeString}</span>
                            ${mine ? `<span class="ticks">${statusTicks}</span>` : ""}
                        </div>
                    </div>
                </div>
            `;
        });
        
        messagesBox.scrollTop = messagesBox.scrollHeight;
    }
    catch (err) {
        console.log(err);
    }
}

function formatMessageTime(date){

    const d=new Date(date);

    return d.toLocaleTimeString([],{

        hour:"2-digit",

        minute:"2-digit"

    });

}

async function sendMessage() {
    const message = input.value.trim();
    if (message === "") return;

    try {
        const res = await fetch(`${API}/api/messages`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                senderId: userId,
                receiverId: otherUser,
                message: message
            })
        });

        const data = await res.json();

        if (!data.success) {
            showToast("✅ Message sent");
            return;
        }

        input.value = "";
        await loadMessages();
    } catch (err) {
        console.log(err);
    }
}

input.addEventListener("keypress", function(e) {
    if (e.key === "Enter") {
        sendMessage();
    }
});

const imageBtn = document.getElementById("imageBtn");
const imageInput = document.getElementById("imageInput");

imageBtn.onclick = function() {
    imageInput.click();
};

imageInput.onchange = async function() {
    const file = imageInput.files[0];
    if (!file) return;

    const form = new FormData();
    form.append("image", file);
    form.append("senderId", userId);
    form.append("receiverId", otherUser);

    try {
        await fetch(`${API}/api/messages/image`, {
            method: "POST",
            body: form
        });
        loadMessages();
    } catch (err) {
        console.log(err);
    }
};

function showReactionMenu(e,id){

    e.preventDefault();

    selectedMessage=id;

    reactionMenu.style.display="flex";

    let x=e.pageX;

    let y=e.pageY;

    if(x+250>window.innerWidth){

        x=window.innerWidth-250;

    }

    if(y<80){

        y=80;

    }

    reactionMenu.style.left=x+"px";

    reactionMenu.style.top=(y-60)+"px";

}

window.onclick=function(){

    reactionMenu.style.display="none";

};

async function react(emoji){

    if(!selectedMessage) return;

    try{

        await fetch(

            `${API}/api/messages/reaction`,

            {

                method:"POST",

                headers:{

                    "Content-Type":"application/json"

                },

                body:JSON.stringify({

                    messageId:selectedMessage,

                    reaction:emoji,

                    userId:userId

                })

            }

        );

        reactionMenu.style.display="none";

        loadMessages();

    }

    catch(err){

        console.log(err);

    }

}

emojiBtn.onclick = function(){

    if(emojiPicker.style.display==="flex"){

        emojiPicker.style.display="none";

    }

    else{

        emojiPicker.style.display="flex";

    }

};

emojiPicker.innerHTML = emojiPicker.innerHTML

.split(" ")

.map(e=>`<span>${e}</span>`)

.join("");

emojiPicker.querySelectorAll("span")

.forEach(span=>{

    span.onclick=function(){

        input.value += span.innerHTML;

        input.focus();

        emojiPicker.style.display="none";

    };

});

function openImage(src){

    document

    .getElementById("imageViewer")

    .style.display="flex";

    document

    .getElementById("fullImage")

    .src=src;

}

function closeImage(){

    document

    .getElementById("imageViewer")

    .style.display="none";

}

socket.on("newMessage", (message) => {

    if (
        String(message.senderId) === String(otherUser) ||
        String(message.receiverId) === String(otherUser)
    ) {

        loadMessages();

    }

});

socket.on("typing",(data)=>{

    if(String(data.senderId)!==String(otherUser)) return;

    document.getElementById("typingIndicator").style.display="block";

});

socket.on("stopTyping",(data)=>{

    if(String(data.senderId)!==String(otherUser)) return;

    document.getElementById("typingIndicator").style.display="none";

});

const voiceBtn = document.getElementById("voiceBtn");
const sendBtn = document.getElementById("sendBtn");

input.addEventListener("input", () => {

    if (input.value.trim() !== "") {

        voiceBtn.style.display = "none";
        sendBtn.style.display = "block";

    } else {

        voiceBtn.style.display = "block";
        sendBtn.style.display = "none";

    }

});

async function beginRecording() {
    if (isRecording) return;
    try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        audioChunks = [];
        isRecording = true;
        voiceBtn.innerHTML = "🔴";

        mediaRecorder.ondataavailable = (e) => {
            if (e.data.size > 0) audioChunks.push(e.data);
        };

        mediaRecorder.onstop = async () => {
            // This ensures it only ever executes ONCE
            mediaRecorder.onstop = null; 
            await sendVoice();
        };

        mediaRecorder.start();
    } catch (err) {
        console.log(err);
        alert("Please allow microphone access.");
    }
}

function finishRecording() {
    if (!isRecording) return;
    isRecording = false;

    voiceBtn.innerHTML = "🎤";

    if (mediaRecorder && mediaRecorder.state !== "inactive") {
        mediaRecorder.stop();
    }

    if (stream) {
        stream.getTracks().forEach(track => track.stop());
    }
}

async function sendVoice() {
    console.log("sendVoice triggered. Current status:", isSendingVoice);
    
    if (isSendingVoice) {
        console.log("Duplicate blocked!");
        return;
    }
    
    isSendingVoice = true;

    const audioBlob = new Blob(audioChunks, { type: "audio/webm" });
    const form = new FormData();
    form.append("voice", audioBlob, "voice.webm");
    form.append("senderId", userId);
    form.append("receiverId", otherUser);

    try {
        const res = await fetch(`${API}/api/messages/voice`, {
            method: "POST",
            body: form
        });

        const data = await res.json();
        if (data.success) {
            loadMessages();
        } else {
            alert(data.message);
        }
    } catch (err) {
        console.log("Send error:", err);
    } finally {
        isSendingVoice = false;
        audioChunks = []; // Clear chunks to prevent carry-over
    }
}

// ==========================
// HOLD TO RECORD
// ==========================

voiceBtn.addEventListener("mousedown", beginRecording);

voiceBtn.addEventListener("mouseup", finishRecording);