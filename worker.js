import { handleAuth, getCurrentUser } from "./auth.js";
import { handleMemories, loadUserMemories } from "./memory.js";
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
if (url.pathname === "/api/memories" || url.pathname.startsWith("/api/memories/")) {
  return handleMemories(request, env);
}
  if (url.pathname === "/api/memories" || url.pathname.startsWith("/api/memories/")) {
  return handleMemories(request, env);
  }  

    if (url.pathname === "/health") {
      return Response.json(
        { service: "CROWNSTATE", status: "online" },
        { headers: corsHeaders() }
      );
    }

    if (url.pathname === "/api/conversations" && ["GET", "POST"].includes(request.method)) {
      const user = await getCurrentUser(request, env);
      if (!user) {
        return Response.json({ error: "Please sign in." }, { status: 401, headers: corsHeaders() });
      }

      if (request.method === "GET") {
        const rows = await env.BF.prepare(
          "SELECT id, title, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100"
        ).bind(user.id).all();
        return Response.json({ conversations: rows.results || [] }, { headers: corsHeaders() });
      }

      const id = crypto.randomUUID();
      await env.BF.prepare(
        "INSERT INTO conversations (id, user_id, title) VALUES (?, ?, ?)"
      ).bind(id, user.id, "New conversation").run();
      return Response.json({ conversation: { id, title: "New conversation" } }, { status: 201, headers: corsHeaders() });
    }

    const conversationMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)$/);
    if (conversationMatch && request.method === "GET") {
      const user = await getCurrentUser(request, env);
      if (!user) {
        return Response.json({ error: "Please sign in." }, { status: 401, headers: corsHeaders() });
      }
      const conversationId = decodeURIComponent(conversationMatch[1]);
      const conversation = await env.BF.prepare(
        "SELECT id, title FROM conversations WHERE id = ? AND user_id = ?"
      ).bind(conversationId, user.id).first();
      if (!conversation) {
        return Response.json({ error: "Conversation not found." }, { status: 404, headers: corsHeaders() });
      }
      const rows = await env.BF.prepare(
        "SELECT role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC"
      ).bind(conversationId).all();
      return Response.json({ conversation, messages: rows.results || [] }, { headers: corsHeaders() });
    }

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(HTML, {
        headers: {
          "Content-Type": "text/html;charset=UTF-8",
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      const signedInUser = await getCurrentUser(request, env);

      if (!signedInUser) {
        return Response.json(
          { error: "Please sign in to your CROWNSTATE account." },
          { status: 401, headers: corsHeaders() }
        );
      }

      try {
        const body = await request.json();
        const message = String(body.message || "").trim();
        const mode = ["TALK", "CREATE", "ACTION"].includes(body.mode)
          ? body.mode
          : "TALK";
        const attachments = Array.isArray(body.attachments)
          ? body.attachments
          : [];

        if (!message && attachments.length === 0) {
          return Response.json(
            { error: "Please write a message or attach a file." },
            { status: 400, headers: corsHeaders() }
          );
        }

        if (attachments.length > 4) {
          return Response.json(
            { error: "Please attach no more than 4 files at once." },
            { status: 400, headers: corsHeaders() }
          );
        }

        const content = [];

        if (message) {
          content.push({
            type: "input_text",
            text: message
          });
        } else {
          content.push({
            type: "input_text",
            text: "Please examine the attached file or files and help me with them."
          });
        }

        for (const file of attachments) {
          if (
            !file ||
            typeof file.name !== "string" ||
            typeof file.data !== "string"
          ) {
            throw new Error("One of the attachments could not be read.");
          }

          const match = file.data.match(/^data:([^;,]+);base64,([\s\S]+)$/);

          if (!match) {
            throw new Error(`The file "${file.name}" is not in a supported format.`);
          }

          const mime = match[1].toLowerCase();
          const base64 = match[2];

          const allowedImages = [
            "image/jpeg",
            "image/png",
            "image/webp",
            "image/gif"
          ];

          const allowedFiles = [
            "application/pdf",
            "text/plain",
            "text/markdown",
            "text/csv"
          ];

          if (
            !allowedImages.includes(mime) &&
            !allowedFiles.includes(mime)
          ) {
            throw new Error(
              `"${file.name}" is not supported yet. Please use an image, PDF, TXT, MD or CSV file.`
            );
          }

          const estimatedBytes = Math.floor(base64.length * 0.75);

          if (estimatedBytes > 8 * 1024 * 1024) {
            throw new Error(`"${file.name}" is too large. Maximum size is 8 MB per file.`);
          }

          if (allowedImages.includes(mime)) {
            content.push({
              type: "input_image",
              image_url: file.data,
              detail: "auto"
            });
          } else {
            content.push({
              type: "input_file",
              filename: file.name,
              file_data: file.data
            });
          }
        }

        let conversationId = String(body.conversationId || "");
        let conversation = null;

        if (conversationId) {
          conversation = await env.BF.prepare(
            "SELECT id FROM conversations WHERE id = ? AND user_id = ?"
          ).bind(conversationId, signedInUser.id).first();
          if (!conversation) {
            return Response.json({ error: "Conversation not found. Please start a new chat." }, { status: 404, headers: corsHeaders() });
          }
        } else {
          conversationId = crypto.randomUUID();
          const titleSource = message || (attachments.length ? "Attached files" : "New conversation");
          const title = titleSource.replace(/\s+/g, " ").slice(0, 55) || "New conversation";
          await env.BF.prepare(
            "INSERT INTO conversations (id, user_id, title) VALUES (?, ?, ?)"
          ).bind(conversationId, signedInUser.id, title).run();
        }

        const previousRows = await env.BF.prepare(
          "SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 20"
        ).bind(conversationId).all();
        const previousMessages = (previousRows.results || []).reverse().map(row => ({
          role: row.role,
          content: row.content
        }));

        const savedUserText = [
          message || (attachments.length ? "Please review the attached file(s)." : ""),
          ...attachments.map(file => `[Attached file: ${file.name}]`)
        ].filter(Boolean).join("\n");

        const instructions = {
          TALK:
            "You are CROWNSTATE, a helpful, intelligent British personal assistant. " +
            "Your brand promise is YOUR NEXT MOVE. Be natural, clear, confident and useful. " +
            "Help the customer solve everyday problems. If they attach pictures or files, " +
            "examine the contents carefully and answer questions about them. Do not pretend " +
            "to see information that is not present.",

          CREATE:
            "You are CROWNSTATE CREATE. Produce finished, polished work such as letters, " +
            instructions: instructions[mode] + memoryNote,
            "attaches a document or picture, use it as source material. Ask only for essential " +
            "missing information.",

          ACTION:
            "You are CROWNSTATE ACTION. Turn the customer's problem into practical, ordered " +
            "steps. Be specific, realistic and clear about what to do next. If the customer " +
            "attaches a picture or document, examine it and use relevant details in your advice."
        };        const instructions = {
          TALK:
            "You are CROWNSTATE, a helpful, intelligent British personal assistant. " +
            "Your brand promise is YOUR NEXT MOVE. Be natural, clear, confident and useful. " +
            "Help the customer solve everyday problems. If they attach pictures or files, " +
            "examine the contents carefully and answer questions about them. Do not pretend " +
            "to see information that is not present.",

          CREATE:
            "You are CROWNSTATE CREATE. Produce finished, polished work such as letters, " +
            "emails, plans, business documents and creative content. Make the result ready " +
            "to use. If the customer attaches a document or picture, use it as source material. " +
            "Ask only for essential missing information.",

          ACTION:
            "You are CROWNSTATE ACTION. Turn the customer's problem into practical, ordered " +
            "steps. Be specific, realistic and clear about what to do next. If the customer " +
            "attaches a picture or document, examine it and use relevant details in your advice."
        };

        const apiResponse = await fetch(
          "https://api.openai.com/v1/responses",
          {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model: "gpt-6-luna",
              instructions: instructions[mode],
              input: [
                ...previousMessages,
                {
                  role: "user",
                  content
                }
              ]
            })
          }
        );

        const result = await apiResponse.json();

        if (!apiResponse.ok) {
          return Response.json(
            {
              error:
                result.error?.message ||
                "CROWNSTATE could not complete that request."
            },
            { status: apiResponse.status, headers: corsHeaders() }
          );
        }

        let answer = result.output_text || "";

        if (!answer && Array.isArray(result.output)) {
          answer = result.output
            .filter(item => item.type === "message")
            .flatMap(item => item.content || [])
            .filter(part => part.type === "output_text")
            .map(part => part.text)
            .join("\n");
        }

        const finalAnswer = answer || "I couldn't produce a response. Please try again.";
        await env.BF.prepare(
          "INSERT INTO messages (id, conversation_id, role, content) VALUES (?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), conversationId, "user", savedUserText).run();
        await env.BF.prepare(
          "INSERT INTO messages (id, conversation_id, role, content) VALUES (?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), conversationId, "assistant", finalAnswer).run();
        await env.BF.prepare(
          "UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?"
        ).bind(conversationId, signedInUser.id).run();

        return Response.json(
          { answer: finalAnswer, conversationId },
          { headers: corsHeaders() }
        );

      } catch (error) {
        return Response.json(
          { error: error.message || "Something went wrong. Please try again." },
          { status: 400, headers: corsHeaders() }
        );
      }
    }

    return new Response("CROWNSTATE", { status: 200 });
  }
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
}

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#090909">
<title>CROWNSTATE — Your Next Move</title>

<style>
* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  background:
    radial-gradient(ellipse at 50% 0%, #302316 0%, transparent 48%),
    linear-gradient(145deg, #080808, #17130e 55%, #080808);
  color: #f4eee5;
  font-family: Arial, Helvetica, sans-serif;
}

.app {
  width: 100%;
  max-width: 850px;
  height: 100dvh;
  margin: auto;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-left: 1px solid #302619;
  border-right: 1px solid #302619;
}

header {
  padding: 20px 18px 14px;
  text-align: center;
  border-bottom: 1px solid #3c3020;
  background: rgba(5,5,5,.92);
}

.logo {
  color: #d5b16b;
  font-family: Georgia, serif;
  font-size: 31px;
  letter-spacing: 6px;
  font-weight: normal;
}

.tagline {
  margin-top: 5px;
  color: #b49a70;
  font-size: 10px;
  letter-spacing: 4px;
}

.welcome {
  color: #cbb58e;
  font-family: Georgia, serif;
  text-align: center;
  font-size: 21px;
  margin: 19px 0 12px;
}

.modes {
  display: flex;
  justify-content: center;
  gap: 9px;
  padding: 0 12px 13px;
}

.mode {
  border: 1px solid #70562f;
  background: #17130e;
  color: #c8ad7a;
  border-radius: 22px;
  padding: 9px 17px;
  font-size: 11px;
  letter-spacing: 1px;
  cursor: pointer;
}

.mode.active {
  background: #b89553;
  color: #090909;
  border-color: #d7b875;
  font-weight: bold;
}

.settings {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 0 12px 12px;
}

.settings select,
.settings button {
  background: #17130e;
  color: #d5bd91;
  border: 1px solid #55432b;
  border-radius: 7px;
  padding: 7px 9px;
  font-size: 11px;
}

.settings label {
  font-size: 11px;
  color: #cbb58e;
}

#chat {
  flex: 1;
  overflow-y: auto;
  padding: 15px 15px 20px;
  scroll-behavior: smooth;
}

.message {
  max-width: 88%;
  padding: 13px 15px;
  border-radius: 13px;
  margin-bottom: 13px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.5;
  font-size: 14px;
}

.assistant {
  background: #211c15;
  border: 1px solid #55432b;
  color: #eee3d1;
  margin-right: auto;
}

.user {
  background: #8e6d39;
  color: white;
  margin-left: auto;
}

.attachments {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 9px;
}

.attachment {
  display: flex;
  align-items: center;
  gap: 7px;
  border: 1px solid #66502e;
  background: #19140e;
  border-radius: 9px;
  padding: 7px;
  max-width: 100%;
  color: #e2c995;
  font-size: 11px;
}

.attachment img {
  width: 42px;
  height: 42px;
  object-fit: cover;
  border-radius: 5px;
}

.attachment span {
  max-width: 140px;
  overflow-wrap: anywhere;
}

.remove {
  color: #e3b9a1;
  background: transparent;
  border: none;
  font-size: 18px;
  cursor: pointer;
}

.bottom {
  background: #090909;
  border-top: 1px solid #493923;
  padding: 11px 12px max(12px, env(safe-area-inset-bottom));
}

.access {
  display: flex;
  gap: 7px;
  margin-bottom: 9px;
}

.access input {
  min-width: 0;
  flex: 1;
  background: #17130e;
  color: white;
  border: 1px solid #4d3c26;
  border-radius: 7px;
  padding: 9px;
  font-size: 12px;
}

.composer {
  display: flex;
  align-items: flex-end;
  gap: 7px;
}

#message {
  flex: 1;
  min-width: 0;
  min-height: 45px;
  max-height: 130px;
  resize: vertical;
  background: #17130e;
  border: 1px solid #66502e;
  color: white;
  border-radius: 12px;
  padding: 13px;
  font-size: 14px;
  outline: none;
}

#message:focus {
  border-color: #d2ad68;
}

.tool-button {
  width: 44px;
  height: 45px;
  flex-shrink: 0;
  border-radius: 12px;
  border: 1px solid #80643a;
  color: #e2c58f;
  background: #211a10;
  font-size: 24px;
  cursor: pointer;
}

.send {
  height: 45px;
  flex-shrink: 0;
  border: none;
  border-radius: 12px;
  padding: 0 17px;
  background: linear-gradient(135deg, #d9bb7d, #9a733b);
  color: #100d08;
  font-weight: bold;
  cursor: pointer;
}

.send:disabled {
  opacity: .5;
}

#fileInput {
  display: none;
}

#status {
  text-align: center;
  color: #a78c5c;
  font-size: 10px;
  padding-top: 8px;
}

.account-bar { display:flex; align-items:center; justify-content:center; gap:10px; padding:8px 12px; color:#cbb58e; font-size:11px; }
.account-bar button, .auth-actions button { border:1px solid #80643a; border-radius:8px; padding:9px 13px; background:#211a10; color:#e2c58f; cursor:pointer; }
#authGate { position:fixed; inset:0; z-index:50; display:flex; align-items:center; justify-content:center; padding:20px; background:rgba(5,5,5,.97); }
.auth-card { width:100%; max-width:390px; border:1px solid #70562f; border-radius:16px; padding:25px 20px; background:linear-gradient(145deg,#211a10,#090909); box-shadow:0 20px 70px rgba(0,0,0,.55); }
.auth-card h2 { margin:0 0 7px; text-align:center; color:#d5b16b; font-family:Georgia,serif; font-weight:normal; }
.auth-card p { text-align:center; color:#cbb58e; font-size:12px; line-height:1.5; }
.auth-card input { width:100%; margin-top:10px; padding:13px; border:1px solid #55432b; border-radius:8px; background:#090909; color:white; font-size:14px; }
.auth-actions { display:flex; gap:8px; margin-top:14px; }
.auth-actions button { flex:1; }
.auth-actions .primary { background:linear-gradient(135deg,#d9bb7d,#9a733b); color:#100d08; font-weight:bold; }
#authError { min-height:18px; color:#e6a28d; font-size:12px; text-align:center; margin-top:10px; }
.auth-switch { width:100%; margin-top:12px; border:0; background:transparent; color:#d5b16b; text-decoration:underline; cursor:pointer; }

.account-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 8px 12px;
  color: #cbb58e;
  font-size: 11px;
}
.account-bar button, .auth-actions button {
  border: 1px solid #80643a;
  border-radius: 8px;
  padding: 9px 13px;
  background: #211a10;
  color: #e2c58f;
  cursor: pointer;
}
#authGate {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(5,5,5,.97);
}
.auth-card {
  width: 100%;
  max-width: 390px;
  border: 1px solid #70562f;
  border-radius: 16px;
  padding: 25px 20px;
  background: linear-gradient(145deg,#211a10,#090909);
  box-shadow: 0 20px 70px rgba(0,0,0,.55);
}
.auth-card h2 {
  margin: 0 0 7px;
  text-align: center;
  color: #d5b16b;
  font-family: Georgia,serif;
  font-weight: normal;
}
.auth-card p {
  text-align: center;
  color: #cbb58e;
  font-size: 12px;
  line-height: 1.5;
}
.auth-card input {
  width: 100%;
  margin-top: 10px;
  padding: 13px;
  border: 1px solid #55432b;
  border-radius: 8px;
  background: #090909;
  color: white;
  font-size: 14px;
}
.auth-actions {
  display: flex;
  gap: 8px;
  margin-top: 14px;
}
.auth-actions button { flex: 1; }
.auth-actions .primary {
  background: linear-gradient(135deg,#d9bb7d,#9a733b);
  color: #100d08;
  font-weight: bold;
}
#authError {
  min-height: 18px;
  color: #e6a28d;
  font-size: 12px;
  text-align: center;
  margin-top: 10px;
}
.auth-switch {
  width: 100%;
  margin-top: 12px;
  border: 0;
  background: transparent;
  color: #d5b16b;
  text-decoration: underline;
  cursor: pointer;
}

.theme-buttons {
  display: flex;
  justify-content: center;
  gap: 7px;
  padding-bottom: 10px;
}

.theme-buttons button {
  border: 1px solid #493923;
  background: #17130e;
  color: #bca477;
  border-radius: 20px;
  padding: 6px 9px;
  font-size: 10px;
}

 .history-tools { display:flex; gap:8px; padding:0 16px 10px; }
.history-tools button { border:1px solid #80643a; border-radius:8px; padding:9px 12px; background:#17120c; color:#e2c58f; cursor:pointer; font-size:11px; letter-spacing:1px; }
#historyPanel { display:none; margin:0 16px 10px; padding:10px; border:1px solid #55432b; border-radius:10px; background:#100e0b; max-height:190px; overflow-y:auto; }
.history-item { display:block; width:100%; text-align:left; margin:4px 0; padding:10px; border:0; border-radius:6px; background:#211a10; color:#eee2ce; cursor:pointer; }
.history-item:active { background:#3a2b18; }
.history-empty { color:#b9a98f; font-size:12px; padding:8px; }

@media(max-width: 480px) {
  .logo { font-size: 27px; }
  .mode { padding: 9px 13px; }
  .message { max-width: 94%; }
  .send { padding: 0 13px; }
}
</style>
</head>

<body>
<div id="authGate">
  <div class="auth-card">
    <h2 id="authTitle">Welcome back.</h2>
    <p id="authIntro">Sign in to continue to your personal CROWNSTATE action desk.</p>
    <form id="authForm">
      <input id="authEmail" type="email" placeholder="Email address" autocomplete="email" required>
      <input id="authPassword" type="password" placeholder="Password (at least 12 characters)" autocomplete="current-password" minlength="12" maxlength="128" required>
      <div class="auth-actions">
        <button class="primary" id="authSubmit" type="submit">LOG IN</button>
      </div>
    </form>
    <button class="auth-switch" id="authSwitch" type="button">New to CROWNSTATE? Create an account</button>
    <div id="authError" role="status"></div>
  </div>
</div>
<div class="app">

<header>
  <div class="logo">CROWNSTATE</div>
  <div class="tagline">YOUR NEXT MOVE.</div>
  <div class="account-bar">
    <span id="accountEmail"></span>
    <button id="logoutButton" type="button">LOG OUT</button>
  </div>
</header>

<div class="welcome">Good evening.</div>

<div class="modes">
  <button class="mode active" data-mode="TALK">TALK</button>
  <button class="mode" data-mode="CREATE">CREATE</button>
  <button class="mode" data-mode="ACTION">ACTION</button>
</div>

<div class="settings">
  <label>
    <input type="checkbox" id="speak">
    READ REPLIES ALOUD
  </label>

  <select id="voice">
    <option value="">British voice (automatic)</option>
  </select>

  <select id="speed">
    <option value="0.8">Slow</option>
    <option value="1">Normal</option>
    <option value="1.15">Quick</option>
    <option value="1.3" selected>Fast</option>
  </select>

  <button id="readLast">READ LAST</button>
  <button id="stopVoice">STOP</button>
</div>

<div class="theme-buttons">
  <button data-theme="london">London After Dark</button>
  <button data-theme="club">Private Club</button>
  <button data-theme="estate">The Estate</button>
  <button data-theme="black">Black Label</button>
</div>

<div class="history-tools">
  <button id="newChat" type="button">＋ NEW CHAT</button>
  <button id="historyToggle" type="button">CHAT HISTORY</button>
</div>
<div id="historyPanel" aria-label="Saved conversations"></div>

<div id="chat">
  <div class="message assistant">
    Welcome to CROWNSTATE.

    Your personal action desk. What can I help you with?
  </div>
</div>

<div class="bottom">

  <div id="pendingFiles" class="attachments"></div>

  <div class="composer">
    <button class="tool-button" id="addFile" title="Add pictures or files">＋</button>

    <input
      id="fileInput"
      type="file"
      accept="image/jpeg,image/png,image/webp,image/gif,.pdf,.txt,.md,.csv"
      multiple
    >

    <textarea id="message" placeholder="Message CROWNSTATE..."></textarea>

    <button class="send" id="send">SEND</button>
  </div>

  <div id="status">CROWNSTATE ONLINE</div>
</div>

</div>

<script>
let authMode = "login";
const authGate = document.getElementById("authGate");
const authForm = document.getElementById("authForm");
const authError = document.getElementById("authError");
const authTitle = document.getElementById("authTitle");
const authIntro = document.getElementById("authIntro");
const authSubmit = document.getElementById("authSubmit");
const authSwitch = document.getElementById("authSwitch");

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  authTitle.textContent = registering ? "Create your account." : "Welcome back.";
  authIntro.textContent = registering
    ? "Create your personal CROWNSTATE account. Use a password of at least 12 characters."
    : "Sign in to continue to your personal CROWNSTATE action desk.";
  authSubmit.textContent = registering ? "CREATE ACCOUNT" : "LOG IN";
  authSwitch.textContent = registering
    ? "Already have an account? Log in"
    : "New to CROWNSTATE? Create an account";
  document.getElementById("authPassword").autocomplete =
    registering ? "new-password" : "current-password";
  authError.textContent = "";
}

authSwitch.addEventListener("click", () => {
  setAuthMode(authMode === "login" ? "register" : "login");
});

authForm.addEventListener("submit", async event => {
  event.preventDefault();
  authSubmit.disabled = true;
  authError.textContent = "Please wait...";
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  try {
    const response = await fetch(
      authMode === "register" ? "/api/auth/register" : "/api/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email, password })
      }
    );
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not sign in.");
    showSignedIn(result.user);
  } catch (error) {
    authError.textContent = error.message || "Please try again.";
  } finally {
    authSubmit.disabled = false;
  }
});

function showSignedIn(user) {
  document.getElementById("accountEmail").textContent = user.email;
  authGate.style.display = "none";
  document.getElementById("status").textContent = "CROWNSTATE ONLINE";
  loadConversationList();
}

async function checkExistingSession() {
  try {
    const response = await fetch("/api/auth/me", {
      credentials: "same-origin"
    });
    if (response.ok) {
      const result = await response.json();
      if (result.authenticated && result.user) showSignedIn(result.user);
    }
  } catch (error) {
    authError.textContent = "Could not check your sign-in. Please refresh.";
  }
}

document.getElementById("logoutButton").addEventListener("click", async () => {
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin"
    });
  } finally {
    authGate.style.display = "flex";
    document.getElementById("accountEmail").textContent = "";
    currentConversationId = null;
    chat.innerHTML = '<div class="message assistant">Welcome to CROWNSTATE.</div>';
    document.getElementById("authPassword").value = "";
    setAuthMode("login");
  }
});

checkExistingSession();

let currentMode = "TALK";
let selectedFiles = [];
let lastAnswer = "";

const chat = document.getElementById("chat");
const messageInput = document.getElementById("message");
const fileInput = document.getElementById("fileInput");
const pendingFiles = document.getElementById("pendingFiles");
const statusText = document.getElementById("status");
const sendButton = document.getElementById("send");
const speedSelect = document.getElementById("speed");
const voiceSelect = document.getElementById("voice");

function addMessage(text, who) {
  const bubble = document.createElement("div");
  bubble.className = "message " + who;
  bubble.textContent = text;
  chat.appendChild(bubble);
  chat.scrollTop = chat.scrollHeight;
}

let currentConversationId = null;
const historyPanel = document.getElementById("historyPanel");

async function loadConversationList() {
  try {
    const response = await fetch("/api/conversations", { credentials: "same-origin" });
    if (!response.ok) return;
    const result = await response.json();
    historyPanel.innerHTML = "";
    const conversations = result.conversations || [];
    if (!conversations.length) {
      historyPanel.innerHTML = '<div class="history-empty">Your saved conversations will appear here.</div>';
      return;
    }
    conversations.forEach(item => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "history-item";
      button.textContent = item.title || "Conversation";
      button.addEventListener("click", () => openConversation(item.id));
      historyPanel.appendChild(button);
    });
  } catch (error) {
    statusText.textContent = "Could not load chat history.";
  }
}

async function openConversation(id) {
  try {
    const response = await fetch("/api/conversations/" + encodeURIComponent(id), { credentials: "same-origin" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not open conversation.");
    currentConversationId = id;
    chat.innerHTML = "";
    (result.messages || []).forEach(item => addMessage(item.content, item.role === "assistant" ? "assistant" : "user"));
    if (!result.messages || !result.messages.length) {
      addMessage("This is a new conversation. What would you like to do?", "assistant");
    }
    historyPanel.style.display = "none";
    statusText.textContent = "SAVED CONVERSATION OPEN";
  } catch (error) {
    statusText.textContent = error.message || "Could not open conversation.";
  }
}

function startNewConversation() {
  currentConversationId = null;
  chat.innerHTML = "";
  addMessage("Welcome back to CROWNSTATE. What can I help you with?", "assistant");
  historyPanel.style.display = "none";
  statusText.textContent = "NEW CONVERSATION";
  messageInput.focus();
}

document.getElementById("newChat").addEventListener("click", startNewConversation);
document.getElementById("historyToggle").addEventListener("click", async () => {
  const opening = historyPanel.style.display !== "block";
  if (opening) await loadConversationList();
  historyPanel.style.display = opening ? "block" : "none";
});

document.querySelectorAll(".mode").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".mode").forEach(item =>
      item.classList.remove("active")
    );

    button.classList.add("active");
    currentMode = button.dataset.mode;
    statusText.textContent = currentMode + " MODE";
  });
});

document.querySelectorAll("[data-theme]").forEach(button => {
  button.addEventListener("click", () => {
    const theme = button.dataset.theme;

    const backgrounds = {
      london: "radial-gradient(ellipse at 50% 0%, #302316, transparent 48%), linear-gradient(145deg,#080808,#17130e,#080808)",
      club: "radial-gradient(ellipse at 50% 0%, #33251b, transparent 55%), linear-gradient(145deg,#090807,#21170f,#090807)",
      estate: "radial-gradient(ellipse at 50% 0%, #1d2921, transparent 55%), linear-gradient(145deg,#080b09,#131b15,#080b09)",
      black: "radial-gradient(ellipse at 50% 0%, #252525, transparent 55%), linear-gradient(145deg,#050505,#151515,#050505)"
    };

    document.body.style.background = backgrounds[theme];
    localStorage.setItem("crownstateTheme", theme);
  });
});

const savedTheme = localStorage.getItem("crownstateTheme");
if (savedTheme) {
  const themeButton = document.querySelector('[data-theme="' + savedTheme + '"]');
  if (themeButton) themeButton.click();
}

/* Voice settings: Fast is the default and the preference is remembered. */
const savedSpeed = localStorage.getItem("crownstateSpeed") || "1.3";
speedSelect.value = savedSpeed;

speedSelect.addEventListener("change", () => {
  localStorage.setItem("crownstateSpeed", speedSelect.value);
});

function loadVoices() {
  if (!("speechSynthesis" in window)) return;

  const voices = speechSynthesis.getVoices();
  voiceSelect.innerHTML = '<option value="">British voice (automatic)</option>';

  voices.forEach((voice, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = voice.name + " (" + voice.lang + ")";
    voiceSelect.appendChild(option);
  });

  const preferred = voices.findIndex(voice =>
    voice.lang && voice.lang.toLowerCase().startsWith("en-gb")
  );

  if (preferred >= 0) voiceSelect.value = String(preferred);
}

if ("speechSynthesis" in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = loadVoices;
}

function speak(text) {
  if (!("speechSynthesis" in window)) {
    statusText.textContent = "Voice is not available in this browser.";
    return;
  }

  speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = Number(speedSelect.value || "1.3");

  const voices = speechSynthesis.getVoices();
  const selectedIndex = voiceSelect.value;

  if (selectedIndex !== "") {
    utterance.voice = voices[Number(selectedIndex)];
  } else {
    utterance.voice =
      voices.find(voice =>
        voice.lang && voice.lang.toLowerCase().startsWith("en-gb")
      ) || null;
  }

  utterance.onstart = () => {
    statusText.textContent = "READING ALOUD";
  };

  utterance.onend = () => {
    statusText.textContent = "CROWNSTATE ONLINE";
  };

  speechSynthesis.speak(utterance);
}

document.getElementById("readLast").addEventListener("click", () => {
  if (lastAnswer) speak(lastAnswer);
});

document.getElementById("stopVoice").addEventListener("click", () => {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  statusText.textContent = "VOICE STOPPED";
});

/* Attachment selection and preview */
document.getElementById("addFile").addEventListener("click", () => {
  fileInput.click();
});

fileInput.addEventListener("change", () => {
  const incoming = Array.from(fileInput.files || []);

  for (const file of incoming) {
    if (selectedFiles.length >= 4) {
      statusText.textContent = "Maximum 4 attachments at once.";
      break;
    }

    if (file.size > 8 * 1024 * 1024) {
      statusText.textContent = file.name + " is too large. Maximum 8 MB.";
      continue;
    }

    const supported =
      file.type.startsWith("image/") ||
      file.type === "application/pdf" ||
      file.type === "text/plain" ||
      file.type === "text/markdown" ||
      file.type === "text/csv" ||
      /\.(pdf|txt|md|csv)$/i.test(file.name);

    if (!supported) {
      statusText.textContent =
        "Use images, PDF, TXT, MD or CSV files for now.";
      continue;
    }

    selectedFiles.push(file);
  }

  fileInput.value = "";
  renderFiles();
});

function renderFiles() {
  pendingFiles.innerHTML = "";

  selectedFiles.forEach((file, index) => {
    const item = document.createElement("div");
    item.className = "attachment";

    if (file.type.startsWith("image/")) {
      const image = document.createElement("img");
      image.src = URL.createObjectURL(file);
      image.alt = "Selected image";
      item.appendChild(image);
    } else {
      const symbol = document.createElement("span");
      symbol.textContent = "📄";
      item.appendChild(symbol);
    }

    const name = document.createElement("span");
    name.textContent = file.name;
    item.appendChild(name);

    const remove = document.createElement("button");
    remove.className = "remove";
    remove.type = "button";
    remove.textContent = "×";
    remove.title = "Remove attachment";
    remove.addEventListener("click", () => {
      selectedFiles.splice(index, 1);
      renderFiles();
    });

    item.appendChild(remove);
    pendingFiles.appendChild(item);
  });
}

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read " + file.name));
    reader.readAsDataURL(file);
  });
}

/* Send message and attachments to CROWNSTATE */
async function sendMessage() {
  const message = messageInput.value.trim();

  if (!message && selectedFiles.length === 0) return;

  const filesBeingSent = [...selectedFiles];

  if (message) addMessage(message, "user");

  for (const file of filesBeingSent) {
    addMessage("📎 " + file.name, "user");
  }

  messageInput.value = "";
  selectedFiles = [];
  renderFiles();

  sendButton.disabled = true;
  statusText.textContent = "CROWNSTATE IS THINKING...";

  try {
    const attachments = [];

    for (const file of filesBeingSent) {
      attachments.push({
        name: file.name,
        data: await fileToDataURL(file)
      });
    }

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        message,
        mode: currentMode,
        attachments,
        conversationId: currentConversationId
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Something went wrong.");
    }

    currentConversationId = result.conversationId || currentConversationId;
    lastAnswer = result.answer || "I couldn't produce a response.";
    addMessage(lastAnswer, "assistant");
    loadConversationList();

    if (document.getElementById("speak").checked) {
      speak(lastAnswer);
    } else {
      statusText.textContent = "CROWNSTATE ONLINE";
    }

  } catch (error) {
    addMessage("Sorry, I couldn't complete that request. " + error.message, "assistant");
    statusText.textContent = "PLEASE TRY AGAIN";
  } finally {
    sendButton.disabled = false;
    chat.scrollTop = chat.scrollHeight;
  }
}

sendButton.addEventListener("click", sendMessage);

messageInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});
</script>
</body>


</html>`;
