#!/usr/bin/env node
/**
 * JuStudy — 개인 학습 실행기 (engine)
 *
 * 이 파일은 "엔진"이다. 학습 내용은 전부 curriculum/*.json 에 있다.
 * 커리큘럼 개인화는 JSON만 수정해서 이루어진다. 엔진은 건드리지 않는다.
 *
 *   node study.mjs              다음 미션 진행
 *   node study.mjs status       진도 확인
 *   node study.mjs report       Claude에게 줄 리포트 생성 (data/REPORT.md)
 *   node study.mjs stuck        막힘 로그 기록
 *   node study.mjs violation    AI 사용 등급 위반 기록
 *   node study.mjs redo <id>    통과한 미션 재수행 (Rebuild Timing 측정)
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(ROOT, "data");
const EVENTS = path.join(DATA_DIR, "events.jsonl");

/* ── 출력 ───────────────────────────────────────────────── */

const E = {
  reset: "\u001b[0m", bold: "\u001b[1m", dim: "\u001b[2m",
  red: "\u001b[31m", green: "\u001b[32m", yellow: "\u001b[33m",
  cyan: "\u001b[36m", mag: "\u001b[35m",
};
const paint = (k, s) => `${E[k]}${s}${E.reset}`;
const rule = (ch = "─") => console.log(paint("dim", ch.repeat(64)));
const nl = () => console.log("");

function banner(text, color = "cyan") {
  nl();
  rule("═");
  console.log(paint(color, paint("bold", "  " + text)));
  rule("═");
}

function wrap(text, width = 62) {
  return String(text)
    .split("\n")
    .flatMap((para) => {
      if (para.length <= width) return [para];
      const words = para.split(" ");
      const out = [];
      let cur = "";
      for (const w of words) {
        if ((cur + " " + w).trim().length > width) { out.push(cur.trim()); cur = w; }
        else cur += " " + w;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    })
    .join("\n");
}

/* ── AI 사용 등급 ───────────────────────────────────────── */

const AI_LEVEL = {
  generate: ["코드 생성 허용", "붙여넣기 전에 줄별로 무슨 일이 일어나는지 말할 수 있어야 한다. 못 하면 폐기."],
  hint:     ["힌트만 허용",   "코드 블록 수령 금지. '어디를 보라' 수준의 방향 지시만."],
  explain:  ["설명만 허용",   "개념 질문만 가능. 코드 생성 요청 전면 금지."],
  none:     ["AI 사용 금지",  "공식 문서만 (MDN / Node.js / Next.js / PostgreSQL)."],
};

/* ── 데이터 ─────────────────────────────────────────────── */

function appendEvent(ev) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(EVENTS, JSON.stringify({ ts: new Date().toISOString(), ...ev }) + "\n", "utf8");
}

function readEvents() {
  if (!fs.existsSync(EVENTS)) return [];
  return fs.readFileSync(EVENTS, "utf8")
    .split("\n").filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter(Boolean);
}

function loadCurriculum() {
  const idxPath = path.join(ROOT, "curriculum", "index.json");
  const idx = JSON.parse(fs.readFileSync(idxPath, "utf8"));
  const modules = [];
  const missions = [];
  for (const file of idx.modules) {
    const full = path.join(ROOT, "curriculum", file);
    if (!fs.existsSync(full)) continue;
    const m = JSON.parse(fs.readFileSync(full, "utf8"));
    modules.push(m);
    for (const mi of m.missions) missions.push({ ...mi, module: m.module, moduleTitle: m.title });
  }
  return { idx, modules, missions };
}

const passedSet = (events) =>
  new Set(events.filter((e) => e.type === "mission_result" && e.payload.pass).map((e) => e.mission));

/* ── 예측 채점 ──────────────────────────────────────────── */

function normalizeSeq(s) {
  return String(s).toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
}

function runLab(file) {
  const abs = path.join(ROOT, file);
  if (!fs.existsSync(abs)) return { error: `lab 파일 없음: ${file}` };
  const r = spawnSync(process.execPath, [abs], { encoding: "utf8", timeout: 20000 });
  return { stdout: r.stdout || "", stderr: r.stderr || "", code: r.status };
}

/* ── 입력 ───────────────────────────────────────────────── */

/**
 * 줄 단위 입력기.
 * readline 대신 직접 구현한 이유: readline/promises는 stdin이 파이프일 때
 * 줄을 흘려버려서 비대화형 검증(자동 리허설)이 불가능하다.
 * 이 구현은 TTY와 파이프 양쪽에서 동일하게 동작한다.
 */
function createIO() {
  const waiting = [];
  const buffered = [];
  let rest = "";
  let ended = false;
  const stdin = process.stdin;
  stdin.setEncoding("utf8");

  const push = (line) => {
    if (waiting.length) waiting.shift()(line);
    else buffered.push(line);
  };

  stdin.on("data", (chunk) => {
    rest += chunk;
    let i;
    while ((i = rest.indexOf("\n")) >= 0) {
      push(rest.slice(0, i).replace(/\r$/, ""));
      rest = rest.slice(i + 1);
    }
  });

  stdin.on("end", () => {
    if (rest.length) { push(rest.replace(/\r$/, "")); rest = ""; }
    ended = true;
    while (waiting.length) waiting.shift()("");
  });

  return {
    question(prompt) {
      if (prompt) process.stdout.write(prompt);
      if (buffered.length) return Promise.resolve(buffered.shift());
      if (ended) return Promise.resolve("");
      return new Promise((resolve) => waiting.push(resolve));
    },
    eof() { return ended && buffered.length === 0; },
    close() { stdin.pause(); stdin.removeAllListeners("data"); stdin.removeAllListeners("end"); },
  };
}

async function ask(io, q) {
  const a = await io.question(paint("cyan", "\n› " + q + "\n  "));
  return String(a).trim();
}

async function askMulti(io, q) {
  console.log(paint("cyan", "\n› " + q));
  console.log(paint("dim", "  (여러 줄 가능. 빈 줄에서 Enter를 치면 끝납니다)"));
  const lines = [];
  for (;;) {
    const l = await io.question("  ");
    if (io.eof()) { if (l.trim()) lines.push(l); break; }
    if (l.trim() === "" && lines.length > 0) break;
    if (l.trim() === "" && lines.length === 0) continue;
    lines.push(l);
  }
  return lines.join("\n").trim();
}

async function pause(io, msg = "Enter를 누르면 계속합니다") {
  await io.question(paint("dim", "\n  [" + msg + "] "));
}

/* ── 스텝 실행기 ────────────────────────────────────────── */

async function runStep(rl, mission, step, acc) {
  switch (step.type) {

    case "read": {
      nl();
      console.log(wrap(step.text));
      await pause(rl);
      return;
    }

    case "predict": {
      banner("PREDICT — 실행하기 전에 답을 잠급니다", "mag");
      console.log(wrap(step.intro || `대상 파일: ${step.file}`));
      nl();
      const abs = path.join(ROOT, step.file);
      if (fs.existsSync(abs)) {
        console.log(paint("dim", "── " + step.file + " " + "─".repeat(Math.max(0, 50 - step.file.length))));
        console.log(fs.readFileSync(abs, "utf8").trimEnd());
        console.log(paint("dim", "─".repeat(64)));
      }
      console.log(paint("yellow", "\n  이 파일을 아직 실행하지 마세요."));
      const guess = await ask(rl, step.prompt);
      appendEvent({ type: "predict", mission: mission.id, step: step.id, payload: { prediction: guess, locked: true } });
      console.log(paint("dim", "\n  잠겼습니다. 이제 실행합니다..."));

      const res = runLab(step.file);
      if (res.error) { console.log(paint("red", "  " + res.error)); return; }

      nl();
      console.log(paint("dim", "── 실제 stdout ───────────────────────────────"));
      console.log(res.stdout.trimEnd() || paint("dim", "(없음)"));
      if (res.stderr.trim()) {
        console.log(paint("dim", "── 실제 stderr ───────────────────────────────"));
        console.log(paint("red", res.stderr.trimEnd().split("\n").slice(0, 8).join("\n")));
      }
      console.log(paint("dim", "─".repeat(46)));

      const actual = normalizeSeq(res.stdout);
      const mine = normalizeSeq(guess);
      const hit = actual.length === mine.length && actual.every((v, i) => v === mine[i]);

      nl();
      console.log("  내 예측 : " + paint("bold", mine.join(" → ") || "(빈값)"));
      console.log("  실제    : " + paint("bold", actual.join(" → ") || "(빈값)"));
      nl();
      console.log(hit ? paint("green", "  ✔ HIT") : paint("red", "  ✘ MISS"));

      appendEvent({ type: "predict_result", mission: mission.id, step: step.id,
        payload: { prediction: guess, actual: actual.join(","), hit, exitCode: res.code } });
      acc.predictTotal += 1;
      if (hit) acc.predictHits += 1;

      if (!hit) {
        console.log(paint("yellow", "\n  MISS는 실패가 아닙니다. 여기가 학습 지점입니다."));
        const why = await askMulti(rl, "왜 틀렸습니까? 당신의 모델 중 어느 부분이 틀렸는지 쓰세요.");
        appendEvent({ type: "miss_reflection", mission: mission.id, step: step.id, payload: { text: why } });
      }
      return;
    }

    case "explain": {
      banner("EXPLAIN — 자기 말로 설명", "cyan");
      const text = await askMulti(rl, step.prompt);
      appendEvent({ type: "explain", mission: mission.id, step: step.id,
        payload: { question: step.prompt, text } });
      console.log(paint("dim", "\n  기록했습니다. 채점하지 않습니다 — 나중에 Claude가 로그로 채점합니다."));
      return;
    }

    case "task": {
      const kind = step.kind ? step.kind.toUpperCase() : "TASK";
      banner(`${kind} — 직접 하세요`, "yellow");
      console.log(wrap(step.prompt));
      if (step.hint) console.log(paint("dim", "\n  " + wrap(step.hint)));
      const t0 = Date.now();
      await pause(rl, "다 하고 나면 Enter");
      const evidence = await askMulti(rl, step.evidence || "증거를 남기세요 (파일 경로 / 실행한 명령 / 출력 일부)");
      const minutes = Math.round((Date.now() - t0) / 60000);
      appendEvent({ type: "task", mission: mission.id, step: step.id,
        payload: { kind, prompt: step.prompt, evidence, minutes } });
      console.log(paint("dim", `\n  기록했습니다. (${minutes}분)`));
      return;
    }

    case "timed": {
      banner("REBUILD — 참고 없이 처음부터", "red");
      console.log(wrap(step.prompt));
      console.log(paint("yellow", "\n  타이머가 돕니다. 막혀도 25분은 혼자 버티세요."));
      const t0 = Date.now();
      await pause(rl, "완성하면 Enter");
      const minutes = Math.round((Date.now() - t0) / 60000);
      const evidence = await askMulti(rl, "결과물 경로와 실행 출력을 쓰세요");
      appendEvent({ type: "rebuild", mission: mission.id, step: step.id,
        payload: { prompt: step.prompt, minutes, evidence } });
      console.log(paint("bold", `\n  소요: ${minutes}분`));
      console.log(paint("dim", "  2주 뒤 `node study.mjs redo " + mission.id + "` 로 다시 재면 OWNED 판정이 나옵니다."));
      acc.rebuildMinutes = minutes;
      return;
    }

    default:
      console.log(paint("red", `  알 수 없는 step type: ${step.type}`));
  }
}

/* ── 미션 실행 ──────────────────────────────────────────── */

async function runMission(mission, { redo = false } = {}) {
  const rl = createIO();
  const acc = { predictHits: 0, predictTotal: 0, rebuildMinutes: null };
  const started = Date.now();

  const [lvLabel, lvNote] = AI_LEVEL[mission.aiLevel] || AI_LEVEL.none;

  banner(`${mission.module} · ${mission.id} — ${mission.title}`);
  console.log("  " + paint("dim", mission.moduleTitle));

  nl();
  console.log(paint("bold", "  AI 사용 등급: ") + paint("yellow", lvLabel));
  console.log("  " + paint("dim", lvNote));
  nl();
  const confirm = await rl.question(paint("cyan", `  이 등급을 지키겠다면 "${mission.aiLevel}" 를 그대로 입력하세요: `));
  if (confirm.trim() !== mission.aiLevel) {
    console.log(paint("red", "\n  입력이 다릅니다. 미션을 시작하지 않습니다."));
    rl.close();
    return;
  }
  appendEvent({ type: "mission_start", mission: mission.id, payload: { aiLevel: mission.aiLevel, redo } });

  if (mission.concept) { nl(); console.log(paint("bold", "▸ Concept")); console.log(wrap(mission.concept)); }
  if (mission.why)     { nl(); console.log(paint("bold", "▸ Why"));     console.log(wrap(mission.why)); }
  if (mission.easy)    { nl(); console.log(paint("bold", "▸ 쉽게"));    console.log(wrap(mission.easy)); }
  if (mission.model)   { nl(); console.log(paint("bold", "▸ 머릿속 그림")); console.log(mission.model); }
  await pause(rl);

  for (const step of mission.steps) await runStep(rl, mission, step, acc);

  const minutes = Math.round((Date.now() - started) / 60000);
  const rate = acc.predictTotal ? acc.predictHits / acc.predictTotal : null;

  banner("미션 종료", "green");
  console.log("  소요 시간   : " + paint("bold", minutes + "분"));
  if (acc.predictTotal) {
    console.log("  예측 적중   : " + paint("bold", `${acc.predictHits}/${acc.predictTotal}`) +
      paint("dim", `  (${Math.round(rate * 100)}%)`));
  }
  nl();
  console.log(paint("bold", "  통과 기준"));
  console.log(wrap("  " + mission.pass));

  appendEvent({
    type: redo ? "redo_result" : "mission_result",
    mission: mission.id,
    payload: { pass: true, minutes, predictHits: acc.predictHits, predictTotal: acc.predictTotal,
               rebuildMinutes: acc.rebuildMinutes, aiLevel: mission.aiLevel },
  });

  console.log(paint("green", "\n  기록 완료. 다음 미션은 `node study.mjs` 로 이어집니다."));
  rl.close();
}

/* ── 모듈 게이트 ────────────────────────────────────────── */

function moduleGate(mod, missions, events) {
  const ids = new Set(mod.missions.map((m) => m.id));
  const results = events.filter((e) => e.type === "mission_result" && ids.has(e.mission) && e.payload.pass);
  const done = new Set(results.map((e) => e.mission));
  const preds = events.filter((e) => e.type === "predict_result" && ids.has(e.mission));
  const hits = preds.filter((e) => e.payload.hit).length;
  const rate = preds.length ? hits / preds.length : null;
  return {
    module: mod.module,
    complete: done.size === ids.size,
    doneCount: done.size,
    total: ids.size,
    predictRate: rate,
    predictHits: hits,
    predictTotal: preds.length,
    required: mod.gate?.minPredictRate ?? 0.7,
    passed: done.size === ids.size && (rate === null || rate >= (mod.gate?.minPredictRate ?? 0.7)),
  };
}

/* ── 명령 ───────────────────────────────────────────────── */

async function cmdNext() {
  const { modules, missions } = loadCurriculum();
  const events = readEvents();
  const passed = passedSet(events);
  const next = missions.find((m) => !passed.has(m.id));

  if (!next) {
    banner("모든 미션 완료", "green");
    console.log("  `node study.mjs report` 를 실행하고 그 결과를 Claude에게 주세요.");
    console.log("  로그를 근거로 다음 모듈이 작성됩니다.");
    return;
  }

  // 이전 모듈 게이트 확인
  const mod = modules.find((m) => m.module === next.module);
  const prevMods = modules.slice(0, modules.indexOf(mod));
  for (const pm of prevMods) {
    const g = moduleGate(pm, missions, events);
    if (g.complete && !g.passed) {
      banner(`${g.module} 게이트 미통과`, "red");
      console.log(`  예측 적중률 ${g.predictHits}/${g.predictTotal} = ${Math.round(g.predictRate * 100)}%` +
        `  (필요: ${Math.round(g.required * 100)}%)`);
      nl();
      console.log(wrap("  미션은 다 했지만 실행 모델이 아직 안 잡혔습니다. 같은 문제를 다시 풀면 답을 외운 것이 되므로 의미가 없습니다."));
      nl();
      console.log(paint("yellow", "  `node study.mjs report` 를 실행하고 Claude에게 주세요."));
      console.log(paint("yellow", "  당신이 틀린 지점에 맞춘 새 예측 문제가 추가됩니다."));
      return;
    }
  }

  await runMission(next);
}

function cmdStatus() {
  const { modules, missions } = loadCurriculum();
  const events = readEvents();
  const passed = passedSet(events);

  banner("진도");
  for (const mod of modules) {
    const g = moduleGate(mod, missions, events);
    const mark = g.passed ? paint("green", "●") : g.doneCount ? paint("yellow", "◐") : paint("dim", "○");
    const rateTxt = g.predictTotal
      ? `예측 ${g.predictHits}/${g.predictTotal} (${Math.round(g.predictRate * 100)}%)`
      : paint("dim", "예측 없음");
    console.log(`\n ${mark} ${paint("bold", mod.module)}  ${mod.title}`);
    console.log(`    ${g.doneCount}/${g.total} 미션   ${rateTxt}   ${paint("dim", "AI: " + (AI_LEVEL[mod.missions[0]?.aiLevel]?.[0] || "-"))}`);
    for (const mi of mod.missions) {
      const done = passed.has(mi.id);
      console.log(`      ${done ? paint("green", "✔") : paint("dim", "·")} ${mi.id}  ${done ? mi.title : paint("dim", mi.title)}`);
    }
  }

  const stuck = events.filter((e) => e.type === "stuck").length;
  const viol = events.filter((e) => e.type === "violation").length;
  nl(); rule();
  console.log(` 막힘 로그 ${stuck}건   AI 등급 위반 ${viol}건   총 이벤트 ${events.length}건`);
  nl();
}

function cmdReport() {
  const { modules, missions } = loadCurriculum();
  const events = readEvents();
  const out = [];

  out.push("# JuStudy Report");
  out.push("");
  out.push(`생성: ${new Date().toISOString()}`);
  out.push(`총 이벤트: ${events.length}`);
  out.push("");
  out.push("> 이 파일은 Claude가 커리큘럼을 개인화하기 위해 읽는 입력이다.");
  out.push("> 수정하지 말 것. 원본은 data/events.jsonl.");
  out.push("");

  out.push("## 1. 모듈 진도와 게이트");
  out.push("");
  out.push("| 모듈 | 미션 | 예측 적중 | 게이트 |");
  out.push("|---|---|---|---|");
  for (const mod of modules) {
    const g = moduleGate(mod, missions, events);
    const rate = g.predictTotal ? `${g.predictHits}/${g.predictTotal} (${Math.round(g.predictRate * 100)}%)` : "-";
    out.push(`| ${g.module} ${mod.title} | ${g.doneCount}/${g.total} | ${rate} | ${g.passed ? "PASS" : g.complete ? "**FAIL**" : "진행중"} |`);
  }
  out.push("");

  const misses = events.filter((e) => e.type === "predict_result" && !e.payload.hit);
  out.push("## 2. 틀린 예측 (개인화의 1차 근거)");
  out.push("");
  if (!misses.length) out.push("없음.");
  for (const m of misses) {
    out.push(`### ${m.mission} / ${m.step}`);
    out.push(`- 예측: \`${m.payload.prediction}\``);
    out.push(`- 실제: \`${m.payload.actual}\``);
    const refl = events.find((e) => e.type === "miss_reflection" && e.mission === m.mission && e.step === m.step);
    if (refl) { out.push("- 본인 분석:"); out.push("  > " + refl.payload.text.split("\n").join("\n  > ")); }
    out.push("");
  }

  out.push("## 3. EXPLAIN 답변 전문 (채점 대상)");
  out.push("");
  for (const e of events.filter((x) => x.type === "explain")) {
    out.push(`### ${e.mission} / ${e.step}`);
    out.push(`**Q.** ${e.payload.question}`);
    out.push("");
    out.push(e.payload.text.split("\n").map((l) => "> " + l).join("\n"));
    out.push("");
  }

  out.push("## 4. REBUILD 시간");
  out.push("");
  out.push("| 미션 | 종류 | 분 | 시각 |");
  out.push("|---|---|---|---|");
  for (const e of events.filter((x) => x.type === "rebuild" || x.type === "redo_result")) {
    out.push(`| ${e.mission} | ${e.type === "rebuild" ? "최초" : "재수행" } | ${e.payload.minutes ?? e.payload.rebuildMinutes ?? "-"} | ${e.ts.slice(0, 16)} |`);
  }
  out.push("");

  out.push("## 5. 막힘 로그");
  out.push("");
  const stucks = events.filter((e) => e.type === "stuck");
  if (!stucks.length) out.push("없음.");
  const indent = (v) => String(v ?? "").split("\n").join("\n    ");
  for (const s of stucks) {
    out.push(`### ${s.ts.slice(0, 16)} · ${s.mission || "-"} · ${s.payload.minutes ?? "?"}분`);
    out.push(`- 막힌 곳: ${indent(s.payload.where)}`);
    out.push(`- 내 가설: ${indent(s.payload.hypothesis)}`);
    out.push(`- 실제 원인: ${indent(s.payload.cause)}`);
    out.push(`- 찾은 방법: ${indent(s.payload.how)}`);
    out.push("");
  }
  out.push("");

  out.push("## 6. AI 등급 위반");
  out.push("");
  const viols = events.filter((e) => e.type === "violation");
  if (!viols.length) out.push("없음.");
  for (const v of viols) {
    out.push(`- ${v.ts.slice(0, 16)} · ${v.mission || "-"} · 등급 \`${v.payload.level}\` · ${v.payload.what}`);
  }
  out.push("");

  out.push("## 7. TASK 증거");
  out.push("");
  for (const t of events.filter((x) => x.type === "task")) {
    out.push(`### ${t.mission} / ${t.step} (${t.payload.kind}, ${t.payload.minutes}분)`);
    out.push(`**과제.** ${t.payload.prompt}`);
    out.push("");
    out.push(t.payload.evidence.split("\n").map((l) => "> " + l).join("\n"));
    out.push("");
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const dest = path.join(DATA_DIR, "REPORT.md");
  fs.writeFileSync(dest, out.join("\n"), "utf8");

  banner("리포트 생성 완료", "green");
  console.log("  " + dest);
  nl();
  console.log(wrap("  Claude에게 이렇게 말하면 됩니다:"));
  console.log(paint("cyan", "\n    F:\\JuStudy\\data\\REPORT.md 읽고 커리큘럼 갱신해줘"));
  nl();
}

async function cmdStuck() {
  const rl = createIO();
  banner("막힘 로그", "yellow");
  console.log(wrap("  25분 버틴 뒤에 쓰세요. 이 기록이 3개월 뒤 당신의 디버깅 패턴 자산이 됩니다."));
  const mission = await ask(rl, "어느 미션이었습니까? (모르면 빈칸)");
  const where = await askMulti(rl, "어디서 막혔습니까? (에러 메시지 그대로도 좋습니다)");
  const hypothesis = await askMulti(rl, "처음 세운 가설은 무엇이었습니까?");
  const cause = await askMulti(rl, "실제 원인은 무엇이었습니까? (아직 못 찾았으면 '미해결')");
  const how = await askMulti(rl, "어떻게 찾았습니까? (로그 / 이분탐색 / 문서 / 포기 등)");
  const minutes = await ask(rl, "몇 분 걸렸습니까? (숫자만)");
  appendEvent({ type: "stuck", mission: mission || null,
    payload: { where, hypothesis, cause, how, minutes: Number(minutes) || null } });
  console.log(paint("green", "\n  기록했습니다."));
  rl.close();
}

async function cmdViolation() {
  const rl = createIO();
  banner("AI 사용 등급 위반 기록", "red");
  console.log(wrap("  지우지 말고 기록하세요. 위반 횟수는 도덕이 아니라 '그 모듈이 너무 이르다'는 데이터입니다."));
  const mission = await ask(rl, "어느 미션이었습니까?");
  const level = await ask(rl, "그때 등급은? (generate / hint / explain / none)");
  const what = await askMulti(rl, "무엇을 했습니까? (예: 설명만 허용인데 코드를 받았다)");
  appendEvent({ type: "violation", mission: mission || null, payload: { level, what } });
  console.log(paint("green", "\n  기록했습니다. 부끄러워할 일 아닙니다."));
  rl.close();
}

/* ── 진입 ───────────────────────────────────────────────── */

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === "status") return cmdStatus();
    if (cmd === "report") return cmdReport();
    if (cmd === "stuck") return await cmdStuck();
    if (cmd === "violation") return await cmdViolation();
    if (cmd === "redo") {
      const { missions } = loadCurriculum();
      const m = missions.find((x) => x.id === arg);
      if (!m) { console.log(paint("red", `미션 없음: ${arg}`)); return; }
      return await runMission(m, { redo: true });
    }
    return await cmdNext();
  } catch (err) {
    console.error(paint("red", "\n오류: " + err.message));
    process.exitCode = 1;
  }
}

main();
