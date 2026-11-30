// /js/auth.js

const STORAGE_KEY = "rtgUser";

/* ==========================
   STORAGE HELPERS
========================== */

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveUser(user) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(user)
  );
}

export function clearUser() {
  localStorage.removeItem(STORAGE_KEY);
}

export function isLoggedIn() {
  return !!getUser();
}

/* ==========================
   AUTH
========================== */

export async function login(email, password) {
  const response = await fetch("/api/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      email,
      password
    })
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(
      data.error || "Login failed"
    );
  }

  saveUser(data.user);

  return data.user;
}

export function logout() {
  clearUser();
  window.location.href = "/pages/login.html";
}

/* ==========================
   ROLE CHECKS
========================== */

export function isTreeGuy() {
  const user = getUser();

  return (
    user &&
    user.type === "tree"
  );
}

export function isClient() {
  const user = getUser();

  return (
    user &&
    user.type === "client"
  );
}

/* ==========================
   PAGE PROTECTION
========================== */

export function requireAuth() {
  const user = getUser();

  if (!user) {
    location.href = "/pages/login.html";
    return false;
  }

  return true;
}

export function requireTreeGuy() {
  const user = getUser();

  if (!user) {
    location.href = "/pages/login.html";
    return false;
  }

  if (user.type !== "tree") {
    location.href = "/pages/client-dashboard.html";
    return false;
  }

  return true;
}

export function requireClient() {
  const user = getUser();

  if (!user) {
    location.href = "/pages/login.html";
    return false;
  }

  if (user.type !== "client") {
    location.href = "/pages/dashboard.html";
    return false;
  }

  return true;
}

/* ==========================
   USER INFO
========================== */

export function getUserName() {
  const user = getUser();

  return user?.name || "";
}

export function getUserEmail() {
  const user = getUser();

  return user?.email || "";
}

export function getUserId() {
  const user = getUser();

  return user?.id || "";
}
