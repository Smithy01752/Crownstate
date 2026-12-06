
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return reply({
        service: "CROWNSTATE",
        status: "online"
      });
    }

    if (request.method !== "POST" || url.pathname !== "/api/chat") {
      return reply({ error: "Not found" }, 404);
    }

    if (!env.OPENAI_API_KEY || !env.CROWNSTATE_ACCESS_TOKEN) {
      return reply({ error: "Service is not configured" }, 503);
    }

    const suppliedToken = request.headers.get("Authorization");

    if (suppliedToken !== `Bearer ${env.CROWNSTATE_ACCESS_TOKEN}`) {
      return reply({ error: "Unauthorised" }, 401);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return reply({ error: "Invalid request" }, 400);
    }

    const message = body.message;
    const allowedModes = ["TALK", "CREATE", "ACTION"];
    const mode = allowedModes.includes(body.mode)
      ? body.mode
      : "TALK";

    if (typeof message !== "string" || !message.trim()) {
      return reply({ error: "Please enter a message" }, 400);
    }

    if (message.length > 4000) {
      return reply({ error: "Message is too long" }, 400);
    }

    const instructions = `
You are CROWNSTATE, a premium personal AI action assistant.

Your tagline is YOUR NEXT MOVE.

Help people make progress with everyday tasks and problems.

Be useful, clear, friendly and practical.
Use British English where appropriate.
Never claim to have taken actions you have not taken.

TALK:
Have a natural, helpful conversation.

CREATE:
Produce polished finished drafts, letters, emails and plans.

ACTION:
Give clear, realistic steps to move the user's problem forward.

Keep answers easy to understand.

The selected mode is ${mode}.
`;

    try {
      const response = await fetch(
        "https://api.openai.com/v1/responses",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "gpt-6-luna",
            instructions,
            input: message.trim(),
            max_output_tokens: 700,
          }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        return reply({
          error: "The AI service could not complete your request."
        }, 502);
      }

      const answer = (result.output || [])
        .filter(item => item.type === "message")
        .flatMap(item => item.content || [])
        .filter(item => item.type === "output_text")
        .map(item => item.text)
        .join("\n")
        .trim();

      if (!answer) {
        return reply({
          error: "No answer was returned."
        }, 502);
      }

      return reply({ answer });

    } catch {
      return reply({
        error: "Something went wrong. Please try again."
      }, 500);
    }
  },
};
