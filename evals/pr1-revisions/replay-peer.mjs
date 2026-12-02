import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function entries(file) {
  const db = new DatabaseSync(file,{readOnly:true});
  try {
    return db.prepare("SELECT record FROM entries ORDER BY id").all()
      .flatMap(row => JSON.parse(row.record).model ?? []);
  } finally { db.close(); }
}
export const toolTurns = messages => messages.filter(m => m.role === "assistant")
  .map(m => m.content.filter(p => p.type === "toolCall").map(({name,arguments:args}) => ({name,arguments:args})));
export const toolResults = messages => messages.filter(m => m.role === "toolResult");

// No provider or credentials. The peer returns only the pre-recorded calls;
// all source reads, validation and feedback come from the build under test.
export async function withRecordedPeer({state,agentDir,calls}, run) {
  let turn = 0, promptDigest, extraTurn = false;
  const server = createServer(async (req,res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks).toString());
    if (!turn) promptDigest = createHash("sha256").update(JSON.stringify([
      request.messages.filter(m => ["system","developer"].includes(m.role)), request.tools
    ])).digest("hex");
    const scripted = calls[turn++];
    if (!scripted) {
      extraTurn = true;
      res.writeHead(400).end("No recorded assistant turn follows this tool response");
      return;
    }
    const event = (delta,finish_reason) => `data: ${JSON.stringify({id:"replay",model:"scripted",
      object:"chat.completion.chunk",created:1,choices:[{index:0,delta,finish_reason}]})}\n\n`;
    const tool_calls = scripted.map((call,index) => ({index,id:`t${turn}-${index}`,type:"function",
      function:{name:call.name,arguments:JSON.stringify(call.arguments)}}));
    res.writeHead(200,{"content-type":"text/event-stream"}).end(
      event({role:"assistant",tool_calls},null) + event({},"tool_calls") + "data: [DONE]\n\n");
  });
  server.listen(0,"127.0.0.1"); await once(server,"listening");
  try {
    assert.equal(process.env.PI_CODING_AGENT_DIR,agentDir);
    mkdirSync(join(state,".pi"),{recursive:true});
    writeFileSync(join(state,".pi/settings.json"),JSON.stringify({defaultProvider:"proof",defaultModel:"scripted"}));
    writeFileSync(join(agentDir,"models.json"),JSON.stringify({providers:{proof:{api:"openai-completions",
      baseUrl:`http://127.0.0.1:${server.address().port}/v1`,apiKey:"localhost-test",
      models:[{id:"scripted",name:"scripted",reasoning:false,input:["text"],contextWindow:128000,maxTokens:8192}]}}}));
    const result = await run();
    return {...result,extraTurn,promptDigest};
  } finally { server.close(); await once(server,"close"); }
}

export async function replaySkill(options) {
  const {scope,tree,state,piSkillCheck} = options;
  return withRecordedPeer(options, async () => {
    const check = await piSkillCheck(state,scope,true);
    const inspection = await check.inspect(tree,{repo:"offline-proof"});
    const dir = join(state,"investigations");
    const files = readdirSync(dir).filter(p => p.endsWith(".sqlite")); assert.equal(files.length,1);
    const messages = entries(join(dir,files[0]));
    return {inspection,responses:toolResults(messages),calls:toolTurns(messages)};
  });
}
