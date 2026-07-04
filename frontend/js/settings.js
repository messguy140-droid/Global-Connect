const PAYSTACK_LINK =
"https://checkout.paystack.com/ybbqd3c577mkjau";

const PAYPAL_LINK =
"https://www.paypal.com/cgi-bin/webscr?cmd=_xclick&business=guymess023%40gmail.com&item_name=glc&amount=4.99&currency_code=USD";

// =======================
// VIP
// =======================

document

.getElementById("vipBtn")

.onclick=async function(){

    const paymentMethod=

    confirm(

`Choose payment method.

OK = Paystack

Cancel = PayPal`

    )

    ?

    "Paystack"

    :

    "PayPal";

    if(paymentMethod==="Paystack"){

        window.open(

            PAYSTACK_LINK,

            "_blank"

        );

    }

    else{

        window.open(

            PAYPAL_LINK,

            "_blank"

        );

    }

    setTimeout(async()=>{

        if(

            confirm(

"Have you completed your payment?"

            )

        ){

            try{

                const API="http://localhost:3000";

                const user=

                JSON.parse(

                    localStorage.getItem("user")

                );

                const res=

                await fetch(

`${API}/api/premium-request`,

{

method:"POST",

headers:{

"Content-Type":"application/json"

},

body:JSON.stringify({

userId:user._id,

paymentMethod

})

}

                );

                const data=

                await res.json();

                if(data.success){

                    alert(

"✅ VIP request submitted successfully.\n\nAdmin will verify your payment."

                    );

                }

                else{

                    alert(

"Failed to submit request."

                    );

                }

            }

            catch(err){

                console.log(err);

            }

        }

    },3000);

};

// =======================
// REPORT
// =======================

document

.getElementById("reportBtn")

.onclick=function(){

    window.open(

"https://wa.me/447529576642?text=Hi%20Admin,%20I%20would%20like%20to%20report%20a%20problem.",

"_blank"

    );

};

// =======================
// CONTACT
// =======================

document

.getElementById("contactBtn")

.onclick=function(){

    window.open(

"https://wa.me/447529576642",

"_blank"

    );

};

// =======================
// WEBSITE
// =======================

document

.getElementById("websiteBtn")

.onclick=function(){

    window.open(

"https://globalloveconnect.com",

"_blank"

    );

};

// FAQ
document
.getElementById("faqBtn")
.onclick=function(){

    window.location.href="faq.html";

};

// Privacy Policy
document
.getElementById("privacyBtn")
.onclick=function(){

    window.location.href="privacy.html";

};

// Terms
document
.getElementById("termsBtn")
.onclick=function(){

    window.location.href="terms.html";

};

// About
document
.getElementById("aboutBtn")
.onclick=function(){

    window.location.href="about.html";

};

// =======================
// LOGOUT
// =======================

document

.getElementById("logoutBtn")

.onclick=function(){

    localStorage.clear();

    window.location.href="login.html";

};

// =======================
// DELETE ACCOUNT
// =======================

document

.getElementById("deleteAccountBtn")

.onclick=async function(){

    const answer=

    confirm(

"⚠️ This will permanently delete your account, messages, posts, stories and matches.\n\nThis action cannot be undone.\n\nContinue?"

    );

    if(!answer) return;

    try{

        const API=

        "http://localhost:3000";

        const userId=

        localStorage.getItem("userId");

        const res=

        await fetch(

`${API}/api/delete-account/${userId}`,

{

method:"DELETE"

}

        );

        const data=

        await res.json();

        if(data.success){

            showToast(

            "❤️ Your account has been deleted successfully."

            );

            localStorage.clear();

            window.location.href="login.html";

        }

        else{

            alert(

data.message

            );

        }

    }

    catch(err){

        console.log(err);

        alert(

"Unable to delete account."

        );

    }

};