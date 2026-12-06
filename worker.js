
const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#101010">
<title>CROWNSTATE — Your Next Move</title>
<style>
*{box-sizing:border-box}
body{
  margin:0;
  min-height:100vh;
  color:#eee9df;
  background:
    radial-gradient(ellipse at 75% 15%,#453622 0%,transparent 35%),
    linear-gradient(145deg,#08090b,#191817 55%,#090909);
  font-family:Arial,Helvetica,sans-serif;
}
main{max-width:760px;margin:auto;padding:25px 20px 50px}
header{
  display:flex;justify-content:space-between;
  align-items:center;border-bottom:1px solid #55452d;
  padding:12px 0 20px;gap:12px
}
.logo{color:#d6b46c;font-size:24px;letter-spacing:4px;font-weight:700}
.tag{font-size:10px;letter-spacing:2px;color:#c4a66a}
.hero{padding:55px 0 25px}
.hero small{color:#c5a66a;letter-spacing:4px}
h1{font-size:clamp(34px,8vw,55px);margin:15px 0 10px;font-weight:400}
.hero p{color:#aaa49a;line-height:1.6}
.modes{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:25px 0}
.mode{
  background:#1b1a18;border:1px solid #55452d;
  color:#cbb27e;padding:17px 8px;border-radius:10px;
  font-size:14px;letter-spacing:2px;cursor:pointer
}
.mode.active{background:#3a3021;border-color:#d4b46e;color:#fff}
.panel{
  background:rgba(23,22,20,.94);border:1px solid #5a4930;
  border-radius:14px;padding:20px;margin-top:18px
}
label{display:block;color:#c9ad72;font-size:12px;
  letter-spacing:1px;margin:12px 0 8px}
input,textarea{
  width:100%;background:#101010;color:#eee9df;
  border:1px solid #494139;border-radius:8px;
  padding:14px;font-size:16px;outline:none
}
input:focus,textarea:focus{border-color:#c9a65f}
textarea{min-height:120px;resize:vertical}
button:disabled{opacity:.5;cursor:wait}
.send{
  width:100%;margin-top:14px;padding:15px;
  background:linear-gradient(110deg,#a98442,#e0c27d);
  color:#17130d;border:0;border-radius:8px;
  font-weight:bold;letter-spacing:2px;font-size:14px;
  cursor:pointer
}
#status{color:#bda574;font-size:13px;margin-top:12px}
#conversation{margin-top:20px;display:grid;gap:12px}
.bubble{padding:15px;border-radius:10px;line-height:1.6;
  white-space:pre-wrap;overflow-wrap:anywhere}
.user{background:#30291e;border:1px solid #5b4930}
.assistant{background:#191919;border:1px solid #37322a}
.footer{text-align:center;color:#77716a;font-size:10px;
  letter-spacing:2px;margin-top:40px}
@media(max-width:420px){
  main{padding:18px 14px 35px}
  .logo{font-size:20px}
  .tag{font-size:8px}
}
</style>
</head>
<body>
<main>
<header>
  <div class="logo">CROWNSTATE</div>
  <div class="tag">YOUR NEXT MOVE.</div>
</header>

<section class="hero">
  <small>YOUR PERSONAL AI ASSISTANT</small>
  <h1>Good evening.</h1>
  <p>Whatever is on your mind, bring it here.
  Let's work out your next move.</p>
</section>

<div class="modes">
  <button class="mode active" data-mode="TALK">TALK</button>
  <button class="mode" data-mode="CREATE">CREATE</button>
  <button class="mode" data-mode="ACTION">ACTION</button>
</div>

<section class="panel">
  <label for="token">PRIVATE TEST ACCESS PASSWORD</label>
  <input id="token" type="password"
    placeholder="Enter your private access password"
    autocomplete="off">

  <label for="message">WHAT CAN WE HELP YOU WITH?</label>
  <textarea id="message"
    placeholder="Tell us what you need help with..."></textarea>

  <button class="send" id="send">SEND YOUR REQUEST</button>
  <div id="status">Ready when you are.</div>
</section>

<section id="conversation" aria-live="polite"></section>

<div class="footer">PRIVATE. POWERFUL. PRACTICAL.</div>
</main>

<script>
(function(){
  var mode = "TALK";
  var modes = document.querySelectorAll(".mode");
  var send = document.getElementById("send");
  var message = document.getElementById("message");
  var token = document.getElementById("token");
  var status = document.getElementById("status");
  var conversation = document.getElementById("conversation");

  modes.forEach(function(button){
    button.addEventListener("click",function(){
      mode = button.dataset.mode;
      modes.forEach(function(item){
        item.classList.toggle("active",item === button);
      });
    });
  });

  function addBubble(text,kind){
    var bubble = document.createElement("div");
    bubble.className = "bubble " + kind;
    bubble.textContent = text;
    conversation.appendChild(bubble);
  }

  send.addEventListener("click",async function(){
    var question = message.value.trim();
    var password = token.value;

    if(!password){
      status.textContent = "Please enter your private access password.";
      token.focus();
      return;
    }

    if(!question){
      status.textContent = "Please enter a message first.";
      message.focus();
      return;
    }

    send.disabled = true;
    status.textContent = "CROWNSTATE is thinking...";
    addBubble(question,"user");
    message.value = "";

    try{
      var response = await fetch("/api/chat",{
        method:"POST",
        headers:{
          "Content-Type":"application/json",
          "Authorization":"Bearer " + password
        },
        body:JSON.stringify({
          message:question,
          mode:mode
        })
      });

      var data = await response.json();

      if(!response.ok){
        throw new Error(data.error || "Request failed.");
      }

      addBubble(data.answer,"assistant");
      status.textContent = "CROWNSTATE is ready for your next move.";

    }catch(error){
      addBubble("Sorry, we couldn't complete that request: " +
        error.message,"assistant");
      status.textContent = "Please check your connection and try again.";
    }finally{
      send.disabled = false;
    }
  });

  message.addEventListener("keydown",function(event){
    if(event.key === "Enter" && !event.shiftKey){
      event.preventDefault();
      send.click();
    }
  });
})();
</script>
</body>
</html>`;

function reply(data,status=200){
  return new Response(JSON.stringify(data),{
    status:status,
    headers:{"Content-Type":"application/json"}
  });
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);

    if(request.method==="GET" && url.pathname==="/"){
      return new Response(HTML,{
        headers:{
          "Content-Type":"text/html;charset=UTF-8",
          "Cache-Control":"no-store"
        }
      });
    }

    if(request.method==="GET" && url.pathname==="/health"){
      return reply({service:"CROWNSTATE",status:"online"});
    }

    if(request.method==="OPTIONS"){
      return new Response(null,{status:204});
    }

    if(request.method!=="POST" || url.pathname!=="/api/chat"){
      return reply({error:"Not found"},404);
    }

    if(!env.OPENAI_API_KEY || !env.CROWNSTATE_ACCESS_TOKEN){
      return reply({error:"Service is not configured"},503);
    }

    const suppliedToken=request.headers.get("Authorization");

    if(suppliedToken!=="Bearer "+env.CROWNSTATE_ACCESS_TOKEN){
      return reply({error:"Unauthorised. Check your access password."},401);
    }

    let body;
    try{
      body=await request.json();
    }catch{
      return reply({error:"Invalid request"},400);
    }

    const message=body.message;
    const allowedModes=["TALK","CREATE","ACTION"];
    const mode=allowedModes.includes(body.mode)?body.mode:"TALK";

    if(typeof message!=="string" || !message.trim()){
      return reply({error:"Please enter a message."},400);
    }

    if(message.length>4000){
      return reply({error:"Message is too long."},400);
    }

    const instructions=`
You are CROWNSTATE, a premium personal AI action assistant.
Your tagline is YOUR NEXT MOVE.

Help people make progress with everyday tasks and problems.
Be useful, clear, friendly and practical.
Use British English where appropriate.
Never claim to have taken actions you have not taken.

TALK: Have a natural, helpful conversation.
CREATE: Produce polished finished drafts, letters, emails and plans.
ACTION: Give clear, realistic steps to move the user's problem forward.

Keep answers easy to understand.
The selected mode is ${mode}.
`;

    try{
      const response=await fetch(
        "https://api.openai.com/v1/responses",
        {
          method:"POST",
          headers:{
            "Authorization":"Bearer "+env.OPENAI_API_KEY,
            "Content-Type":"application/json"
          },
          body:JSON.stringify({
            model:"gpt-6-luna",
            instructions:instructions,
            input:message.trim(),
            max_output_tokens:700
          })
        }
      );

      const result=await response.json();

      if(!response.ok){
        return reply({
          error:"The AI service returned an error. Check your API access and model availability."
        },502);
      }

      const answer=(result.output||[])
        .filter(item=>item.type==="message")
        .flatMap(item=>item.content||[])
        .filter(item=>item.type==="output_text")
        .map(item=>item.text)
        .join("\n")
        .trim();

      if(!answer){
        return reply({error:"No answer was returned."},502);
      }

      return reply({answer:answer});

    }catch(error){
      return reply({error:"Something went wrong. Please try again."},500);
    }
  }
};
