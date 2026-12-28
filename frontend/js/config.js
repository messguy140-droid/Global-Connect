
// ================================
// GLOBAL CONNECT API CONFIGURATION
// ================================

const localHosts = [
    "localhost",
    "127.0.0.1",
    "192.168.1.138"
];

const isLocalDevelopment = localHosts.includes(
    window.location.hostname
);

window.GC_API_BASE = isLocalDevelopment
    ? `http://${window.location.hostname}:3001`
    : "https://global-love-connect-backend.vercel.app";

// Backward compatibility for existing admin scripts.
window.GLOBAL_CONNECT_API = window.GC_API_BASE;
