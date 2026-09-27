import http from "node:http";

const runs = [];

const server = http.createServer((req, res) => {
  if (req.url === "/runs" && req.method === "GET") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(runs));
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "NOT_FOUND" }));
});

server.listen(0, async () => {
  const { port } = server.address();
  const calls = [
    ["GET", "/runs"],
    ["POST", "/runs"],
    ["GET", "/nope"],
  ];

  for (const [method, pathname] of calls) {
    const res = await fetch(`http://127.0.0.1:${port}${pathname}`, { method });
    console.log(res.status);
  }

  server.close();
});
