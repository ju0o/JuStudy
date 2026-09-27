import http from "node:http";

const runs = [];

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => resolve(raw));
  });
}

const server = http.createServer(async (req, res) => {
  if (req.url === "/runs" && req.method === "POST") {
    const raw = await readBody(req);

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "INVALID_JSON" }));
      return;
    }

    // 주의: Content-Type을 검사하지 않는다. 필드 검증도 하지 않는다.
    runs.push(parsed);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(parsed));
    return;
  }

  res.writeHead(404);
  res.end();
});

server.listen(0, async () => {
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/runs`;

  const calls = [
    { body: '{"agent":"goose"}', headers: { "Content-Type": "application/json" } },
    { body: '{"agent":"goose"}', headers: {} },
    { body: '{"agent":', headers: { "Content-Type": "application/json" } },
  ];

  for (const call of calls) {
    const res = await fetch(url, { method: "POST", headers: call.headers, body: call.body });
    console.log(res.status);
  }

  console.error(`저장된 레코드 수 = ${runs.length}`);
  server.close();
});
