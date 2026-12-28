const API = "https://global-connect-api.onrender.com";

loadRequests();

// ===============================
// LOAD ALL PREMIUM REQUESTS
// ===============================

async function loadRequests(){

    try{

        const res = await fetch(

            `${API}/api/admin/premium-requests`

        );

        const requests = await res.json();

        const container = document.getElementById("requests");

        container.innerHTML = "";

        if(requests.length === 0){

            container.innerHTML = `

                <div class="message-card">

                    <h3>No premium requests yet.</h3>

                </div>

            `;

            return;

        }

        requests.forEach(request=>{

            container.innerHTML += `

            <div class="message-card">

                <img

                    src="${
                        request.user.profilePicture
                        ? API + request.user.profilePicture
                        : "https://ui-avatars.com/api/?name=" +
                        encodeURIComponent(request.user.fullName)
                    }"

                    style="
                        width:70px;
                        height:70px;
                        border-radius:50%;
                        object-fit:cover;
                    "

                >

                <div style="flex:1; margin-left:15px;">

                    <h3>${request.user.fullName}</h3>

                    <p>📧 ${request.user.email}</p>

                    <p>💳 ${request.paymentMethod}</p>

                    <p>Status:
                        <b>${request.status}</b>
                    </p>

                </div>

                ${
                    request.status === "Pending"

                    ?

                    `

                    <button

                        class="saveBtn"

                        onclick="approve('${request._id}')">

                        ✅ Approve

                    </button>

                    `

                    :

                    `

                    <button

                        class="saveBtn"

                        disabled

                        style="background:#28a745;cursor:default;">

                        💎 Activated

                    </button>

                    `

                }

            </div>

            `;

        });

    }

    catch(err){

        console.log(err);

        alert("Unable to load premium requests.");

    }

}

// ===============================
// APPROVE PREMIUM
// ===============================

async function approve(id){

    const confirmApproval = confirm(

        "Activate Premium Membership?"

    );

    if(!confirmApproval) return;

    try{

        const res = await fetch(

            `${API}/api/admin/premium-request/${id}`,

            {

                method:"PUT"

            }

        );

        const data = await res.json();

        showToast("✅ Message sent");

        loadRequests();

    }

    catch(err){

        console.log(err);

        alert("Unable to approve membership.");

    }

}