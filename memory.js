import { getCurrentUser } from "./auth.js";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function loadUserMemories(env, userId) {
  const result = await env.BF.prepare(
    "SELECT id, memory, category, created_at, updated_at FROM user_memories WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100"
  ).bind(userId).all();

  return (result.results || []).map(row => ({
    id: row.id,
    memory: row.memory,
    category: row.category || "general",
    created_at: row.created_at,
    updated_at: row.updated_at
  }));
}

export async function handleMemories(request, env) {
  const user = await getCurrentUser(request, env);
  if (!user) return json({ error: "Please sign in." }, 401);

  const path = new URL(request.url).pathname;

  try {
    if (path === "/api/memories" && request.method === "GET") {
      return json({ memories: await loadUserMemories(env, user.id) });
    }

    if (path === "/api/memories" && request.method === "POST") {
      const body = await request.json();
      const memory = String(body.memory || "").trim();
      const category = String(body.category || "general").trim().slice(0, 40) || "general";

      if (!memory) return json({ error: "Please enter something to remember." }, 400);
      if (memory.length > 1000) {
        return json({ error: "Each memory must be 1,000 characters or fewer." }, 400);
      }

      const id = crypto.randomUUID();
      await env.BF.prepare(
        "INSERT INTO user_memories (id, user_id, memory, category) VALUES (?, ?, ?, ?)"
      ).bind(id, user.id, memory, category).run();

      return json({ memory: { id, memory, category }, message: "Memory saved." }, 201);
    }

    const match = path.match(/^\/api\/memories\/([^/]+)$/);
    if (match && request.method === "DELETE") {
      const id = decodeURIComponent(match[1]);
      const result = await env.BF.prepare(
        "DELETE FROM user_memories WHERE id = ? AND user_id = ?"
      ).bind(id, user.id).run();

      if (!result.meta || result.meta.changes === 0) {
        return json({ error: "Memory not found." }, 404);
      }
      return json({ message: "Memory deleted." });
    }

    return json({ error: "Not found." }, 404);
  } catch (error) {
    console.error("CROWNSTATE_MEMORY_ERROR:", error?.stack || error?.message || String(error));
    return json({ error: "Could not update saved memories." }, 500);
  }
}
