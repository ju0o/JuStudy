# JuStudy

ju0o 전용 학습 실행기. Phase 1 — Foundation Gap Repair.

## 실행

```powershell
cd F:\JuStudy
node study.mjs
```

또는 `study.cmd` 를 더블클릭.

| 명령 | 하는 일 |
|---|---|
| `node study.mjs` | 다음 미션 진행 (기본) |
| `node study.mjs status` | 진도와 예측 적중률 |
| `node study.mjs report` | `data/REPORT.md` 생성 → Claude에게 줄 입력 |
| `node study.mjs stuck` | 막힘 로그 기록 (25분 버틴 뒤에 쓸 것) |
| `node study.mjs violation` | AI 사용 등급 위반 기록 (숨기지 말 것) |
| `node study.mjs redo m0-04` | REBUILD 미션 재수행 — 시간 비교로 OWNED 판정 |

한글이 깨지면 `chcp 65001` 한 번 실행.

## 이 프로그램이 지키는 규칙

**1. 예측은 실행 전에 잠긴다.**
답을 적으면 즉시 기록되고, 그 다음에 프로그램이 직접 코드를 실행해 결과를 대조합니다.
나중에 "아 나 이거 알았는데"가 불가능합니다. 이게 이 프로그램의 존재 이유입니다.

**2. 틀려도 미션은 통과한다. 대신 모듈 게이트에서 막힌다.**
MISS는 실패가 아니라 데이터입니다. 하지만 모듈 전체 예측 적중률이 70% 미만이면
다음 모듈로 못 넘어갑니다. 같은 문제를 다시 푸는 건 답을 외우는 것이라 의미가 없으므로,
그때는 Claude가 **당신이 틀린 지점에 맞춘 새 문제**를 추가합니다.

**3. EXPLAIN은 채점하지 않는다.**
프로그램은 당신의 설명을 그대로 저장만 합니다. 채점은 나중에 Claude가 로그를 읽고 합니다.
그래서 정답을 적으려 하지 말고, 지금 머릿속에 있는 그대로를 적으세요.
틀린 설명이 맞는 설명보다 정보량이 많습니다.

**4. AI 사용 등급은 미션마다 다르다.**
미션 시작 시 등급을 직접 타이핑해야 시작됩니다. 마찰은 의도된 것입니다.

| 등급 | 허용 |
|---|---|
| `generate` | 코드 생성 허용. 단 붙여넣기 전 줄별 설명 가능해야 함 |
| `hint` | 방향 지시만. 코드 블록 수령 금지 |
| `explain` | 개념 질문만. 코드 요청 전면 금지 |
| `none` | AI 금지. 공식 문서만 |

위반했으면 지우지 말고 `node study.mjs violation` 에 기록하세요.
위반 횟수는 도덕 점수가 아니라 **"그 모듈이 너무 이르다"** 는 신호입니다.

## 폴더 구조

```
study.mjs           엔진. 학습 내용이 없다. 건드리지 않는다.
curriculum/
  index.json        어떤 모듈이 활성인가
  m0.json           M0 실행 모델        ← 내용은 전부 여기 있다
  m1.json           M1 HTTP 왕복
lab/
  m0-*.mjs          예측 대상 예제 (Claude가 준 것)
  m1-*.mjs
  my/               당신이 직접 쓴 코드만 들어간다
data/
  events.jsonl      append-only 로그. 절대 수정하지 않는다.
  REPORT.md         report 명령이 생성. Claude에게 주는 입력.
FOR_CLAUDE.md       개인화 계약. Claude가 이 파일을 먼저 읽는다.
```

## 개인화 루프

```
node study.mjs          ← 공부
      ↓
data/events.jsonl       ← 자동 축적 (예측/오답/설명/시간/막힘/위반)
      ↓
node study.mjs report   ← REPORT.md 생성
      ↓
Claude에게: "F:\JuStudy\data\REPORT.md 읽고 커리큘럼 갱신해줘"
      ↓
curriculum/*.json 수정  ← 당신이 틀린 곳에 맞춰 문제가 바뀐다
      ↓
node study.mjs          ← 다시 공부
```

엔진은 안 바뀌고 커리큘럼만 바뀝니다.
그래서 회차가 쌓일수록 **당신 전용**이 됩니다.

## 현재 범위

M0, M1만 작성되어 있습니다. (약 2주 분량)
M2~M5는 `curriculum/index.json` 의 `planned` 에 선언만 되어 있고 실행되지 않습니다.
**M1 로그를 보고 작성합니다.** 미리 다 만들지 않는 것이 이 프로그램의 설계입니다.
