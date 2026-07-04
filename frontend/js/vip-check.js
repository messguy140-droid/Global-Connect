const API = "https://global-connect-api.onrender.com";

async function isVIP() {

    const userId = localStorage.getItem("userId");

    if (!userId) return false;

    try {

        const res = await fetch(`${API}/api/vip/${userId}`);

        const data = await res.json();

        return data.success && data.vip.active;

    }

    catch(err){

        console.log(err);

        return false;

    }

}

async function requireVIP(featureName){

    const vip = await isVIP();

    if(vip) return true;

    alert(
        "💎 " + featureName +
        " is available only for VIP Members.\n\nUpgrade to continue."
    );

    window.location.href = "premium.html";

    return false;

}