
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({ service: "CROWNSTATE", status: "online" });
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      if (request.headers.get("Authorization") !== `Bearer ${env.CROWNSTATE_ACCESS_TOKEN}`) {
        return Response.json({ error: "Incorrect access password." }, { status: 401 });
      }

      try {
        const body = await request.json();
        const message = String(body.message || "").trim();
        const mode = String(body.mode || "TALK").toUpperCase();

        if (!message) return Response.json({ error: "Please enter a message." }, { status: 400 });
        if (message.length > 10000) return Response.json({ error: "Message is too long." }, { status: 400 });

        const instructions = {
          TALK: "You are CROWNSTATE, a premium personal AI assistant. Your tagline is YOUR NEXT MOVE. Be natural, helpful, clear and conversational. Help people solve everyday problems. Be honest about your limitations.",
          CREATE: "You are CROWNSTATE CREATE. Produce finished, polished work such as emails, letters, CVs, plans and documents. Make sensible assumptions where possible. Use placeholders only when essential information is missing.",
          ACTION: "You are CROWNSTATE ACTION. Turn the user's problem into practical, realistic, ordered steps. Be specific, prioritise what matters and explain the next action clearly."
        };

        const response = await fetch("https://api.openai.com/v1/responses", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "gpt-6-luna",
            instructions: instructions[mode] || instructions.TALK,
            input: message
          })
        });

        const result = await response.json();

        if (!response.ok) {
          return Response.json({ error: result.error?.message || "AI service error." }, { status: 502 });
        }

        let answer = result.output_text || "";

        if (!answer && result.output) {
          answer = result.output
            .filter(item => item.type === "message")
            .flatMap(item => item.content || [])
            .filter(item => item.type === "output_text")
            .map(item => item.text)
            .join("\n");
        }

        if (!answer) return Response.json({ error: "No response received." }, { status: 502 });

        return Response.json({ answer });
      } catch {
        return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
      }
    }

    if (url.pathname !== "/" || request.method !== "GET") {
      return new Response("Not found", { status: 404 });
    }

    return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#090909">
<title>CROWNSTATE — YOUR NEXT MOVE</title>
<style>
:root {
  --gold:#c9a45e;
  --gold-light:#ecd39a;
  --background:#090909;
  --panel:rgba(18,18,18,.88);
  --text:#f5f0e6;
  --muted:#a69d8d;
  --line:rgba(201,164,94,.27);
  --glow:rgba(201,164,94,.12);
}
* {box-sizing:border-box}
body {
  margin:0;
  height:100vh;
  height:100dvh;
  overflow:hidden;
  color:var(--text);
  background:var(--background);
  font-family:Arial,Helvetica,sans-serif;
  transition:background .4s,color .4s;
}
body.theme-london {
  background:
    radial-gradient(ellipse at 80% 15%,rgba(112,91,64,.27),transparent 38%),
    linear-gradient(160deg,transparent 45%,rgba(0,0,0,.65)),
    repeating-linear-gradient(90deg,transparent 0 38px,rgba(201,164,94,.035) 39px 40px),
    linear-gradient(180deg,#171b20 0%,#101316 48%,#08090a 100%);
}
body.theme-club {
  --gold:#d0a65f;
  --gold-light:#f0d49c;
  --background:#100d0a;
  --panel:rgba(35,25,18,.92);
  --line:rgba(208,166,95,.3);
  background:
    radial-gradient(ellipse at 50% 0%,rgba(130,78,35,.24),transparent 55%),
    linear-gradient(145deg,#21170f,#100d0a 70%);
}
body.theme-estate {
  --gold:#c5ae78;
  --gold-light:#e9dcb8;
  --background:#10120f;
  --panel:rgba(25,29,23,.92);
  --line:rgba(197,174,120,.28);
  background:
    radial-gradient(ellipse at 50% 0%,rgba(103,119,86,.27),transparent 55%),
    linear-gradient(150deg,#20271f,#10120f 75%);
}
body.theme-black {
  --gold:#d0b36d;
  --gold-light:#f1d991;
  --background:#050505;
  --panel:rgba(17,17,17,.94);
  --line:rgba(208,179,109,.3);
  background:
    radial-gradient(ellipse at 50% 0%,rgba(201,164,94,.13),transparent 45%),
    repeating-linear-gradient(135deg,transparent 0 80px,rgba(255,255,255,.012) 81px 82px),
    #050505;
}
.app {
  width:100%;
  max-width:900px;
  height:100%;
  margin:auto;
  padding:0 17px;
  display:flex;
  flex-direction:column;
}
header {
  text-align:center;
  padding:18px 0 13px;
  border-bottom:1px solid var(--line);
  flex-shrink:0;
}
.brand {
  font-family:Georgia,serif;
  font-size:30px;
  letter-spacing:7px;
  color:var(--gold-light);
  text-shadow:0 0 25px var(--glow);
}
.tagline {
  font-size:9px;
  letter-spacing:5px;
  color:var(--muted);
  margin-top:7px;
}
.access {
  display:flex;
  justify-content:center;
  gap:7px;
  margin-top:12px;
}
input,textarea,button {font:inherit}
.access input {
  width:min(230px,65%);
  padding:9px 11px;
  border:1px solid var(--line);
  border-radius:8px;
  background:var(--panel);
  color:var(--text);
}
button {cursor:pointer}
.gold-button {
  border:0;
  border-radius:8px;
  color:#17120a;
  background:linear-gradient(135deg,var(--gold-light),var(--gold));
  font-weight:bold;
  padding:10px 15px;
}
.theme-area {
  display:flex;
  justify-content:center;
  align-items:center;
  gap:7px;
  margin-top:12px;
  flex-wrap:wrap;
}
.theme-label {
  font-size:9px;
  color:var(--muted);
  letter-spacing:1px;
}
.theme-button {
  border:1px solid var(--line);
  background:transparent;
  color:var(--muted);
  border-radius:20px;
  padding:6px 9px;
  font-size:9px;
}
.theme-button.active {
  color:var(--gold-light);
  border-color:var(--gold);
  background:var(--glow);
}
.welcome {
  text-align:center;
  padding:18px 0 12px;
  flex-shrink:0;
}
.welcome h1 {
  font-family:Georgia,serif;
  font-size:24px;
  font-weight:normal;
  margin:0 0 6px;
  color:var(--gold-light);
}
.welcome p {
  color:var(--muted);
  font-size:12px;
  margin:0;
}
.modes {
  display:flex;
  justify-content:center;
  gap:10px;
  padding-bottom:12px;
  flex-shrink:0;
}
.mode {
  background:var(--panel);
  border:1px solid var(--line);
  color:var(--muted);
  border-radius:22px;
  padding:9px 22px;
  letter-spacing:1px;
  font-size:10px;
  transition:.2s;
}
.mode.active {
  color:var(--gold-light);
  border-color:var(--gold);
  background:var(--glow);
  box-shadow:0 0 18px var(--glow);
}
.chat {
  flex:1;
  min-height:0;
  overflow-y:auto;
  padding:10px 3px 20px;
  scroll-behavior:smooth;
}
.message {
  max-width:88%;
  padding:13px 15px;
  margin:10px 0;
  border-radius:13px;
  line-height:1.6;
  font-size:14px;
  white-space:pre-wrap;
  overflow-wrap:anywhere;
}
.user {
  margin-left:auto;
  background:rgba(120,91,45,.25);
  border:1px solid var(--line);
}
.assistant {
  margin-right:auto;
  background:var(--panel);
  border:1px solid rgba(255,255,255,.07);
}
.composer {
  flex-shrink:0;
  padding:11px 0 calc(12px + env(safe-area-inset-bottom));
  background:var(--background);
  border-top:1px solid var(--line);
}
.composer-inner {
  display:flex;
  align-items:flex-end;
  gap:8px;
}
textarea {
  flex:1;
  resize:none;
  min-height:48px;
  max-height:120px;
  padding:14px;
  border-radius:12px;
  background:var(--panel);
  border:1px solid var(--line);
  color:var(--text);
  outline:none;
  font-size:14px;
}
textarea:focus,.access input:focus {border-color:var(--gold)}
.send {
  min-height:48px;
  padding:0 19px;
}
.send:disabled {opacity:.5;cursor:wait}
.status {
  text-align:center;
  font-size:10px;
  color:var(--muted);
  min-height:17px;
  padding-top:7px;
}
footer {
  text-align:center;
  font-size:9px;
  letter-spacing:3px;
  color:var(--muted);
  padding:0 0 7px;
  flex-shrink:0;
}
@media(max-width:480px) {
  .app {padding:0 11px}
  header {padding-top:13px}
  .brand {font-size:25px;letter-spacing:5px}
  .theme-button {font-size:8px;padding:6px 7px}
  .mode {padding:9px 17px}
  .message {max-width:94%}
}
</style>
</head>
<body class="theme-london">
<div class="app">
<header>
  <div class="brand">CROWNSTATE</div>
  <div class="tagline">YOUR NEXT MOVE.</div>
  <div class="access">
    <input id="password" type="password" placeholder="Private access password" autocomplete="off">
    <button class="gold-button" id="unlock">UNLOCK</button>
  </div>
  <div class="theme-area">
    <span class="theme-label">YOUR WORLD</span>
    <button class="theme-button active" data-theme="london">LONDON</button>
    <button class="theme-button" data-theme="club">PRIVATE CLUB</button>
    <button class="theme-button" data-theme="estate">ESTATE</button>
    <button class="theme-button" data-theme="black">BLACK LABEL</button>
  </div>
</header>

<section class="welcome">
  <h1>Good evening.</h1>
  <p>Your personal AI action desk.</p>
</section>

<nav class="modes">
  <button class="mode active" data-mode="TALK">TALK</button>
  <button class="mode" data-mode="CREATE">CREATE</button>
  <button class="mode" data-mode="ACTION">ACTION</button>
</nav>

<main class="chat" id="chat" aria-live="polite">
  <div class="message assistant">Welcome to CROWNSTATE. You bring us the problem. We help you sort it. Choose TALK, CREATE or ACTION to get started.</div>
</main>

<section class="composer">
  <div class="composer-inner">
    <textarea id="message" rows="1" placeholder="What can we help you with?" aria-label="Your message"></textarea>
    <button class="gold-button send" id="send">SEND</button>
  </div>
  <div class="status" id="status">Ready when you are.</div>
</section>
<footer>CROWNSTATE · YOUR NEXT MOVE</footer>
</div>

<script>
let selectedMode = "TALK";
let busy = false;

const chat = document.getElementById("chat");
const messageBox = document.getElementById("message");
const passwordBox = document.getElementById("password");
const sendButton = document.getElementById("send");
const statusBox = document.getElementById("status");

document.querySelectorAll(".theme-button").forEach(button => {
  button.addEventListener("click", () => {
    const theme = button.dataset.theme;
    document.body.className = "theme-" + theme;
    document.querySelectorAll(".theme-button").forEach(item => {
      item.classList.toggle("active", item === button);
    });
  });
});

document.querySelectorAll(".mode").forEach(button => {
  button.addEventListener("click", () => {
    selectedMode = button.dataset.mode;
    document.querySelectorAll(".mode").forEach(item => {
      item.classList.toggle("active", item === button);
    });
    statusBox.textContent = selectedMode + " mode selected.";
  });
});

document.getElementById("unlock").addEventListener("click", () => {
  if (passwordBox.value.trim()) {
    statusBox.textContent = "Access password entered. Ready to go.";
    messageBox.focus();
  } else {
    statusBox.textContent = "Please enter your access password.";
    passwordBox.focus();
  }
});

function addMessage(text, type) {
  const bubble = document.createElement("div");
  bubble.className = "message " + type;
  bubble.textContent = text;
  chat.appendChild(bubble);
  chat.scrollTop = chat.scrollHeight;
}

async function sendMessage() {
  const message = messageBox.value.trim();
  const password = passwordBox.value;

  if (busy) return;

  if (!password) {
    statusBox.textContent = "Please enter your access password first.";
    passwordBox.focus();
    return;
  }

  if (!message) {
    messageBox.focus();
    return;
  }

  addMessage(message, "user");
  messageBox.value = "";
  messageBox.style.height = "48px";
  busy = true;
  sendButton.disabled = true;
  statusBox.textContent = "CROWNSTATE is thinking...";

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + password
      },
      body: JSON.stringify({ message, mode: selectedMode })
    });

    const data = await response.json();

    if (!response.ok) throw new Error(data.error || "Unable to get a reply.");

    addMessage(data.answer, "assistant");
    statusBox.textContent = "CROWNSTATE is ready.";
  } catch (error) {
    addMessage("Sorry, something went wrong: " + error.message, "assistant");
    statusBox.textContent = "Please try again.";
  } finally {
    busy = false;
    sendButton.disabled = false;
    messageBox.focus();
  }
}

sendButton.addEventListener("click", sendMessage);

messageBox.addEventListener("input", () => {
  messageBox.style.height = "48px";
  messageBox.style.height = Math.min(messageBox.scrollHeight, 120) + "px";
});

messageBox.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage();
  }
});
</script>
</body>
</html>`, {
      headers: {
        "Content-Type": "text/html; charset=UTF-8",
        "Cache-Control": "no-store"
      }
    });
  }
};
