
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({
        service: "CROWNSTATE",
        status: "online"
      });
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      const auth = request.headers.get("Authorization");

      if (auth !== `Bearer ${env.CROWNSTATE_ACCESS_TOKEN}`) {
        return Response.json(
          { error: "Incorrect access password." },
          { status: 401 }
        );
      }

      try {
        const body = await request.json();
        const message = String(body.message || "").trim();
        const mode = String(body.mode || "TALK").toUpperCase();

        if (!message) {
          return Response.json(
            { error: "Please enter a message." },
            { status: 400 }
          );
        }

        if (message.length > 10000) {
          return Response.json(
            { error: "Message is too long." },
            { status: 400 }
          );
        }

        const instructions = {
          TALK: "You are CROWNSTATE, a premium personal AI assistant. Your tagline is YOUR NEXT MOVE. Be natural, helpful, clear and conversational. Help people solve everyday problems. Be honest about your limitations.",
          CREATE: "You are CROWNSTATE CREATE. Produce finished, polished work such as emails, letters, CVs, plans and documents. Make sensible assumptions where possible. Use placeholders only when essential information is missing.",
          ACTION: "You are CROWNSTATE ACTION. Turn the user's problem into practical, realistic, ordered steps. Be specific, prioritise what matters and explain the next action clearly."
        };

        const systemInstruction =
          instructions[mode] || instructions.TALK;

        const aiResponse = await fetch(
          "https://api.openai.com/v1/responses",
          {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model: "gpt-6-luna",
              instructions: systemInstruction,
              input: message
            })
          }
        );

        const result = await aiResponse.json();

        if (!aiResponse.ok) {
          return Response.json(
            { error: result.error?.message || "AI service error." },
            { status: 502 }
          );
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

        if (!answer) {
          return Response.json(
            { error: "No response was received. Please try again." },
            { status: 502 }
          );
        }

        return Response.json({ answer });

      } catch (error) {
        return Response.json(
          { error: "Something went wrong. Please try again." },
          { status: 500 }
        );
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
  --gold: #c8a45d;
  --gold-light: #e5c783;
  --bg: #090909;
  --panel: #151515;
  --text: #f5f0e6;
  --muted: #9b9589;
  --line: rgba(200,164,93,.22);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background:
    radial-gradient(ellipse at 50% -20%, #302719 0%, transparent 55%),
    var(--bg);
  color: var(--text);
  font-family: Arial, Helvetica, sans-serif;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}
.app {
  max-width: 850px;
  height: 100%;
  margin: auto;
  display: flex;
  flex-direction: column;
  padding: 0 18px;
}
header {
  padding: 23px 0 16px;
  text-align: center;
  border-bottom: 1px solid var(--line);
  flex-shrink: 0;
}
.brand {
  color: var(--gold-light);
  font-family: Georgia, serif;
  font-size: 30px;
  letter-spacing: 7px;
}
.tagline {
  color: var(--muted);
  font-size: 10px;
  letter-spacing: 4px;
  margin-top: 8px;
}
.access {
  display: flex;
  gap: 8px;
  justify-content: center;
  margin-top: 15px;
}
input, textarea {
  font: inherit;
}
.access input {
  width: min(230px, 65%);
  background: #171717;
  color: white;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 10px;
}
button {
  cursor: pointer;
}
.access button, .send {
  background: linear-gradient(135deg, #e1c27e, #a77c37);
  border: 0;
  color: #17120a;
  border-radius: 8px;
  padding: 10px 16px;
  font-weight: bold;
}
.welcome {
  text-align: center;
  padding: 19px 0 13px;
  flex-shrink: 0;
}
.welcome h1 {
  font-family: Georgia, serif;
  font-size: 23px;
  font-weight: normal;
  margin: 0 0 7px;
}
.welcome p {
  color: var(--muted);
  font-size: 13px;
  margin: 0;
}
.modes {
  display: flex;
  justify-content: center;
  gap: 10px;
  padding-bottom: 13px;
  flex-shrink: 0;
}
.mode {
  background: #171717;
  border: 1px solid var(--line);
  color: var(--muted);
  border-radius: 20px;
  padding: 9px 21px;
  letter-spacing: 1px;
  font-size: 11px;
}
.mode.active {
  background: #302719;
  border-color: var(--gold);
  color: var(--gold-light);
}
.chat {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 2px 20px;
  scroll-behavior: smooth;
}
.message {
  max-width: 88%;
  padding: 13px 15px;
  margin: 10px 0;
  border-radius: 13px;
  line-height: 1.55;
  font-size: 14px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.user {
  margin-left: auto;
  background: #342b1c;
  border: 1px solid var(--line);
}
.assistant {
  margin-right: auto;
  background: #191919;
  border: 1px solid #292929;
}
.assistant strong {
  color: var(--gold-light);
}
.composer {
  flex-shrink: 0;
  padding: 12px 0 calc(14px + env(safe-area-inset-bottom));
  background: var(--bg);
  border-top: 1px solid var(--line);
}
.composer-inner {
  display: flex;
  align-items: flex-end;
  gap: 9px;
}
textarea {
  flex: 1;
  resize: none;
  min-height: 48px;
  max-height: 120px;
  padding: 14px;
  border-radius: 12px;
  background: #191919;
  border: 1px solid var(--line);
  color: white;
  outline: none;
  font-size: 14px;
}
textarea:focus, .access input:focus {
  border-color: var(--gold);
}
.send {
  min-height: 48px;
  padding: 0 20px;
}
.send:disabled {
  opacity: .5;
  cursor: wait;
}
.status {
  text-align: center;
  font-size: 11px;
  color: var(--muted);
  min-height: 17px;
  padding-top: 7px;
}
footer {
  color: #716b60;
  font-size: 9px;
  letter-spacing: 2px;
  text-align: center;
  padding: 0 0 8px;
}
@media(max-width:480px) {
  .app { padding: 0 12px; }
  header { padding-top: 18px; }
  .brand { font-size: 26px; letter-spacing: 5px; }
  .message { max-width: 94%; }
  .mode { padding: 9px 17px; }
}
</style>
</head>
<body>
<div class="app">
  <header>
    <div class="brand">CROWNSTATE</div>
    <div class="tagline">YOUR NEXT MOVE.</div>
    <div class="access">
      <input id="password" type="password" placeholder="Your private access password" autocomplete="off">
      <button id="unlock">UNLOCK</button>
    </div>
  </header>

  <section class="welcome">
    <h1>Good evening.</h1>
    <p>What can we help you sort today?</p>
  </section>

  <nav class="modes">
    <button class="mode active" data-mode="TALK">TALK</button>
    <button class="mode" data-mode="CREATE">CREATE</button>
    <button class="mode" data-mode="ACTION">ACTION</button>
  </nav>

  <main class="chat" id="chat" aria-live="polite">
    <div class="message assistant">
      Welcome to CROWNSTATE. Choose TALK, CREATE or ACTION, and tell us what you need help with.
    </div>
  </main>

  <section class="composer">
    <div class="composer-inner">
      <textarea id="message" rows="1" placeholder="Type your message..." aria-label="Your message"></textarea>
      <button class="send" id="send">SEND</button>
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

function addMessage(text, type) {
  const bubble = document.createElement("div");
  bubble.className = "message " + type;
  bubble.textContent = text;
  chat.appendChild(bubble);
  chat.scrollTop = chat.scrollHeight;
}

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
    statusBox.textContent = "Access password entered. You're ready to chat.";
    messageBox.focus();
  } else {
    statusBox.textContent = "Please enter your access password.";
    passwordBox.focus();
  }
});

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
      body: JSON.stringify({
        message: message,
        mode: selectedMode
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Unable to get a reply.");
    }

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
