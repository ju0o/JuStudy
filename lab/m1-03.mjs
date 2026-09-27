import http from "node:http";
import crypto from "node:crypto";

// 서버가 가진 전부: 쪽지번호 → 사용자
const sessions = new Map();

const server = http.createServer((req, res) => {
  if (req.url === "/login" && req.method === "POST") {
    const sid = crypto.randomBytes(8).toString("hex");
    sessions.set(sid, { name: "ju0o" });
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Set-Cookie": `sid=${sid}; HttpOnly; Path=/; SameSite=Lax`,
    });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (req.url === "/me" && req.method === "GET") {
    const cookie = req.headers.cookie || "";
    const sid = cookie.split(";").map((c) => c.trim()).find((c) => c.startsWith("sid="))?.slice(4);
    const user = sid ? sessions.get(sid) : undefined;

    if (!user) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "UNAUTHENTICATED" }));
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(user));
    return;
  }

  res.writeHead(404);
  res.end();
});

server.listen(0, async () => {
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  // 1) 로그인
  const login = await fetch(`${base}/login`, { method: "POST" });
  console.log(login.status);
  const setCookie = login.headers.get("set-cookie");
  console.error(`Set-Cookie 원문: ${setCookie}`);

  // 브라우저가 자동으로 하는 일을 손으로 한다
  const cookie = setCookie.split(";")[0];

  // 2) 쪽지 들고 다시 방문
  const withCookie = await fetch(`${base}/me`, { headers: { cookie } });
  console.log(withCookie.status);

  // 3) 쪽지 없이 방문
  const without = await fetch(`${base}/me`);
  console.log(without.status);

  server.close();
});
