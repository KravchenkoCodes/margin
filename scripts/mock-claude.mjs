// Local stand-in for the Claude Messages API (streaming), for testing card generation without a key or cost.
// Usage: node scripts/mock-claude.mjs [port]   then run the app with VITE_ANTHROPIC_BASE_URL=http://localhost:8787
import http from "node:http";

export const SAMPLE_DECK = {
  deck: "Mock lecture",
  cards: [
    {
      title: "Ohm's law",
      topic: "DC circuits",
      vars: [{ name: "R", expr: "randint(2,20)*10" }, { name: "I", expr: "randint(1,9)/10" }],
      constraints: [],
      variants: [
        { question: "A $ {{R}}\\,\\Omega$ resistor carries $ {{I}}\\,\\text{A}$. Find the voltage.", answer: "$V = {{R*I}}\\,\\text{V}$", solution: "$V = IR$." },
        { question: "A $ {{R*I}}\\,\\text{V}$ source drives a $ {{R}}\\,\\Omega$ resistor. Find the current.", answer: "$I = {{I}}\\,\\text{A}$", solution: "$I = V/R$." },
      ],
    },
    {
      title: "Broken on purpose",
      topic: "Test",
      vars: [{ name: "a", expr: "randint(1," }],
      constraints: [],
      variants: [{ question: "q", answer: "a", solution: "" }],
    },
  ],
};

function sse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);
}

/** Starts the mock. `mode` picks the reply: "ok" | "refusal" | "max_tokens" | "401". Records each request body. */
export function startMock(port = 8787, mode = "ok") {
  const requests = [];
  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    if (req.method === "OPTIONS") return res.end();
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body || "{}") });
      if (server.mode === "401") {
        res.writeHead(401, { "content-type": "application/json" });
        return res.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }));
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      const text = JSON.stringify(SAMPLE_DECK);
      const cut = server.mode === "max_tokens" ? text.slice(0, 120) : text;
      sse(res, "message_start", {
        message: { id: "msg_mock", type: "message", role: "assistant", model: "mock", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } },
      });
      if (server.mode !== "refusal") {
        sse(res, "content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        for (let i = 0; i < cut.length; i += 200) {
          sse(res, "content_block_delta", { index: 0, delta: { type: "text_delta", text: cut.slice(i, i + 200) } });
          await new Promise((r) => setTimeout(r, server.delay ?? 0));
        }
        sse(res, "content_block_stop", { index: 0 });
      }
      const stop = server.mode === "ok" ? "end_turn" : server.mode;
      sse(res, "message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 100 } });
      sse(res, "message_stop", {});
      res.end();
    });
  });
  server.mode = mode;
  server.requests = requests;
  return new Promise((r) => server.listen(port, () => r(server)));
}

if (process.argv[1]?.endsWith("mock-claude.mjs")) {
  const s = await startMock(Number(process.argv[2] ?? 8787));
  s.delay = 60; // visible streaming progress in the UI
  console.log(`mock Claude API on http://localhost:${s.address().port}`);
}
