(function () {
    "use strict";

    const API = window.GC_API_BASE || "";
    const originalFetch = window.fetch.bind(window);

    let refreshPromise = null;

    function clearSession() {
        localStorage.removeItem("access_token");
        localStorage.removeItem("refresh_token");
        localStorage.removeItem("userId");
        localStorage.removeItem("fullName");
        localStorage.removeItem("email");
    }

    async function refreshSession() {
        if (refreshPromise) return refreshPromise;

        refreshPromise = (async () => {
            const refreshToken = localStorage.getItem("refresh_token");

            if (!refreshToken) {
                const error = new Error("No refresh token available.");
                error.sessionInvalid = true;
                throw error;
            }

            const response = await originalFetch(`${API}/api/auth/refresh`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    refresh_token: refreshToken
                })
            });

            const result = await response.json();

            if (response.status === 400 || response.status === 401) {
                const error = new Error(
                    result.message || "Session expired."
                );

                error.sessionInvalid = true;
                throw error;
            }

            if (!response.ok) {
                throw new Error("Session server unavailable.");
            }

            if (!result.session?.access_token ||
                !result.session?.refresh_token) {
                throw new Error("Invalid server response.");
            }

            localStorage.setItem(
                "access_token",
                result.session.access_token
            );

            localStorage.setItem(
                "refresh_token",
                result.session.refresh_token
            );

            if (result.user?.id) {
                localStorage.setItem("userId", result.user.id);
            }

            return result.session.access_token;
        })();

        try {
            return await refreshPromise;
        } finally {
            refreshPromise = null;
        }
    }

    window.fetch = async function (input, init = {}) {
        const rawUrl = input instanceof Request
            ? input.url
            : String(input);

        const requestUrl = new URL(rawUrl, window.location.href);

        const apiUrl = new URL(
            API || window.location.origin,
            window.location.href
        );

        const isProtectedAPI =
            requestUrl.origin === apiUrl.origin &&
            requestUrl.pathname.startsWith("/api/") &&
            !requestUrl.pathname.startsWith("/api/auth/");

        if (!isProtectedAPI) {
            return originalFetch(input, init);
        }

        const token = localStorage.getItem("access_token");

        const makeRequest = (accessToken) => {
            const headers = new Headers(
                init.headers ||
                (input instanceof Request ? input.headers : undefined)
            );

            if (accessToken) {
                headers.set(
                    "Authorization",
                    `Bearer ${accessToken}`
                );
            } else {
                headers.delete("Authorization");
            }

            return originalFetch(input, {
                ...init,
                headers
            });
        };

        const response = await makeRequest(token);

        if (response.status !== 401) {
            return response;
        }

        try {
            const currentToken =
                localStorage.getItem("access_token");

            const newToken =
                currentToken && currentToken !== token
                    ? currentToken
                    : await refreshSession();

            return await makeRequest(newToken);
        } catch (error) {
            if (error.sessionInvalid) {
                clearSession();
                window.location.replace("login.html");
            }

            throw error;
        }
    };
})();