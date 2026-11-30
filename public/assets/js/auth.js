const STORAGE_KEY = "rtgUser";

export function getUser() {
  try {
    const user = localStorage.getItem(STORAGE_KEY);
    return user ? JSON.parse(user) : null;
  } catch (err) {
    console.error(err);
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

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("Server returned invalid JSON");
  }

  if (!response.ok || !data.success) {
    throw new Error(data.error || "Login failed");
  }

  saveUser(data.user);

  return data.user;
}

export async function login(email, password) {
  return await loginUser(email, password);
}

export function logout() {
  clearUser();
  location.href = "/pages/login.html";
}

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

export function getUserId() {
  return getUser()?.id ?? "";
}

export function getUserEmail() {
  return getUser()?.email ?? "";
}

export function getUserName() {
  return getUser()?.name ?? "";
}

export function isTreeGuy() {
  return getUser()?.type === "tree";
}

export function isClient() {
  return getUser()?.type === "client";
}

export function redirectAfterLogin(user) {
  if (!user) return;

  if (user.type === "tree") {
    location.href = "/pages/dashboard.html";
    return;
  }

  if (user.type === "client") {
    location.href = "/pages/client-dashboard.html";
    return;
  }

  location.href = "/pages/dashboard.html";
}
