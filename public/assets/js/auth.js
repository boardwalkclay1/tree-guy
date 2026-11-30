const STORAGE_KEY = "rtgUser";

export function getUser() {
  try {
    const user = localStorage.getItem(STORAGE_KEY);
    return user ? JSON.parse(user) : null;
  } catch (error) {
    console.error(error);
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
  const user = getUser();
  return user ? user.id : "";
}

export function getUserEmail() {
  const user = getUser();
  return user ? user.email : "";
}

export function getUserName() {
  const user = getUser();
  return user ? user.name : "";
}

export function isTreeGuy() {
  const user = getUser();
  return !!user && user.type === "tree";
}

export function isClient() {
  const user = getUser();
  return !!user && user.type === "client";
}

export function redirectAfterLogin(user) {
  if (!user) {
    return;
  }

  if (user.type === "tree") {
    window.location.href = "/pages/dashboard.html";
    return;
  }

  if (user.type === "client") {
    window.location.href = "/pages/client-dashboard.html";
    return;
  }

  window.location.href = "/pages/dashboard.html";
}
