const STORAGE_KEY = "rtgUser";

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveUser(user) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
}

export function clearUser() {
  localStorage.removeItem(STORAGE_KEY);
}

export function isLoggedIn() {
  return !!getUser();
}

export async function loginUser(email, password) {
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
    throw new Error(data.error || "Login failed");
  }

  saveUser(data.user);

  if (data.user.type === "tree") {
    window.location.href = "/pages/dashboard.html";
  } else {
    window.location.href = "/pages/client-dashboard.html";
  }

  return data.user;
}

export async function login(email, password) {
  return loginUser(email, password);
}

export function logout() {
  clearUser();
  window.location.href = "/pages/login.html";
}

export function requireAuth() {
  const user = getUser();

  if (!user) {
    window.location.href = "/pages/login.html";
    return false;
  }

  return true;
}

export function requireTreeGuy() {
  const user = getUser();

  if (!user) {
    window.location.href = "/pages/login.html";
    return false;
  }

  if (user.type !== "tree") {
    window.location.href = "/pages/client-dashboard.html";
    return false;
  }

  return true;
}

export function requireClient() {
  const user = getUser();

  if (!user) {
    window.location.href = "/pages/login.html";
    return false;
  }

  if (user.type !== "client") {
    window.location.href = "/pages/dashboard.html";
    return false;
  }

  return true;
}

export function getUserId() {
  return getUser()?.id || "";
}

export function getUserEmail() {
  return getUser()?.email || "";
}

export function getUserName() {
  return getUser()?.name || "";
}

export function isTreeGuy() {
  return getUser()?.type === "tree";
}

export function isClient() {
  return getUser()?.type === "client";
}
