// /assets/js/auth.js

const API_BASE = "/api";

export async function loginUser(email, password) {

    if (!email) {
        throw new Error("Email is required");
    }

    if (!password) {
        throw new Error("Password is required");
    }

    const response = await fetch(`${API_BASE}/login`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            email,
            password
        })
    });

    let data = {};

    try {
        data = await response.json();
    } catch {
        throw new Error("Invalid server response");
    }

    if (!response.ok) {
        throw new Error(
            data.error ||
            data.message ||
            "Login failed"
        );
    }

    if (!data.user) {
        throw new Error("User data missing");
    }

    localStorage.setItem(
        "rtgUser",
        JSON.stringify(data.user)
    );

    localStorage.setItem(
        "rtgLoggedIn",
        "true"
    );

    return data.user;
}

export function getCurrentUser() {

    const stored =
        localStorage.getItem("rtgUser");

    if (!stored) {
        return null;
    }

    try {
        return JSON.parse(stored);
    } catch {
        return null;
    }
}

export function isLoggedIn() {
    return !!getCurrentUser();
}

export function logoutUser() {

    localStorage.removeItem("rtgUser");
    localStorage.removeItem("rtgLoggedIn");

    window.location.href =
        "/pages/login.html";
}

export function requireAuth() {

    const user = getCurrentUser();

    if (!user) {
        window.location.href =
            "/pages/login.html";
        return null;
    }

    return user;
}

export function redirectAfterLogin(user) {

    if (!user) {
        window.location.href =
            "/pages/login.html";
        return;
    }

    const userType =
        (user.type || "").toLowerCase();

    switch (userType) {

        case "admin":
            window.location.href =
                "/pages/admin/dashboard.html";
            break;

        case "tree":
            window.location.href =
                "/pages/tree/dashboard.html";
            break;

        case "client":
            window.location.href =
                "/pages/client/dashboard.html";
            break;

        default:
            window.location.href =
                "/pages/dashboard.html";
    }
}
