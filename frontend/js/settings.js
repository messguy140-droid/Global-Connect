"use strict";

document.addEventListener("DOMContentLoaded", () => {
    const loader = document.getElementById("loader");

    function showLoader() {
        if (loader) loader.style.display = "flex";
    }

    function hideLoader() {
        if (loader) loader.style.display = "none";
    }

    function navigateTo(page) {
        showLoader();
        window.location.href = page;
    }

    function bindAction(id, handler) {
        const element = document.getElementById(id);
        if (!element) return;

        element.addEventListener("click", handler);
        element.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                handler();
            }
        });
    }

    const navigation = {
        reportBtn: "support.html",
        contactBtn: "contact.html",
        privacyBtn: "privacy.html",
        termsBtn: "terms.html",
        aboutBtn: "about.html"
    };

    Object.entries(navigation).forEach(([id, page]) => {
        bindAction(id, () => navigateTo(page));
    });

    bindAction("logoutBtn", () => {
        if (!confirm("Are you sure you want to log out?")) return;

        showLoader();
        localStorage.clear();
        sessionStorage.clear();
        window.location.href = "login.html";
    });

    bindAction("deleteAccountBtn", () => {
        alert(
            "Account deletion is not available yet. " +
            "This feature will be connected securely later."
        );
    });

    hideLoader();
});