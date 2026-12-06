JavaScript
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export default {
  async fetch(request, env) {
    const headers = {
      ...corsHeaders,
      "Content-Type": "application/json",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers });
    }

    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return Response.json({
        app: "CROWNSTATE",
        status: "online",
      }, { headers });
    }

    if (request.method !== "POST" || url.pathname !== "/api/chat") {
      return Response.json(
        { error: "Route not found" },
        { status: 404, headers }
      );
    }

    if (!env.OPENAI_API_KEY) {
      return Response.json(
        { error: "AI connection is not configured yet" },
        { status: 500, headers }
      );
    }

    try {
      const body = await request.json();
      const message = body.message;
      const mode = body.mode || "TALK";

      if (
        typeof message !== "string" ||
        !message.trim() ||
        message.length > 4000
      ) {
        return Response.json(
          { error: "Please enter a message under 4,000 characters." },
          { status: 400, headers }
        );
      }

      const instructions = `
You are CROWNSTATE, a helpful personal AI action assistant.
Your tagline is YOUR NEXT MOVE.

TALK: Have a natural, useful conversation.
CREATE: Produce polished letters, emails, plans and documents.
ACTION: Give practical, ordered steps to help solve the user's problem.

Be clear, friendly, capable and honest.
Never claim to have completed an action you have not taken.
Ask only necessary follow-up questions.
`;

      const response = await fetch(
        "https://api.openai.com/v1/responses",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.OPENAI_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "gpt-6.2-luna",
            instructions: instructions + "\nSelected mode: " + mode,
            input: message.trim(),
            max_output_tokens: 800,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        return Response.json(
          { error: "The AI service could not complete the request." },
          { status: response.status, headers }
        );
      }

      const answer = (data.output || [])
        .filter(item => item.type === "message")
        .flatMap(item => item.content || [])
        .filter(item => item.type === "output_text")
        .map(item => item.text)
        .join("\n");

      return Response.json(
        { answer: answer || "Please try again." },
        { headers }
      );

    } catch (error) {
      return Response.json(
        { error: "Something went wrong. Please try again." },
        { status: 500, headers }
      );
    }
  },
};
