// /js/auth.js

const AUTH_KEY = 'rtgUser';

/* =========================
   STORAGE
========================= */

export function saveUser(user) {
  localStorage.setItem(
    AUTH_KEY,
    JSON.stringify(user)
  );
}

export function getUser() {
  try {
    return JSON.parse(
      localStorage.getItem(AUTH_KEY)
    );
  } catch {
    return null;
  }
}

export function isLoggedIn() {
  return !!getUser();
}

export function logout() {
  localStorage.removeItem(AUTH_KEY);
  location.href = '/login.html';
}

/* =========================
   LOGIN
========================= */

export async function login(email, password) {
  const response = await fetch('/api/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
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
    throw new Error(
      'Server returned invalid response'
    );
  }

  if (!response.ok || !data.success) {
    throw new Error(
      data.error || 'Login failed'
    );
  }

  saveUser(data.user);

  return data.user;
}

/* =========================
   REGISTER CLIENT
========================= */

export async function registerClient(payload) {
  const response = await fetch('/api/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(
      data.error || 'Registration failed'
    );
  }

  return data;
}

/* =========================
   ROLES
========================= */

export function isTreeGuy() {
  const user = getUser();

  return (
    user &&
    (
      user.type === 'tree' ||
      user.role === 'tree'
    )
  );
}

export function isClient() {
  const user = getUser();

  return (
    user &&
    (
      user.type === 'client' ||
      user.role === 'client'
    )
  );
}

/* =========================
   PROTECT PAGES
========================= */

export function requireAuth() {
  const user = getUser();

  if (!user) {
    location.href = '/login.html';
    return false;
  }

  return true;
}

export function requireTreeGuy() {
  const user = getUser();

  if (!user) {
    location.href = '/login.html';
    return false;
  }

  if (
    user.type !== 'tree' &&
    user.role !== 'tree'
  ) {
    location.href = '/portal.html';
    return false;
  }

  return true;
}

export function requireClient() {
  const user = getUser();

  if (!user) {
    location.href = '/login.html';
    return false;
  }

  if (
    user.type !== 'client' &&
    user.role !== 'client'
  ) {
    location.href = '/dashboard.html';
    return false;
  }

  return true;
}

/* =========================
   AUTO PAGE PROTECTION
========================= */

const path = location.pathname.toLowerCase();

if (
  path.includes('/admin/') ||
  path.includes('/dashboard/')
) {
  requireTreeGuy();
}

if (
  path.includes('/portal/') ||
  path.includes('/client/')
) {
  requireClient();
}
