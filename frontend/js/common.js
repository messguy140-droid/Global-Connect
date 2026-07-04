function showToast(message){

    const toast=document.getElementById("toast");

    if(!toast) return;

    toast.innerHTML=message;

    toast.classList.add("show");

    clearTimeout(window.toastTimer);

    window.toastTimer=setTimeout(()=>{

        toast.classList.remove("show");

    },2500);

}

function showLoader(){

    const loader=document.getElementById("loader");

    if(loader){

        loader.style.display="flex";

    }

}

function hideLoader(){

    const loader=document.getElementById("loader");

    if(loader){

        loader.style.display="none";

    }

}

// ==========================
// Browser Notification Permission
// ==========================

if("Notification" in window){

    if(Notification.permission === "default"){

        Notification.requestPermission();

    }

}