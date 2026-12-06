
const SESSION_DAYS = 30;
const PASSWORD_ITERATIONS = 310000;

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers });
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

async function hash(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: new TextEncoder().encode(salt),
      iterations: PASSWORD_ITERATIONS,
      hash: "SHA-256"
    },
    key,
    256
  );

  return Array.from(new Uint8Array(bits))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("");
}

function getCookie(request) {
  const cookies = request.headers.get("Cookie") || "";
  const match = cookies.match(/(?:^|;\s*)crownstate_session=([^;]+)/);
  return match ? match[1] : null;
}

function sessionCookie(token, maxAge) {
  return `crownstate_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

async function createSession(db, userId) {
  const token = randomToken();
  const tokenHash = await hash(token);
  const expires = new Date(
    Date.now() + SESSION_DAYS * 86400000
  ).toISOString();

  await db.prepare(
    "DELETE FROM sessions WHERE expires_at <= ?"
  ).bind(new Date().toISOString()).run();

  await db.prepare(
    "INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), userId, tokenHash, expires).run();

  return token;
}

export async function getCurrentUser(request, env) {
  const token = getCookie(request);
  if (!token) return null;

  const tokenHash = await hash(token);

  const result = await env.BF.prepare(`
    SELECT users.id, users.email
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ?
      AND sessions.expires_at > ?
  `).bind(tokenHash, new Date().toISOString()).first();

  return result || null;
}

export async function handleAuth(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const db = env.BF;

  if (!db) return json({ error: "Database unavailable" }, 500);

  try {
    if (path === "/api/auth/register" && request.method === "POST") {
      const body = await request.json();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({ error: "Enter a valid email address." }, 400);
      }

      if (password.length < 12 || password.length > 128) {
        return json({ error: "Password must be between 12 and 128 characters." }, 400);
      }

      const existing = await db.prepare(
        "SELECT id FROM users WHERE email = ?"
      ).bind(email).first();

      if (existing) {
        return json({ error: "An account with that email already exists." }, 409);
      }

      const id = crypto.randomUUID();
      const salt = randomToken();
      const derived = await passwordHash(password, salt);
      const storedHash = `pbkdf2$${PASSWORD_ITERATIONS}$${salt}$${derived}`;

      await db.prepare(
        "INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)"
      ).bind(id, email, storedHash).run();

      const token = await createSession(db, id);

      return json(
        { success: true, user: { id, email } },
        201,
        { "Set-Cookie": sessionCookie(token, SESSION_DAYS * 86400) }
      );
    }

    if (path === "/api/auth/login" && request.method === "POST") {
      const body = await request.json();
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");

      const user = await db.prepare(
        "SELECT id, email, password_hash FROM users WHERE email = ?"
      ).bind(email).first();

      if (!user || password.length > 128) {
        return json({ error: "Email or password is incorrect." }, 401);
      }

      const parts = user.password_hash.split("$");
      if (parts.length !== 4 || parts[0] !== "pbkdf2") {
        return json({ error: "Account password format is invalid." }, 500);
      }

      const [, iterations, salt, storedHash] = parts;
      if (Number(iterations) !== PASSWORD_ITERATIONS) {
        return json({ error: "Account password format is invalid." }, 500);
      }

      const attemptedHash = await passwordHash(password, salt);

      if (attemptedHash !== storedHash) {
        return json({ error: "Email or password is incorrect." }, 401);
      }

      const token = await createSession(db, user.id);

      return json(
        { success: true, user: { id: user.id, email: user.email } },
        200,
        { "Set-Cookie": sessionCookie(token, SESSION_DAYS * 86400) }
      );
    }

    if (path === "/api/auth/me" && request.method === "GET") {
      const user = await getCurrentUser(request, env);
      return user
        ? json({ authenticated: true, user })
        : json({ authenticated: false }, 401);
    }

    if (path === "/api/auth/logout" && request.method === "POST") {
      const token = getCookie(request);

          if (path === "/api/auth/logout" && request.method === "POST") {
      const token = getCookie(request);

      if (token) {
        await db.prepare(
          "DELETE FROM sessions WHERE token_hash = ?"
        ).bind(await hash(token)).run();
      }

      return json(
        { success: true },
        200,
        { "Set-Cookie": sessionCookie("", 0) }
      );
    }

    return json({ error: "Not found" }, 404);

  } catch (error) {
    console.error("CROWNSTATE_AUTH_ERROR:", error?.stack || error?.message || String(error));
    return json({ error: "Authentication request failed." }, 500);
  }
}
