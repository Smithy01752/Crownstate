import { handleAuth, getCurrentUser } from "./auth.js";
import { handleMemories } from "./memory.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (url.pathname.startsWith("/api/auth/")) {
      return handleAuth(request, env);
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

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(HTML, {
        headers: {
          "Content-Type": "text/html;charset=UTF-8",
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/api/conversations" && ["GET", "POST"].includes(request.method)) {
      const user = await getCurrentUser(request, env);
      if (!user) return json({ error: "Please sign in." }, 401);

      if (request.method === "GET") {
        const rows = await env.BF.prepare(
          "SELECT id, title, updated_at FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100"
        ).bind(user.id).all();
        return json({ conversations: rows.results || [] });
      }

      const id = crypto.randomUUID();
      await env.BF.prepare(
        "INSERT INTO conversations (id, user_id, title) VALUES (?, ?, ?)"
      ).bind(id, user.id, "New conversation").run();
      return json({ conversation: { id, title: "New conversation" } }, 201);
    }

    const conversationMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)$/);
    if (conversationMatch && request.method === "GET") {
      const user = await getCurrentUser(request, env);
      if (!user) return json({ error: "Please sign in." }, 401);

      const conversationId = decodeURIComponent(conversationMatch[1]);
      const conversation = await env.BF.prepare(
        "SELECT id, title FROM conversations WHERE id = ? AND user_id = ?"
      ).bind(conversationId, user.id).first();

      if (!conversation) return json({ error: "Conversation not found." }, 404);

      const rows = await env.BF.prepare(
        "SELECT role, content, created_at FROM messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC"
      ).bind(conversationId).all();

      return json({ conversation, messages: rows.results || [] });
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      const user = await getCurrentUser(request, env);
      if (!user) return json({ error: "Please sign in to your CROWNSTATE account." }, 401);

      try {
        const body = await request.json();
        const message = String(body.message || "").trim();
        const mode = ["TALK", "CREATE", "ACTION"].includes(body.mode) ? body.mode : "TALK";
        const attachments = Array.isArray(body.attachments) ? body.attachments : [];

        if (!message && attachments.length === 0) {
          return json({ error: "Please write a message or attach a file." }, 400);
        }
        if (attachments.length > 4) {
          return json({ error: "Please attach no more than 4 files at once." }, 400);
        }

        const content = [];
        content.push({
          type: "input_text",
          text: message || "Please examine the attached file or files and help me with them."
        });

        for (const file of attachments) {
          if (!file || typeof file.name !== "string" || typeof file.data !== "string") {
            throw new Error("One of the attachments could not be read.");
          }

          const match = file.data.match(/^data:([^;,]+);base64,([\s\S]+)$/);
          if (!match) throw new Error("The file " + file.name + " is not in a supported format.");

          const mime = match[1].toLowerCase();
          const base64 = match[2];
          const images = ["image/jpeg", "image/png", "image/webp", "image/gif"];
          const documents = ["application/pdf", "text/plain", "text/markdown", "text/csv"];

          if (!images.includes(mime) && !documents.includes(mime)) {
            throw new Error(file.name + " is not supported. Use an image, PDF, TXT, MD or CSV file.");
          }
          if (Math.floor(base64.length * 0.75) > 8 * 1024 * 1024) {
            throw new Error(file.name + " is too large. Maximum size is 8 MB per file.");
          }

          if (images.includes(mime)) {
            content.push({ type: "input_image", image_url: file.data, detail: "auto" });
          } else {
            content.push({ type: "input_file", filename: file.name, file_data: file.data });
          }
        }
                }

        let conversationId = String(body.conversationId || "");
        if (conversationId) {
          const found = await env.BF.prepare(
            "SELECT id FROM conversations WHERE id = ? AND user_id = ?"
          ).bind(conversationId, user.id).first();
          if (!found) return json({ error: "Conversation not found. Please start a new chat." }, 404);
        } else {
          conversationId = crypto.randomUUID();
          const titleSource = message || (attachments.length ? "Attached files" : "New conversation");
          const title = titleSource.replace(/\s+/g, " ").slice(0, 55) || "New conversation";
          await env.BF.prepare(
            "INSERT INTO conversations (id, user_id, title) VALUES (?, ?, ?)"
          ).bind(conversationId, user.id, title).run();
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
          ...attachments.map(file => "[Attached file: " + file.name + "]")
        ].filter(Boolean).join("\n");

        const instructions = {
          TALK:
            "You are CROWNSTATE, a helpful, intelligent British personal assistant. " +
            "Your brand promise is YOUR NEXT MOVE. Be natural, clear, confident and useful. " +
            "Help the customer solve everyday problems. Examine attached pictures or files carefully. " +
            "Do not pretend to see information that is not present.",
          CREATE:
            "You are CROWNSTATE CREATE. Produce finished, polished work such as letters, emails, " +
            "plans, business documents and creative content. Make the result ready to use. " +
            "Use attached documents or pictures as source material. Ask only for essential missing information.",
          ACTION:
            "You are CROWNSTATE ACTION. Turn the customer's problem into practical, ordered steps. " +
            "Be specific, realistic and clear about what to do next. Use relevant details from attachments."
        };

        const apiResponse = await fetch("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + env.OPENAI_API_KEY,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "gpt-6-luna",
            instructions: instructions[mode],
            input: [
              ...previousMessages,
              { role: "user", content }
            ]
          })
        });

        const result = await apiResponse.json();
        if (!apiResponse.ok) {
          return json({
            error: result.error && result.error.message
              ? result.error.message
              : "CROWNSTATE could not complete that request."
          }, apiResponse.status);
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
        ).bind(conversationId, user.id).run();

        return json({ answer: finalAnswer, conversationId });
      } catch (error) {
        return json({ error: error.message || "Something went wrong. Please try again." }, 400);
      }
    }

    return new Response("CROWNSTATE", { status: 200, headers: corsHeaders() });
  }
};

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS, DELETE",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
}

function json(data, status = 200) {
  return Response.json(data, { status, headers: corsHeaders() });
}

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#090909">
<title>CROWNSTATE — Your Next Move</title>
<style>
:root{--gold:#d5b16b;--gold2:#9a733b;--ink:#090909;--panel:#15120e;--line:#493923;--text:#f4eee5;--muted:#bda77f}
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;background:#090909;color:var(--text);font-family:Arial,Helvetica,sans-serif}
body{overflow:hidden}
button,textarea,input,select{font:inherit}
button{cursor:pointer}
.app{height:100dvh;width:100%;display:flex;flex-direction:column;background:radial-gradient(ellipse at 50% 0%,#241b11 0%,#090909 52%)}
.topbar{height:62px;flex-shrink:0;display:flex;align-items:center;justify-content:space-between;padding:0 16px;border-bottom:1px solid var(--line);background:rgba(7,7,7,.96);z-index:2}
.brand{font-family:Georgia,serif;color:var(--gold);letter-spacing:4px;font-size:21px}
.top-actions{display:flex;align-items:center;gap:10px}
.iconbtn{width:40px;height:40px;border:1px solid #5d482b;border-radius:10px;background:#17130e;color:var(--gold);font-size:21px}
.user-email{font-size:11px;color:var(--muted);max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.workspace{flex:1;min-height:0;display:flex;position:relative}
.chat-area{flex:1;min-width:0;display:flex;flex-direction:column;position:relative}
#chat{flex:1;overflow-y:auto;padding:24px max(18px,calc((100% - 820px)/2)) 26px;scroll-behavior:smooth}
.message{max-width:850px;width:fit-content;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6;font-size:15px;padding:13px 16px;border-radius:15px;margin:0 0 15px}
.assistant{background:#1b1813;border:1px solid #493923;color:#eee3d1;margin-right:auto}
.user{background:#8e6d39;color:white;margin-left:auto}
.welcome{max-width:760px;margin:10vh auto 0;text-align:center;position:relative;isolation:isolate}
.welcome:before{content:"♛";position:absolute;z-index:-1;left:50%;top:50%;transform:translate(-50%,-55%);font-family:Georgia,serif;font-size:min(62vw,390px);line-height:1;color:rgba(213,177,107,.075);pointer-events:none}
.welcome h1{font-family:Georgia,serif;font-size:clamp(28px,5vw,42px);font-weight:normal;letter-spacing:4px;color:var(--gold);margin:0 0 12px}
.welcome p{color:#cbb58e;font-size:14px;letter-spacing:1px}
.welcome .hint{margin-top:30px;color:#8e7a59;font-size:12px}
.composer-wrap{flex-shrink:0;padding:12px 16px max(13px,env(safe-area-inset-bottom));background:linear-gradient(180deg,rgba(9,9,9,.84),#090909 35%);border-top:1px solid #302619}
.composer{max-width:900px;margin:auto;display:flex;align-items:flex-end;gap:9px}
#message{flex:1;min-width:0;min-height:48px;max-height:150px;resize:vertical;border:1px solid #66502e;border-radius:15px;background:#17130e;color:white;padding:14px;font-size:15px;outline:none}
#message:focus{border-color:var(--gold)}
.toolbtn,.send{height:48px;flex-shrink:0;border-radius:13px}
.toolbtn{width:47px;border:1px solid #80643a;background:#211a10;color:#e2c58f;font-size:24px}
.send{border:0;padding:0 19px;background:linear-gradient(135deg,#d9bb7d,#9a733b);color:#100d08;font-weight:bold}
.send:disabled{opacity:.5}
#fileInput{display:none}
#pendingFiles{max-width:900px;margin:0 auto 8px;display:flex;gap:8px;flex-wrap:wrap}
.file-chip{display:flex;gap:7px;align-items:center;border:1px solid #66502e;border-radius:9px;background:#19140e;color:#e2c995;padding:6px 9px;font-size:11px}
.file-chip button{border:0;background:none;color:#e3b9a1;font-size:17px}
#status{text-align:center;color:#a78c5c;font-size:10px;padding-top:8px;letter-spacing:1px}
.sidebar{position:absolute;z-index:5;left:0;top:0;bottom:0;width:min(320px,86vw);padding:18px 15px;overflow-y:auto;background:linear-gradient(160deg,#17120c,#090909 65%);border-right:1px solid #70562f;box-shadow:18px 0 45px rgba(0,0,0,.45);transform:translateX(-105%);transition:transform .22s ease}
.sidebar.open{transform:translateX(0)}
.side-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:22px}
.side-title{font-family:Georgia,serif;color:var(--gold);letter-spacing:3px;font-size:17px}
.close-side{border:0;background:none;color:var(--gold);font-size:25px}
.side-label{color:#8f7957;font-size:10px;letter-spacing:2px;margin:19px 0 9px}
.side-action,.mode-button,.history-item{width:100%;text-align:left;border:1px solid #493923;border-radius:9px;background:#15120e;color:#e5d3b0;padding:11px 12px;margin:4px 0;font-size:13px}
.side-action.primary{background:#8e6d39;color:#fff;border-color:#b89553}
.mode-button.active{background:#b89553;color:#090909;border-color:#d7b875;font-weight:bold}
.side-select{width:100%;padding:10px;border:1px solid #55432b;border-radius:8px;background:#17130e;color:#d5bd91;margin:4px 0}
.side-check{display:flex;align-items:center;gap:8px;color:#cbb58e;font-size:12px;padding:8px 2px}
.history-item{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.side-overlay{display:none;position:absolute;inset:0;background:rgba(0,0,0,.5);z-index:4}
.side-overlay.show{display:block}
.account-button{width:100%;padding:10px;border:1px solid #80643a;border-radius:8px;background:#211a10;color:#e2c58f;margin-top:8px}
#authGate{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(5,5,5,.98)}
.auth-card{width:100%;max-width:390px;border:1px solid #70562f;border-radius:16px;padding:25px 20px;background:linear-gradient(145deg,#211a10,#090909);box-shadow:0 20px 70px rgba(0,0,0,.55)}
.auth-card h2{margin:0 0 7px;text-align:center;color:var(--gold);font-family:Georgia,serif;font-weight:normal}
.auth-card p{text-align:center;color:#cbb58e;font-size:12px;line-height:1.5}
.auth-card input{width:100%;margin-top:10px;padding:13px;border:1px solid #55432b;border-radius:8px;background:#090909;color:white;font-size:14px}
.auth-card button{width:100%;margin-top:12px;padding:12px;border:1px solid #80643a;border-radius:8px;background:linear-gradient(135deg,#d9bb7d,#9a733b);color:#100d08;font-weight:bold}
.auth-card .switch{border:0;background:transparent;color:var(--gold);text-decoration:underline;font-weight:normal}
#authError{min-height:18px;color:#e6a28d;font-size:12px;text-align:center;margin-top:10px}
@media(min-width:850px){.sidebar{width:310px}}
@media(max-width:480px){.brand{font-size:17px;letter-spacing:3px}.user-email{max-width:95px}#chat{padding:18px 13px}.message{font-size:14px;max-width:94%}.send{padding:0 14px}.welcome{margin-top:12vh}}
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
      <button id="authSubmit" type="submit">LOG IN</button>
    </form>
    <button class="switch" id="authSwitch" type="button">New to CROWNSTATE? Create an account</button>
    <div id="authError" role="status"></div>
  </div>
</div>

<div class="app">
  <header class="topbar">
    <button class="iconbtn" id="menuButton" type="button" aria-label="Open menu">☰</button>
    <div class="brand">CROWNSTATE</div>
    <div class="top-actions"><span class="user-email" id="accountEmail"></span></div>
  </header>

  <main class="workspace">
    <div class="side-overlay" id="sideOverlay"></div>
    <aside class="sidebar" id="sidebar">
      <div class="side-head"><div class="side-title">YOUR NEXT MOVE</div><button class="close-side" id="closeSidebar" type="button">×</button></div>
      <button class="side-action primary" id="newChat" type="button">＋ NEW CHAT</button>
      <div class="side-label">YOUR MODES</div>
      <button class="mode-button active" data-mode="TALK" type="button">TALK — Everyday help</button>
      <button class="mode-button" data-mode="CREATE" type="button">CREATE — Make something</button>
      <button class="mode-button" data-mode="ACTION" type="button">ACTION — Your next steps</button>
      <div class="side-label">VOICE</div>
      <label class="side-check"><input type="checkbox" id="speak"> Read replies aloud</label>
      <select class="side-select" id="voice"><option value="">British voice (automatic)</option></select>
      <select class="side-select" id="speed">
        <option value="0.8">Slow</option><option value="1">Normal</option><option value="1.15">Quick</option><option value="1.3" selected>Fast</option>
      </select>
      <button class="side-action" id="readLast" type="button">READ LAST REPLY</button>
      <button class="side-action" id="stopVoice" type="button">STOP VOICE</button>
      <div class="side-label">APPEARANCE</div>
      <select class="side-select" id="theme">
        <option value="london">London After Dark</option><option value="club">Private Club</option><option value="estate">The Estate</option><option value="black">Black Label</option>
      </select>
      <div class="side-label">CHAT HISTORY</div>
      <div id="historyPanel"><div class="history-empty">Your saved conversations will appear here.</div></div>
      <div class="side-label">ACCOUNT</div>
      <button class="account-button" id="logoutButton" type="button">LOG OUT</button>
    </aside>

    <section class="chat-area">
      <div id="chat">
        <div class="welcome" id="welcome">
          <h1>CROWNSTATE</h1>
          <p>YOUR NEXT MOVE.</p>
          <div class="hint">Your personal action desk. What can I help you with?</div>
        </div>
      </div>
      <div class="composer-wrap">
        <div id="pendingFiles"></div>
        <div class="composer">
          <button class="toolbtn" id="addFile" type="button" title="Add pictures or files">＋</button>
          <input id="fileInput" type="file" accept="image/jpeg,image/png,image/webp,image/gif,.pdf,.txt,.md,.csv" multiple>
          <textarea id="message" placeholder="Message CROWNSTATE..."></textarea>
          <button class="send" id="send" type="button">SEND</button>
        </div>
        <div id="status">CROWNSTATE ONLINE</div>
      </div>
    </section>
  </main>
</div>

<script>
let authMode = "login";
let currentMode = "TALK";
let currentConversationId = null;
let selectedFiles = [];
let lastAnswer = "";
const $ = id => document.getElementById(id);
const authGate = $("authGate");
const authForm = $("authForm");
const authError = $("authError");
const sidebar = $("sidebar");
const sideOverlay = $("sideOverlay");
const chat = $("chat");
const messageInput = $("message");
const fileInput = $("fileInput");
const pendingFiles = $("pendingFiles");
const statusText = $("status");
const sendButton = $("send");
const historyPanel = $("historyPanel");
const speedSelect = $("speed");
const voiceSelect = $("voice");

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  $("authTitle").textContent = registering ? "Create your account." : "Welcome back.";
  $("authIntro").textContent = registering
    ? "Create your personal CROWNSTATE account. Use a password of at least 12 characters."
    : "Sign in to continue to your personal CROWNSTATE action desk.";
  $("authSubmit").textContent = registering ? "CREATE ACCOUNT" : "LOG IN";
  $("authSwitch").textContent = registering ? "Already have an account? Log in" : "New to CROWNSTATE? Create an account";
  $("authPassword").autocomplete = registering ? "new-password" : "current-password";
  authError.textContent = "";
}
$("authSwitch").addEventListener("click", () => setAuthMode(authMode === "login" ? "register" : "login"));

authForm.addEventListener("submit", async event => {
  event.preventDefault();
  $("authSubmit").disabled = true;
  authError.textContent = "Please wait...";
  try {
    const response = await fetch(authMode === "register" ? "/api/auth/register" : "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ email: $("authEmail").value.trim(), password: $("authPassword").value })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not sign in.");
    showSignedIn(result.user);
  } catch (error) {
    authError.textContent = error.message || "Please try again.";
  } finally {
    $("authSubmit").disabled = false;
  }
});

function showSignedIn(user) {
  $("accountEmail").textContent = user.email;
  authGate.style.display = "none";
  statusText.textContent = "CROWNSTATE ONLINE";
  loadConversationList();
}
async function checkExistingSession() {
  try {
    const response = await fetch("/api/auth/me", { credentials: "same-origin" });
    if (response.ok) {
      const result = await response.json();
      if (result.authenticated && result.user) showSignedIn(result.user);
    }
  } catch (error) {
    authError.textContent = "Could not check your sign-in. Please refresh.";
  }
}
$("logoutButton").addEventListener("click", async () => {
  try { await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }); }
  finally {
    authGate.style.display = "flex";
    $("accountEmail").textContent = "";
    currentConversationId = null;
    resetChat();
    $("authPassword").value = "";
    setAuthMode("login");
    closeSidebar();
  }
});
checkExistingSession();

function openSidebar() { sidebar.classList.add("open"); sideOverlay.classList.add("show"); }
function closeSidebar() { sidebar.classList.remove("open"); sideOverlay.classList.remove("show"); }
$("menuButton").addEventListener("click", openSidebar);
$("closeSidebar").addEventListener("click", closeSidebar);
sideOverlay.addEventListener("click", closeSidebar);
function addMessage(text, who) {
  const welcome = $("welcome");
  if (welcome) welcome.remove();
  const bubble = document.createElement("div");
  bubble.className = "message " + who;
  bubble.textContent = text;
  chat.appendChild(bubble);
  chat.scrollTop = chat.scrollHeight;
}
function resetChat() {
  currentConversationId = null;
  chat.innerHTML = '<div class="welcome" id="welcome"><h1>CROWNSTATE</h1><p>YOUR NEXT MOVE.</p><div class="hint">Your personal action desk. What can I help you with?</div></div>';
  historyPanel.innerHTML = '<div class="history-empty">Your saved conversations will appear here.</div>';
  statusText.textContent = "NEW CONVERSATION";
}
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
  } catch (error) { statusText.textContent = "Could not load chat history."; }
}
async function openConversation(id) {
  try {
    const response = await fetch("/api/conversations/" + encodeURIComponent(id), { credentials: "same-origin" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not open conversation.");
    currentConversationId = id;
    chat.innerHTML = "";
    (result.messages || []).forEach(item => addMessage(item.content, item.role === "assistant" ? "assistant" : "user"));
    if (!result.messages || !result.messages.length) addMessage("This is a new conversation. What would you like to do?", "assistant");
    closeSidebar();
    statusText.textContent = "SAVED CONVERSATION OPEN";
  } catch (error) { statusText.textContent = error.message || "Could not open conversation."; }
}
$("newChat").addEventListener("click", () => { resetChat(); closeSidebar(); messageInput.focus(); });

document.querySelectorAll("[data-mode]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-mode]").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    currentMode = button.dataset.mode;
    statusText.textContent = currentMode + " MODE";
    closeSidebar();
  });
});

const themeBackgrounds = {
  london: "radial-gradient(ellipse at 50% 0%,#302316,transparent 48%),linear-gradient(145deg,#080808,#17130e,#080808)",
  club: "radial-gradient(ellipse at 50% 0%,#33251b,transparent 55%),linear-gradient(145deg,#090807,#21170f,#090807)",
  estate: "radial-gradient(ellipse at 50% 0%,#1d2921,transparent 55%),linear-gradient(145deg,#080b09,#131b15,#080b09)",
  black: "radial-gradient(ellipse at 50% 0%,#252525,transparent 55%),linear-gradient(145deg,#050505,#151515,#050505)"
};
$("theme").addEventListener("change", () => {
  document.body.style.background = themeBackgrounds[$("theme").value] || themeBackgrounds.london;
  localStorage.setItem("crownstateTheme", $("theme").value);
});
const savedTheme = localStorage.getItem("crownstateTheme") || "london";
$("theme").value = savedTheme;
document.body.style.background = themeBackgrounds[savedTheme];

speedSelect.value = localStorage.getItem("crownstateSpeed") || "1.3";
speedSelect.addEventListener("change", () => localStorage.setItem("crownstateSpeed", speedSelect.value));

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
  const preferred = voices.findIndex(voice => voice.lang && voice.lang.toLowerCase().startsWith("en-gb"));
  if (preferred >= 0) voiceSelect.value = String(preferred);
}
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function speak(text) {
  if (!("speechSynthesis" in window)) { statusText.textContent = "Voice is not available in this browser."; return; }
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = Number(speedSelect.value || "1.3");
  const voices = speechSynthesis.getVoices();
  utterance.voice = voiceSelect.value !== "" ? voices[Number(voiceSelect.value)] :
    (voices.find(voice => voice.lang && voice.lang.toLowerCase().startsWith("en-gb")) || null);
  utterance.onstart = () => statusText.textContent = "READING ALOUD";
  utterance.onend = () => statusText.textContent = "CROWNSTATE ONLINE";
  speechSynthesis.speak(utterance);
}
$("readLast").addEventListener("click", () => { if (lastAnswer) speak(lastAnswer); closeSidebar(); });
$("stopVoice").addEventListener("click", () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); statusText.textContent = "VOICE STOPPED"; });
$("addFile").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  const incoming = Array.from(fileInput.files || []);
  for (const file of incoming) {
    if (selectedFiles.length >= 4) { statusText.textContent = "Maximum 4 attachments at once."; break; }
    if (file.size > 8 * 1024 * 1024) { statusText.textContent = file.name + " is too large. Maximum 8 MB."; continue; }
    const supported = file.type.startsWith("image/") || ["application/pdf","text/plain","text/markdown","text/csv"].includes(file.type) || /\.(pdf|txt|md|csv)$/i.test(file.name);
    if (!supported) { statusText.textContent = "Use images, PDF, TXT, MD or CSV files for now."; continue; }
    selectedFiles.push(file);
  }
  fileInput.value = "";
  renderFiles();
});
function renderFiles() {
  pendingFiles.innerHTML = "";
  selectedFiles.forEach((file, index) => {
    const chip = document.createElement("div");
    chip.className = "file-chip";
    const name = document.createElement("span");
    name.textContent = file.name;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.addEventListener("click", () => { selectedFiles.splice(index, 1); renderFiles(); });
    chip.appendChild(name);
    chip.appendChild(remove);
    pendingFiles.appendChild(chip);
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
async function sendMessage() {
  const message = messageInput.value.trim();
  if (!message && selectedFiles.length === 0) return;
  const filesBeingSent = [...selectedFiles];
  if (message) addMessage(message, "user");
  filesBeingSent.forEach(file => addMessage("📎 " + file.name, "user"));
  messageInput.value = "";
  selectedFiles = [];
  renderFiles();
  sendButton.disabled = true;
  statusText.textContent = "CROWNSTATE IS THINKING...";
  try {
    const attachments = [];
    for (const file of filesBeingSent) attachments.push({ name: file.name, data: await fileToDataURL(file) });
    const response = await fetch("/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
      body: JSON.stringify({ message, mode: currentMode, attachments, conversationId: currentConversationId })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Something went wrong.");
    currentConversationId = result.conversationId || currentConversationId;
    lastAnswer = result.answer || "I couldn't produce a response.";
    addMessage(lastAnswer, "assistant");
    loadConversationList();
    if ($("speak").checked) speak(lastAnswer);
    else statusText.textContent = "CROWNSTATE ONLINE";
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
  if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); }
});
</script>
</body>
</html>`;
