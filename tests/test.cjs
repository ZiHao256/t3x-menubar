"use strict";
// 菜单栏会话扩展的测试：会话状态和排序、项目徽标、用量汇总和曲线、菜单栏图标、整包脚本在宿主包装里跑起来并画出各页。
// 用法：npm test（不依赖任何 npm 包，Node 22+）。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const bar = require("../logic.js");
const use = require("../usage-logic.js");
const icon = require("../icon.js");
const t = (zh) => zh;
const NOW = Date.parse("2026-11-27T10:20:00Z");
const iso = (msAgo) => new Date(NOW - msAgo).toISOString();
const MIN = 60_000;
const HOUR = 3600_000;

let passed = 0;
const queue = [];
const test = (name, fn) => queue.push([name, fn]);

const th = (id, more = {}) => ({ environmentId: "env", threadId: id, projectId: "p1", title: `会话 ${id}`, running: false, needs: null, lastError: null, archived: false, updatedAt: iso(0), ...more });

test("清单：apiVersion 9（状态点、胶囊交给宿主按平台画），声明的文件都在，附了第三方许可", () => {
  const m = JSON.parse(read("plugin.json"));
  assert.equal(m.apiVersion, 9);
  assert.deepEqual(m.permissions, ["ui", "agent", "tray", "t3-internals"]);
  for (const f of [...m.entries.web, ...m.entries.styles]) assert(fs.existsSync(path.join(ROOT, f)), f);
  assert.equal(m.entries.web.at(-1), "web.js");
  const notices = read("THIRD_PARTY_NOTICES.md");
  assert(notices.includes("Copyright (c) 2026 T3 Code Bar contributors") && notices.includes("ISC License"));
});

test("环境：设置列出的环境、用量和额度看哪些环境、远端会话的最后回复", () => {
  const envs = new Map([
    ["z", { entry: { target: { _tag: "BearerConnectionTarget", label: "Zeta" } } }],
    ["local", { entry: { target: { _tag: "PrimaryConnectionTarget", label: "本机" } } }],
    ["a", { entry: { target: { _tag: "RelayConnectionTarget", label: "" } } }],
  ]);
  assert.deepEqual(bar.environmentOptions(envs).map((e) => [e.id, e.label]), [["local", "本机"], ["a", "a"], ["z", "Zeta"]], "本机在前，其余按名字，没名字用 id");
  assert.deepEqual(bar.environmentOptions(null), []);
  const scope = bar.usageScope(envs, ["a"]);
  assert.deepEqual(scope.environmentIds, ["local", "z"]);
  assert.deepEqual(bar.usageScope(envs, "坏的").environmentIds, ["local", "a", "z"], "存储坏了当没关");
  assert.deepEqual([scope.allHidden, bar.usageScope(envs, ["local", "a", "z"]).allHidden, bar.usageScope(null, []).allHidden], [false, true, false], "全关掉才算，环境还没读出来不算");

  const detail = (messages) => ({ _tag: "Success", value: { status: "live", data: { _tag: "Some", value: { messages } }, error: null } });
  // T3 0.1.13 的 DateTime 字段是 epochMilliseconds
  const msgs = [{ role: "assistant", text: "旧的", updatedAt: iso(HOUR) }, { role: "assistant", text: "新的", updatedAt: { epochMilliseconds: NOW - MIN } }, { role: "user", text: "问" }, { role: "assistant", text: " " }, { role: "assistant", text: "还在写", streaming: true }];
  assert.deepEqual(bar.lastReply(detail(msgs)), { text: "新的", at: iso(MIN) }, "最后一条说完、有字的 agent 回复；时间认 Effect 的 DateTime");
  for (const v of [undefined, { _tag: "Initial" }, { _tag: "Success", value: { data: { _tag: "None" } } }, detail([{ role: "user", text: "x" }])]) assert.equal(bar.lastReply(v), null);
});

test("环境：只标不在主环境的会话，名字取 T3 的环境名，认不出的不标", () => {
  const envs = new Map([
    ["local", { entry: { target: { _tag: "PrimaryConnectionTarget", label: "本机" } } }],
    ["vps", { entry: { target: { _tag: "RelayConnectionTarget", label: "VPS" } } }],
    ["blank", { entry: { target: { _tag: "SshConnectionTarget", label: " " } } }],
  ]);
  assert.equal(bar.remoteEnvironment(envs, "local"), null);
  assert.deepEqual(bar.remoteEnvironment(envs, "vps"), { label: "VPS" });
  assert.deepEqual(bar.remoteEnvironment(envs, "blank"), { label: "blank" }, "没名字时用环境 id");
  assert.equal(bar.remoteEnvironment(envs, "gone"), null);
  assert.equal(bar.remoteEnvironment(new Map([["x", { entry: { target: { label: "X" } } }]]), "x"), null, "没有 _tag 的认不出，不标");
  assert.equal(bar.remoteEnvironment(undefined, "vps"), null, "T3 换了结构（不是 Map）时不标，不出错");
});

test("排序：在跑的会话按开始运行的时间排，有新输出（updatedAt 变了）也不换位置", () => {
  const early = th("early", { running: true, runStartedAt: iso(10 * MIN), updatedAt: iso(0) }); // 先开始跑、刚有输出
  const late = th("late", { running: true, runStartedAt: iso(2 * MIN), updatedAt: iso(MIN) });
  for (const sort of ["status", "recent"]) assert.deepEqual(bar.listThreads([early, late], NOW, true, sort).map((x) => x.th.threadId), ["late", "early"], sort);
});

test("状态：批准 > 回答 > 限额 > 等待 > 运行 > 出错 > 完成 > 没事（settled），过期的限额不算，归档的不列", () => {
  const s = (more, showDone) => bar.threadStatus(th("x", more), NOW, showDone)?.kind ?? null;
  assert.equal(s({ needs: "approval", running: true, lastError: "e" }), "approval");
  assert.equal(s({ needs: "input", limitResetAt: iso(-HOUR) }), "input");
  assert.equal(s({ limitResetAt: iso(-HOUR), running: true }), "limited");
  assert.equal(s({ limitResetAt: iso(HOUR), running: true }), "working");
  assert.equal(s({ runStatus: "queued" }), "waiting");
  assert.equal(s({ runStatus: "starting" }), "working");
  assert.equal(s({ lastError: "boom" }), "failed");
  assert.equal(s({ archived: true, needs: "approval" }), null);
  assert.equal(s({ settled: true, running: true }), null, "T3 里收尾了的不列");
  assert.equal(s({ child: true, needs: "approval" }), null, "子代理、侧聊、委派出来的不列（等你时算在上级会话头上）");
  assert.equal(s({ snoozedUntil: iso(-HOUR), running: true }), null, "稍后提醒中的不列");
  assert.equal(s({ snoozedUntil: iso(-HOUR), needs: "input" }), "input", "稍后提醒中又要你处理就回来");
  assert.equal(s({ snoozedUntil: iso(-HOUR), lastError: "e" }), "failed");
  assert.equal(s({ snoozedUntil: iso(MIN) }), "settled", "到点了就回来");
  assert.deepEqual(bar.threadStatus(th("x"), NOW), { kind: "settled", at: NOW });
  assert.deepEqual(bar.threadStatus(th("x", { running: true, runStartedAt: iso(5 * MIN) }), NOW), { kind: "working", since: NOW - 5 * MIN });
});

test("出错：最后一轮失败、之后打开过就不再算（和 T3 侧栏一样）；没看过、看过之后又失败、不是这一轮失败的错误还算", () => {
  const failed = { lastError: "boom", lastRunStatus: "failed", lastRunCompletedAt: iso(HOUR) };
  const k = (more) => bar.threadStatus(th("x", { ...failed, ...more }), NOW)?.kind ?? null;
  assert.equal(k(), "failed");
  assert.equal(k({ lastVisitedAt: iso(2 * HOUR) }), "failed", "看过之后又失败");
  assert.equal(k({ lastVisitedAt: iso(MIN) }), "settled");
  assert.equal(k({ lastVisitedAt: iso(HOUR) }), "settled", "失败时正开着");
  assert.equal(k({ lastVisitedAt: iso(MIN), lastRunCompletedAt: null }), "failed", "不知道什么时候失败的");
  assert.equal(k({ lastVisitedAt: iso(MIN), lastRunStatus: "completed" }), "failed", "会话本身的错误，不是这一轮失败");
  assert.equal(k({ lastVisitedAt: iso(MIN), snoozedUntil: iso(-HOUR) }), null, "看过再设稍后提醒：不列");
});

test("侧聊：等你处理、在忙、出错、跑完没看过才列；其他子会话照旧不列", () => {
  const k = (more) => bar.threadStatus(th("s", { child: true, sideChat: true, ...more }), NOW)?.kind ?? null;
  const done = { lastRunStatus: "completed", lastRunCompletedAt: iso(HOUR) };
  const failed = { lastError: "boom", lastRunStatus: "failed", lastRunCompletedAt: iso(HOUR) };
  assert.equal(k({ running: true }), "working");
  assert.equal(k({ runStatus: "queued" }), "waiting");
  assert.equal(k({ limitResetAt: iso(-HOUR) }), "limited");
  assert.equal(k(failed), "failed");
  assert.equal(k(done), "done");
  assert.equal(k({ ...failed, lastVisitedAt: iso(MIN) }), null, "看过的出错不列");
  assert.equal(k({ ...done, lastVisitedAt: iso(MIN) }), null, "看过的完成不列");
  assert.equal(k({}), null, "没事的不列");
  assert.equal(k({ needs: "approval", running: true }), "approval");
  assert.equal(k({ needs: "input", running: true }), "input");
  assert.equal(k({ running: true, archived: true }), null);
  assert.equal(k({ running: true, sideChat: undefined }), null, "子代理、委派出来的");
});

test("侧聊等你处理：算在侧聊那行，从主会话那行拿掉；拿不准是不是只有侧聊在等时主会话照旧提示，不丢提醒", () => {
  const main = th("m", { needs: "approval" }); // T3 已经把子会话的算进来了
  const kid = (id, needs, more) => th(id, { child: true, needs, ...more });
  const family = { s: { sideChat: true, parent: "env\nm" }, s2: { sideChat: true, parent: "env\nm" }, g: { sideChat: false, parent: "env\nm" }, sg: { sideChat: false, parent: "env\ns" } };
  const split = (threads, own = null) => bar.splitSideChats(threads, (x) => family[x.threadId] ?? null, () => own).map((x) => [x.threadId, x.needs, x.sideChat === true]);
  const mainNeeds = (kids, own) => split([main, ...kids], own)[0][1];
  assert.deepEqual(split([main, kid("s", "approval")]), [["m", null, false], ["s", "approval", true]]);
  assert.deepEqual(split([main, kid("s", "input"), kid("s2", "approval")]), [["m", null, false], ["s", "input", true], ["s2", "approval", true]]);
  assert.deepEqual(split([main, kid("s", "approval"), kid("sg", "approval")]), [["m", null, false], ["s", "approval", true], ["sg", "approval", false]], "侧聊的子代理在等：算侧聊的");
  assert.equal(mainNeeds([kid("s", "approval")], "input"), "input", "主会话自己也在等你回答");
  assert.equal(mainNeeds([kid("s", null), kid("g", "approval")]), "approval", "不是侧聊在等");
  assert.equal(mainNeeds([kid("s", "input"), kid("g", "approval")]), "approval", "子代理也在等，它没有自己的行");
  assert.equal(mainNeeds([kid("s", "input"), kid("x", "approval")]), "approval", "有在等的子会话还没读出来");
  assert.equal(bar.splitSideChats([main, kid("s", "approval")], (x) => family[x.threadId], () => undefined)[0].needs, "approval", "主会话的数据读不出来");
  for (const gone of [{ settled: true }, { archived: true }]) assert.equal(mainNeeds([kid("s", "approval", gone)]), "approval", "侧聊收尾、归档了，没有自己的行");
  assert.equal(split([th("m", { environmentId: "vps", needs: "approval" }), kid("s", "approval")])[0][1], "approval", "别的环境里同 id 的不动");
});

test("完成：24 小时内跑完、之后没看过才算，否则是 settled；showDone 关掉也是 settled", () => {
  const done = { lastRunStatus: "completed", lastRunCompletedAt: iso(HOUR) };
  const k = (more, showDone) => bar.threadStatus(th("x", more), NOW, showDone).kind;
  assert.equal(k(done), "done");
  assert.equal(k({ ...done, lastVisitedAt: iso(2 * HOUR) }), "done");
  assert.equal(k({ ...done, lastVisitedAt: iso(MIN) }), "settled");
  assert.equal(k({ ...done, lastRunCompletedAt: iso(25 * HOUR) }), "settled");
  assert.equal(k(done, false), "settled");
});

test("列表：顺序照 t3code-bar（置顶在前，其余按 T3 的活动顺序键）；菜单栏取优先级最高的状态，个数按同一级或在跑的算", () => {
  const order = (threads) => bar.listThreads(threads, NOW, true, "manual").map((x) => x.th.threadId);
  assert.deepEqual(
    order([th("old", { createdAt: iso(3 * HOUR) }), th("new", { createdAt: iso(HOUR) }), th("back", { createdAt: iso(9 * HOUR), unsettledAt: iso(MIN) }), th("keyed", { activeOrderKey: "a0" }), null]),
    ["back", "new", "old", "keyed"],
    "没有活动顺序键的按 max(创建, 取消收尾) 新的在前，排在有键的前面（T3 合成的键以 0 开头）",
  );
  assert.deepEqual(order([th("k2", { activeOrderKey: "a2" }), th("k1", { activeOrderKey: "a1" })]), ["k1", "k2"]);
  const mixed = [
    th("old-busy", { createdAt: iso(48 * HOUR), lastRunCompletedAt: iso(MIN), lastRunStatus: "completed", updatedAt: iso(MIN) }),
    th("new-quiet", { createdAt: iso(HOUR), updatedAt: iso(HOUR) }),
    th("ask", { createdAt: iso(5 * HOUR), updatedAt: iso(5 * HOUR), needs: "approval" }),
    th("pin", { createdAt: iso(72 * HOUR), updatedAt: iso(72 * HOUR), pinned: true }),
  ];
  const sorted = (sort) => bar.listThreads(mixed, NOW, true, sort).map((x) => x.th.threadId);
  assert.deepEqual(sorted("manual"), ["pin", "new-quiet", "ask", "old-busy"], "T3 顺序：置顶在前，其余按创建时间（没拖过）");
  assert.deepEqual(sorted("recent"), ["pin", "old-busy", "new-quiet", "ask"], "最近活动：置顶在前，其余最近有动静的在前");
  assert.deepEqual(sorted("status"), ["ask", "old-busy", "new-quiet", "pin"], "按状态：要你处理的在前，刚完成次之，同类最近的在前");
  assert.deepEqual([sorted(undefined), sorted("bogus")], [sorted("status"), sorted("status")], "默认和认不出的都按状态");
  assert.deepEqual(order([th("b60", { createdAt: "1960-01-01T00:00:00Z", unsettledAt: "1960-01-02T00:00:00Z" }), th("a-none")]), ["a-none", "b60"], "1970 年以前的时间按 0 算（T3 也夹到 0），和没有时间的同键，按 id");
  assert.deepEqual(
    order([th("free", { createdAt: iso(0) }), th("p-new", { pinned: true, createdAt: iso(MIN) }), th("p-b", { pinned: true, pinOrderKey: "b" }), th("p-a", { pinned: true, pinOrderKey: "a" }), th("p-old", { pinned: true, createdAt: iso(HOUR) })]),
    ["p-a", "p-b", "p-new", "p-old", "free"],
    "置顶的在前：有置顶顺序的按它，没有的新建的在前",
  );
  const list = bar.listThreads([th("idle"), th("w", { running: true }), th("f", { lastError: "e" }), th("l", { limitResetAt: iso(-HOUR) }), th("q", { runStatus: "queued" }), th("a", { needs: "approval" })], NOW);
  assert.deepEqual(bar.menuBarState(list), { top: "approval", topCount: 1, attention: true, count: 3, running: 1 });
  const noApproval = list.filter((x) => x.th.threadId !== "a");
  assert.deepEqual(bar.menuBarState(noApproval), { top: "working", topCount: 1, attention: false, count: 2, running: 1 }, "在跑比出错、限额靠前");
  assert.deepEqual(bar.menuBarState(noApproval.filter((x) => x.th.threadId !== "w")), { top: "limited", topCount: 2, attention: true, count: 2, running: 0 }, "出错和限额同一级，一起数；写列表里先出现的那种（按状态排时限额在前）");
  const many = bar.listThreads(Array.from({ length: 40 }, (_, i) => th(`r${i}`, { running: true })), NOW);
  assert.deepEqual(bar.menuBarState(many), { top: "working", topCount: 40, attention: false, count: 0, running: 40 }, "超过小窗能列的行数也照实数；在跑不算要你处理");
  assert.deepEqual(bar.menuBarState(bar.listThreads([th("idle"), th("q", { runStatus: "queued" })], NOW)), { top: null, topCount: 0, attention: false, count: 0, running: 0 }, "排队中、没事的不画圆点");
  const done = bar.listThreads([th("d", { lastRunStatus: "completed", lastRunCompletedAt: iso(MIN) }), th("d2", { lastRunStatus: "completed", lastRunCompletedAt: iso(MIN) })], NOW);
  assert.deepEqual(bar.menuBarState(done), { top: "done", topCount: 0, attention: false, count: 0, running: 0 }, "完成只画圆点，不数");
});

test("方向键：两头绕回，还没选时 ↑ 选最后一个", () => {
  assert.deepEqual([-1, 0, 2].map((s) => bar.stepSelection(s, 3, "ArrowDown")), [0, 1, 0]);
  assert.deepEqual([-1, 0, 2].map((s) => bar.stepSelection(s, 3, "ArrowUp")), [2, 2, 1]);
});

test("时长和状态文字", () => {
  assert.deepEqual([30e3, 5 * MIN, 90 * MIN, 10 * HOUR, 72 * HOUR].map((d) => bar.duration(d, t)), ["不到 1 分钟", "5 分钟", "1 小时", "10 小时", "3 天"]);
  assert.deepEqual(bar.statusText({ kind: "limited", until: NOW + 2 * HOUR }, NOW, t), { label: "限额", detail: "· 2 小时" });
  assert.deepEqual(bar.statusText({ kind: "working", since: NOW - 3 * MIN }, NOW, t), { label: "运行中", detail: "3 分钟" });
  assert.deepEqual(bar.statusText({ kind: "approval" }, NOW, t).label, "待批准");
  assert.deepEqual(bar.statusText({ kind: "settled", at: NOW - 3 * HOUR }, NOW, t), { label: "", detail: "3 小时" });
  assert.equal(bar.ago(NOW - 10e3, NOW, t), "刚刚");
});

test("项目徽标（t3code-bar 的规则）和回复预览", () => {
  assert.deepEqual(bar.projectBadge("T3 Code Bar"), { text: "T3", color: "#e879f9" });
  assert.equal(bar.projectBadge("宿主").text, "宿主");
  assert.equal(bar.projectBadge("宿主项目").text, "宿主", "中文名取前两个字");
  assert.equal(bar.projectBadge("hello").text, "HO");
  assert.equal(bar.projectBadge("x2y").text, "X2", "第一个词里有数字时取数字");
  assert.equal(bar.projectBadge("").text, "PR");
  assert.equal(bar.projectBadge("Hello").color, bar.projectBadge("hello").color, "颜色不分大小写");
  assert.equal(bar.previewText("## 好了\n\n```js\ncode()\n```\n> **改完**了 `a_b`", t), "好了\n[代码]\n改完了 a_b");
  assert.equal(bar.previewText("x".repeat(700), t).length, 600);
});

const bucket = (day, provider, more = {}) => ({ day, hourStart: null, provider, model: "m", uncachedInput: 100, cacheRead: 50, cacheWrite: 10, output: 40, reasoning: 0, costUsd: 1, cacheSavingsUsd: 0.5, sessions: 1, unpriced: false, ...more });
const SOURCES = [{ provider: "claude", status: "ok", distinctSessions: 1 }, { provider: "codex", status: "partial", distinctSessions: 1 }, { provider: "grok", status: "missing", distinctSessions: 5 }];

test("用量：按天补齐、provider 按处理的 token 排、合计和占比；会话数按来源去重（跨桶的会话只算一次）", () => {
  const summary = { sinceDay: "2026-11-21", untilDay: "2026-11-27", sources: SOURCES, buckets: [bucket("2026-11-27", "codex", { costUsd: 3 }), bucket("2026-11-25", "claude"), bucket("2026-11-27", "claude", { unpriced: true })] };
  const s = use.summarizeUsage(summary);
  assert.equal(s.periods.length, 7);
  assert.deepEqual(s.providers.map((p) => [p.provider, p.name, p.cost, p.tokens]), [["claude", "Claude Code", 2, 400], ["codex", "Codex", 3, 200]], "按 token 排，不按费用");
  assert.equal(s.providers[1].costShare, 0.6);
  assert.deepEqual({ cost: s.totals.cost, tokens: s.totals.tokens, sessions: s.totals.sessions, uncached: s.totals.uncached, unpriced: s.totals.unpriced }, { cost: 5, tokens: 600, sessions: 2, uncached: 300, unpriced: true }, "没找到的来源（missing）不算");
  assert.deepEqual(s.providers.map((p) => p.sessions), [1, 1]);
  assert.deepEqual(s.series.find((x) => x.provider === "claude").values, [0, 0, 0, 0, 1, 0, 1]);
  assert.deepEqual(use.summarizeUsage(summary, { metric: "tokens" }).series[0].values.at(-1), 200);
  assert.deepEqual(use.summarizeUsage(null).providers, []);
});

test("用量明细：按模型合计，按当前看的那项排，占比", () => {
  const summary = { sinceDay: "2026-11-27", untilDay: "2026-11-27", buckets: [bucket("2026-11-27", "codex", { model: "gpt-x", costUsd: 3 }), bucket("2026-11-27", "claude", { model: "opus", output: 1040 }), bucket("2026-11-27", "claude", { model: "opus" })] };
  const cost = use.summarizeUsage(summary).models;
  assert.deepEqual(cost.map((m) => [m.model, m.cost, m.tokens, m.share]), [["gpt-x", 3, 200, 0.6], ["opus", 2, 1400, 0.4]]);
  assert.deepEqual(use.summarizeUsage(summary, { metric: "tokens" }).models.map((m) => m.model), ["opus", "gpt-x"]);
});

test("用量：24h 和 T3 后台一样从 sinceTime 起每 60 分钟一格，第一格、最后一格都在；没数据也画 24 格", () => {
  const since = "2026-11-26T10:05:00.000Z"; // 查询截止 27 号 10:05：桶是 26 号 10:05 … 27 号 09:05
  const s = use.summarizeUsage({ sinceTime: since, buckets: [bucket("2026-11-26", "claude", { hourStart: since }), bucket("2026-11-27", "claude", { hourStart: "2026-11-27T09:05:00.000Z", costUsd: 2 })] });
  assert.equal(s.hourly, true);
  assert.deepEqual([s.periods.length, s.periods[0], s.periods.at(-1)], [24, since, "2026-11-27T09:05:00.000Z"]);
  assert.deepEqual([s.series[0].values[0], s.series[0].values[23]], [1, 2], "第一小时的用量画在第一格");
  assert.match(use.periodLabel(since, true, t), /^\d\d:05$/, "标签是桶真正开始的时刻");
  assert.equal(use.periodLabel("2026-11-07", false, t), "11月7日");
  assert.equal(use.periodLabel("2026-11-07", false, (zh, en) => en), "NOV 7");
  assert.equal(use.summarizeUsage({ sinceTime: since, buckets: [] }).periods.length, 24);
  assert.equal(use.summarizeUsage({ sinceDay: "2026-11-27", untilDay: "2026-11-27", buckets: [] }).hourly, false);
});

test("曲线图：刻度取整、单调曲线不冲过相邻点、每列合计", () => {
  assert.deepEqual(use.niceScale(8.6), { max: 10, ticks: [0, 5, 10] });
  assert.deepEqual(use.niceScale(0), { max: 0, ticks: [0] });
  assert.deepEqual(use.niceScale(1234).ticks, [0, 500, 1000, 1500]);
  const d = use.smoothPath([{ x: 0, y: 260 }, { x: 480, y: 10 }, { x: 960, y: 200 }]);
  const ys = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));
  assert(ys.every((y) => y >= 10 && y <= 260), `控制点不越过数据范围：${d}`);
  const sum = use.summarizeUsage({ sinceDay: "2026-11-26", untilDay: "2026-11-27", buckets: [bucket("2026-11-27", "codex", { costUsd: 3 }), bucket("2026-11-26", "claude")] });
  const model = use.chartModel(sum);
  assert.deepEqual(model.columns.map((c) => [c.key, c.total, c.x]), [["2026-11-26", 1, 0], ["2026-11-27", 3, 960]]);
  assert.equal(model.series[0].provider, "codex", "合计大的先画");
  assert(model.series[0].area.endsWith("L 960 260 L 0 260 Z"));
  assert.deepEqual([use.nearestColumn(0.6, 2), use.nearestColumn(0.2, 5), use.nearestColumn(0.5, 0)], [1, 1, null]);
});

test("格式化", () => {
  assert.deepEqual([use.money(0.004), use.money(12.345), use.money(0), use.compact(1234567), use.percent(0.05), use.percent(0.5)], ["<$0.01", "$12.35", "$0.00", "1.23M", "5.0%", "50.0%"]);
  assert.deepEqual([1.1e12, 1e12, 842e9, 12.5e3, 999.6, 0].map(use.compact), ["1.10T", "1T", "842B", "12.5K", "1,000", "0"], "三位有效数字，只去掉全是 0 的小数");
  assert.deepEqual([0.194, 0.0005, 0].map(use.percent), ["19.4%", "<0.1%", "0.0%"]);
});

// 假 canvas：记下设过的属性和调过的方法，measureText 按字数算宽
function fakeDoc(log) {
  return {
    createElement(tag) {
      assert.equal(tag, "canvas");
      const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === "measureText" ? (s) => ({ width: [...s].length * 13 }) : (...args) => log.push([k, ...args])), set: (o, k, v) => ((o[k] = v), log.push([k, v]), true) });
      const c = { width: 300, height: 150, getContext: () => ctx, toDataURL: () => (log.push(["png", c.width, c.height]), `data:image/png;base64,${Buffer.from(`${c.width}x${c.height}`).toString("base64")}`) };
      return c;
    },
  };
}

test("菜单栏图标：标志深浅两版各画一次；自动时两版都交给宿主挑，选了就只给那一版", () => {
  const log = [];
  const doc = fakeDoc(log);
  const dark = icon.logoIcon("dark", doc);
  assert.deepEqual(log.filter(([k]) => k === "png"), [["png", icon.ICON_H, icon.ICON_H]]);
  assert(log.some(([k, v]) => k === "fillStyle" && v === icon.LOGO_THEMES.dark.bg) && log.some(([k, v]) => k === "fillStyle" && v === "#f59e0b"), "深色版：深底，一片琥珀色花瓣");
  assert(!log.some(([k, v]) => k === "fillStyle" && Object.values(icon.TRAY_COLORS).includes(v)), "状态点由宿主画");
  log.length = 0;
  const light = icon.logoIcon("light", doc);
  assert(log.some(([k, v]) => k === "fillStyle" && v === icon.LOGO_THEMES.light.bg) && !log.some(([k, v]) => k === "fillStyle" && v === icon.LOGO_THEMES.dark.petal), "浅色版另画一张：浅底深花瓣");
  log.length = 0;
  assert.deepEqual(icon.trayIcon("auto", doc), { onDark: dark, onLight: light });
  assert.deepEqual([icon.trayIcon("dark", doc), icon.trayIcon("light", doc)], [dark, light]);
  assert.deepEqual(log, [], "同样的不重画");
});

test("菜单栏图标：状态色交给宿主，要你处理时带胶囊的字（同一种不止一个加个数），关掉胶囊或只是在跑时个数写在旁边", () => {
  const opts = { pill: true, t, theme: "auto", label: (k) => bar.statusText({ kind: k }, NOW, t).label };
  const look = (state, o = opts) => icon.trayLook(state, o, fakeDoc([]));
  const idle = look({ top: null, topCount: 0, attention: false, count: 0, running: 0 });
  assert.deepEqual([idle.template, idle.status, idle.title, idle.tooltip, Object.keys(idle.icon)], [false, null, "", "没有要处理的会话", ["onDark", "onLight"]]);
  const one = look({ top: "approval", topCount: 1, attention: true, count: 2, running: 1 });
  assert.deepEqual([one.status, one.title, one.tooltip], [{ color: icon.TRAY_COLORS.approval, text: "待批准" }, "", "2 个等你处理 · 1 个运行中"], "一个等批准、一个出错：胶囊只写最急的那种");
  assert.deepEqual(look({ top: "input", topCount: 3, attention: true, count: 3, running: 0 }).status, { color: icon.TRAY_COLORS.input, text: "待回答 3" });
  const off = look({ top: "input", topCount: 3, attention: true, count: 3, running: 0 }, { ...opts, pill: false });
  assert.deepEqual([off.title, off.status.text], ["3", ""]);
  const running = look({ top: "working", topCount: 2, attention: false, count: 0, running: 2 });
  assert.deepEqual([running.title, running.status], ["2", { color: icon.TRAY_COLORS.working, text: "" }], "在跑只有状态点，个数写在旁边");
  assert.equal(typeof look({ top: null, topCount: 0, attention: false, count: 0, running: 0 }, { ...opts, theme: "light" }).icon, "string");
});

// ---------- 整包脚本：按宿主的方式拼起来跑，用一个只渲染一遍的假 React 画出各页 ----------
const Fragment = Symbol("Fragment");
const createElement = (type, props, ...children) => ({ type, props: { ...props, children: children.length <= 1 ? children[0] : children } });
function fakeReact(effects, calls = {}) {
  return {
    Fragment,
    Component: class {
      constructor(props) {
        this.props = props;
      }
    },
    Suspense: ({ children }) => children,
    // React.lazy：记下要加载的模块（不真的 import），渲染时记下 props
    lazy: (factory) => {
      calls.lazy = [...(calls.lazy ?? []), factory.toString()];
      return (props) => {
        if (calls.lazyFails) throw new Error("404");
        return (calls.limitsProps = props), (calls.lastLazy = factory), createElement("div", { "data-t3": "usage-limits" }, "T3 限制页");
      };
    },
    createElement,
    useState: (init) => [typeof init === "function" ? init() : init, () => {}],
    useMemo: (fn) => fn(),
    useSyncExternalStore: (subscribe, get) => get(),
    useCallback: (fn) => fn,
    useRef: (current) => ({ current }),
    useEffect: (fn) => effects.push(fn),
    useLayoutEffect: (fn) => effects.push(fn),
  };
}
function render(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (Array.isArray(node)) return node.map(render).join("");
  if (typeof node !== "object") return String(node);
  if (typeof node.type?.prototype?.render === "function") {
    const c = new node.type(node.props);
    try {
      return render(c.render());
    } catch (error) {
      if (!node.type.getDerivedStateFromError) throw error;
      c.state = node.type.getDerivedStateFromError(error);
      return render(c.render());
    }
  }
  if (typeof node.type === "function") return render(node.type(node.props));
  const inner = render(node.props.children);
  if (node.type === Fragment) return inner;
  const cls = node.props.className ? ` class="${node.props.className}"` : "";
  const data = Object.entries(node.props).filter(([k, v]) => k.startsWith("data-") && v !== undefined).map(([k, v]) => ` ${k}="${v}"`).join("");
  return `<${node.type}${cls}${data}>${inner}</${node.type}>`;
}

// T3 的 presentationsAtom：env 是本机，vps 是另一台机器
const PRESENTATIONS = { label: "environment-presentations" };
const PROVIDERS_BY_ENV = { label: "environment-providers" };
const ENVIRONMENTS = new Map([
  ["env", { entry: { target: { _tag: "PrimaryConnectionTarget", label: "本机" } } }],
  ["vps", { entry: { target: { _tag: "RelayConnectionTarget", label: "VPS" } } }],
]);

function loadBundle({ files, tail = "", usage = null, threads = [], providers = [], details = {}, environments = ENVIRONMENTS, shells = {}, t3Projects = {}, settings = {}, modules = {} }) {
  const effects = [];
  const calls = { set: [], register: [], settings: null, replies: 0, opened: [] };
  const store = {};
  const subs = {};
  const canvas = []; // 包里画图标的调用
  const host = {
    React: fakeReact(effects, calls),
    h: createElement,
    t,
    useLang: () => "zh",
    storage: { use: (k, fb) => (k in store ? store[k] : fb), get: (k, fb) => (k in store ? store[k] : fb), set: async (k, v) => (store[k] = v), subscribe: (k, fn) => ((subs[k] ??= []).push(fn), () => {}) },
    agent: {
      useThreads: (opts) => ((calls.threadOpts = opts), threads),
      useProjects: (opts) => ((calls.projectOpts = opts), [{ environmentId: "env", projectId: "p1", title: "宿主", scratch: false }, { environmentId: "env", projectId: "p2", title: "scratch", scratch: true }, { environmentId: "vps", projectId: "p1", title: "远端项目", scratch: false }]),
      useUsage: (range, opts) => ((calls.usageOpts = opts), usage),
      replies: async () => (calls.replies++, {}),
      open: (x) => calls.opened.push(x),
    },
    t3: {
      atoms: { environments: { presentationsAtom: PRESENTATIONS, providersByEnvironmentAtom: PROVIDERS_BY_ENV }, shells: { stateValueAtom: (env) => ({ shellState: env }) }, server: { settingsValueAtom: (env) => ({ settingsOf: env }) }, threads: { threadShellAtom: (ref) => ({ shell: `${ref.environmentId}\n${ref.threadId}` }) }, threadState: (env, id) => ({ threadState: `${env}\n${id}` }) },
      get: (atom) => (atom.settingsOf ? settings[atom.settingsOf] ?? null : atom.shellState && t3Projects[atom.shellState] === null ? null : atom.shellState ? { snapshot: t3Projects[atom.shellState] ? { _tag: "Some", value: { projects: t3Projects[atom.shellState] } } : { _tag: "None" } } : shells[atom.shell] ?? null),
      useAtom: (atom) => (atom === PRESENTATIONS ? environments : atom === PROVIDERS_BY_ENV ? new Map([["env", providers]]) : atom?.threadState ? details[atom.threadState] : undefined),
    },
    tray: { set: async (spec) => calls.set.push(spec), Popover: ({ children }) => children, usePopover: () => ({ open: true, close: async () => {}, resize: async () => {} }) },
    register: (slot, C) => calls.register.push([slot, C]),
    settings: (C) => (calls.settings = C),
    manifest: JSON.parse(read("plugin.json")),
  };
  // import T3 的模块换成测试给的；没给的照浏览器那样失败
  const code = files.map(read).join("\n;\n").replaceAll("import(src)", "t3Import(src)") + tail;
  const t3Import = async (src) => {
    if (!modules[src]) throw new Error(`404 ${src}`);
    return modules[src];
  };
  const timers = { setInterval: () => 0, clearInterval: () => {}, setTimeout: () => 0, clearTimeout: () => {} };
  const run = new Function("host", "document", "t3Import", ...Object.keys(timers), `"use strict";\n${code}`);
  const out = run(host, fakeDoc(canvas), t3Import, ...Object.values(timers));
  return { out, calls, effects, store, subs, canvas, providers };
}

const WEB = JSON.parse(read("plugin.json")).entries.web;

test("整包：在宿主包装里跑，先放“打开 T3 Code”菜单（图标是画的），挂到 chat.overlay，设置页也注册了", async () => {
  const { out, calls, store, subs, canvas } = loadBundle({ files: WEB });
  assert.equal(typeof out, "function");
  assert.deepEqual(calls.register.map(([slot]) => slot), ["chat.overlay"]);
  assert.equal(typeof calls.settings, "function");
  await Promise.resolve();
  assert.deepEqual(calls.set[0].items.map((i) => i.label), ["打开 T3 Code", "打开一个会话后，这里会列出会话"]);
  assert.deepEqual([calls.set[0].popover, calls.set[0].template, calls.set[0].status, calls.set[0].icon.onDark.startsWith("data:image/png")], [undefined, false, undefined, true], "自动：两版都给宿主");
  assert(canvas.some(([k, v]) => k === "fillStyle" && v === icon.LOGO_THEMES.light.bg), "标志是包里画的");
  store.trayTheme = "light";
  subs.trayTheme.forEach((fn) => fn());
  assert.equal(calls.set.at(-1).icon, calls.set[0].icon.onLight, "原生菜单时改成浅色也重画图标");
  out();
});

test("整包：会话视图里画出小窗，菜单栏带胶囊和小窗大小，开着时读回复；side chat 里不画", async () => {
  const threads = [
    th("a", { title: "修登录", needs: "approval", branch: "fix/login", model: "gpt-x", instanceId: "i-codex", pinned: true }),
    th("b", { title: "跑测试", running: true, runStartedAt: iso(3 * MIN), projectId: "nope", model: "claude-opus-5-5" }),
    th("c", { title: "旧会话", updatedAt: iso(2 * HOUR), projectId: "p2" }),
    th("a", { environmentId: "vps", title: "远端会话", updatedAt: iso(3 * HOUR), projectId: "p1" }), // 别的环境里同 id、同项目 id
  ];
  const providers = [{ instanceId: "i-codex", driver: "codex" }];
  const { calls, effects, subs } = loadBundle({ files: WEB, threads, providers });
  const Slot = calls.register[0][1];
  assert.equal(render(createElement(Slot, { embedded: true })), "");
  const realNow = Date.now;
  Date.now = () => NOW; // 小窗按 Date.now 算“运行了多久”“多久前”
  let html;
  try {
    html = render(createElement(Slot, { embedded: false }));
  } finally {
    Date.now = realNow;
  }
  for (const s of ["修登录", "待批准", "宿主", "fix/login", "t3x-mb-pin", "跑测试", "运行中", "3 分钟", "旧会话", "无项目", "2 小时", "t3x-mb-footer"]) assert(html.includes(s), s);
  assert.equal(html.split("t3x-mb-provider-icon").length - 1, 2, "Codex、Claude 用标志");
  assert(html.includes("t3x-mb-provider-logo") && !html.includes(">CX<") && !html.includes(">CC<"));
  assert(html.indexOf("修登录") < html.indexOf("跑测试") && html.indexOf("跑测试") < html.indexOf("旧会话") && html.indexOf("旧会话") < html.indexOf("远端会话"));
  assert.deepEqual([calls.threadOpts, calls.projectOpts], [{ allEnvironments: true }, { allEnvironments: true }], "列所有环境的会话");
  assert(html.includes("远端项目"), "项目按 环境+id 找，不会把别的环境的项目名挂错");
  assert.equal(html.split('class="t3x-mb-env"').length - 1, 1, "只有不在主环境的会话标环境");
  assert(html.indexOf('class="t3x-mb-env"') > html.indexOf("旧会话"), "标在远端会话那行");
  assert(html.includes('data-receded="true"'), "没事的、在跑的标题调暗");
  for (const fn of effects) fn();
  const spec = calls.set.at(-1);
  assert.deepEqual([spec.template, spec.popover.width, spec.items[0].id, spec.icon.onDark.startsWith("data:image/png"), spec.status], [false, 320, "open", true, { color: icon.TRAY_COLORS.approval, text: "待批准" }]);
  assert.equal(calls.replies, 1);
  const sets = calls.set.length;
  subs.trayTheme.forEach((fn) => fn());
  assert.equal(calls.set.length, sets, "有会话视图时由它重画，不退回原生菜单");
  const other = loadBundle({ files: WEB, threads, providers });
  other.store.hiddenEnvironments = ["vps"];
  const hiddenHtml = render(createElement(other.calls.register[0][1], { embedded: false }));
  assert(!hiddenHtml.includes("远端会话") && hiddenHtml.includes("修登录"), "设置里关掉的环境不列会话");
});

test("整包：侧聊单独一行，标上“侧聊”，待批准显示在它那行；子代理、还认不出的不列", () => {
  const threads = [
    th("m", { title: "主会话", running: true, needs: "approval" }),
    th("s", { title: "顺便问一下", running: true, child: true, needs: "approval" }),
    th("g", { title: "子代理会话", running: true, child: true }),
    th("n", { title: "还没读出来的", running: true, child: true }),
  ];
  const shells = { "env\nm": { lineage: { parentThreadId: null }, hasPendingApprovals: false, hasPendingUserInput: false, pendingSubagentRequest: "approval" }, "env\ns": { lineage: { relationshipToParent: "fork", sideChat: true, parentThreadId: "m" } }, "env\ng": { lineage: { relationshipToParent: "subagent", parentThreadId: "m" } } };
  const { calls } = loadBundle({ files: WEB, threads, shells, t3Projects: { env: [{ id: "p1", title: "宿主", workspaceRoot: "/w" }], vps: null } }); // vps 读不到数据：不报错
  const html = render(createElement(calls.register[0][1], { embedded: false }));
  assert(html.includes("主会话") && html.includes("顺便问一下"));
  assert(!html.includes("子代理会话") && !html.includes("还没读出来的"));
  assert.equal(html.split('<span class="t3x-mb-side">· 侧聊</span>').length - 1, 1, "只标侧聊那行；单独一个元素，项目名太长时不会被截掉");
  assert.equal(html.split("t3x-mb-project-icon").length - 1, 2, "两行都用 T3 的项目图标");
  assert.equal(html.split("待批准").length - 1, 1, "主会话那行不重复提示");
  assert(html.indexOf("顺便问一下") < html.indexOf("主会话"), "等你批准的侧聊排在在跑的主会话前面");
});

const VIEWS = WEB.filter((f) => f !== "web.js");
const TAIL = "\n;return { ThreadRow, ThreadsView, UsageNumbers, UsageData, LimitsTab, UsageScreen, SettingsBody, loadLimits, ProjectBadge, loadT3Icon, T3Boundary, PROVIDER_LOGOS };";

test("限制页模块：从新到旧找（0.1.18、0.1.17、0.1.16、0.1.15、0.1.14、0.1.13），不存在、或者没有那个导出时找下一个，都没有就报最后一个错", async () => {
  const { out } = loadBundle({ files: VIEWS, tail: TAIL });
  const New = () => null;
  const Old = () => null;
  const tried = [];
  const from = (modules) => async (src) => {
    tried.push(src);
    if (!(src in modules)) throw new Error(`404 ${src}`);
    return modules[src];
  };
  assert.equal((await out.loadLimits(from({ "/assets/usagePagePreferences-CMY9CT-f.js": { s: New } }))).default, New);
  assert.deepEqual(tried, ["/assets/usagePagePreferences-CMY9CT-f.js"], "0.1.18 找到就不再试旧的");
  assert.equal((await out.loadLimits(from({ "/assets/usagePagePreferences-CfHLxpes.js": { s: New } }))).default, New, "0.1.17 也能用");
  assert.equal((await out.loadLimits(from({ "/assets/UsageAccessDialog-BxSJ598E.js": { a: New } }))).default, New, "0.1.16 也能用");
  assert.equal((await out.loadLimits(from({ "/assets/UsageAccessDialog-f_soc5Ox.js": { a: New } }))).default, New, "0.1.15 也能用");
  assert.equal((await out.loadLimits(from({ "/assets/UsageAccessDialog-COS1nskb.js": { a: New } }))).default, New, "0.1.14 也能用");
  assert.equal((await out.loadLimits(from({ "/assets/UsageLimits-Dc1W_G1R.js": { r: Old } }))).default, Old);
  assert.equal((await out.loadLimits(from({ "/assets/UsageAccessDialog-COS1nskb.js": { b: New }, "/assets/UsageLimits-Dc1W_G1R.js": { r: Old } }))).default, Old);
  await assert.rejects(out.loadLimits(from({})), /404 \/assets\/UsageLimits-Dc1W_G1R\.js/);
});

test("会话列表：其他环境里同 id 的会话拿不到本机那条的回复", () => {
  const { out } = loadBundle({ files: VIEWS, tail: TAIL });
  const list = [th("a"), th("a", { environmentId: "vps" })].map((x) => ({ th: x, status: bar.threadStatus(x, NOW) }));
  const view = out.ThreadsView({ list, projects: [], envs: ENVIRONMENTS, providersByEnv: new Map(), replies: { a: { text: "本机的回复", at: iso(MIN) } }, now: NOW, prefs: { hoverPreview: true }, active: false, onOpen: () => {} });
  const rows = view.props.children;
  assert.deepEqual(rows.map((r) => [r.props.env?.label ?? null, r.props.reply?.text ?? null]), [[null, "本机的回复"], ["VPS", null]]);
});

test("会话行：其他环境的会话展开时读 T3 的会话详情显示最后回复，不用本机给的", () => {
  const remote = th("a", { environmentId: "vps" });
  const detail = { _tag: "Success", value: { data: { _tag: "Some", value: { messages: [{ role: "assistant", text: "远端的回复", updatedAt: iso(2 * MIN) }] } } } };
  const { out } = loadBundle({ files: VIEWS, tail: TAIL, details: { "vps\na": detail } });
  const row = (expanded) => render(createElement(out.ThreadRow, { item: { th: remote, status: bar.threadStatus(remote, NOW) }, env: { label: "VPS" }, project: null, provider: null, selected: false, expanded, reply: { text: "本机的", at: iso(MIN) }, now: NOW }));
  const html = row(true);
  assert(html.includes("远端的回复") && html.includes("2 分钟前") && !html.includes("本机的"));
  assert(!row(false).includes("远端的回复"), "没展开时不读");
});

const T3_ICONS = "/assets/PierreEntryIcon-DWjsIoyw.js";
const T3Project = () => null;
const T3Provider = { memo: true }; // 真的那个是 React.memo 包的对象，不是函数

test("会话行：T3 有标志的 provider 都用标志，没有的用两个字母", async () => {
  const CDN = "https://cdn.agentclientprotocol.com/registry/v1/latest/";
  const config = { i: { driver: "acpRegistry", config: { agentId: "amp", registryIconUrl: ` ${CDN}amp.svg ` } }, bare: { config: { agentId: "goose" } }, own: { config: { source: "local", agentId: "x", registryIconUrl: `${CDN}x.svg` } } };
  const { out, calls } = loadBundle({ files: VIEWS, tail: TAIL, settings: { env: { providerInstances: config } }, modules: { [T3_ICONS]: { Is: T3Project, ml: T3Provider } } });
  const rows = (x, providers) => render(createElement(out.ThreadsView, { list: [{ th: x, status: bar.threadStatus(x, NOW) }], projects: [], envs: ENVIRONMENTS, providersByEnv: new Map([["env", providers]]), replies: {}, now: NOW, prefs: {}, active: false }));
  const row = (driver, model, instanceId = "i") => rows(th("a", { instanceId, model }), [{ instanceId, driver, displayName: "Amp", iconUrl: `${CDN}snapshot.svg` }]);
  for (const driver of ["claudeAgent", "codex", "cursor", "opencode", "antigravity", "pi", "muse", "kiro", "fx", "githubCopilot"]) assert(row(driver, "m").includes("t3x-mb-provider-logo"), driver);
  assert(row("acpRegistry", "m").includes("data-t3"), "ACP 里的智能体各有各的图标，用 T3 的组件画");
  assert.equal((await calls.lastLazy()).default, T3Provider, "用的是 T3 的 provider 图标组件");
  const acp = (instanceId) => (row("acpRegistry", "m", instanceId), [calls.limitsProps.driverKind, calls.limitsProps.displayName, calls.limitsProps.acpRegistryAgentId, calls.limitsProps.acpRegistryIconUrl]);
  assert.deepEqual(acp("i"), ["acpRegistry", "Amp", "amp", `${CDN}amp.svg`], "实例配置里的图标优先");
  assert.deepEqual(acp("bare"), ["acpRegistry", "Amp", "goose", `${CDN}snapshot.svg`]);
  assert.deepEqual(acp("nope"), ["acpRegistry", "Amp", undefined, `${CDN}snapshot.svg`]);
  assert.deepEqual(acp("own"), ["acpRegistry", "Amp", undefined, undefined], "本机自己加的不去注册表里找图标");
  assert(row("grok", "m").includes(">GK<"));
  assert.equal(row("kiro", "claude-opus-5-5"), row("kiro", "m"), "按 provider 认，不按模型名猜");
  for (const odd of [undefined, {}, new Map(), [null]]) assert(rows(th("a", { instanceId: "i", model: "gpt-x" }), odd).includes("t3x-mb-provider-logo"), "provider 数据不对时按模型猜，不报错");
});

test("项目图标：用 T3 的组件画，T3 换了版本找不到、组件出错时用字母缩写；没有 T3 数据的也用缩写", async () => {
  const { out, calls } = loadBundle({ files: VIEWS, tail: TAIL, modules: { [T3_ICONS]: { Is: T3Project, ml: T3Provider } } });
  const Own = () => "自己画的";
  for (const load of [async () => { throw new Error("404"); }, async () => ({})]) {
    assert.equal((await out.loadT3Icon("project", Own, load)).default, Own);
  }
  const on0117 = async (src) => { if (src !== "/assets/PierreEntryIcon-CBgEP0BP.js") throw new Error("404"); return { As: T3Project, vi: T3Provider }; };
  assert.equal((await out.loadT3Icon("project", Own, on0117)).default, T3Project, "0.1.17 也能用");
  assert.equal((await out.loadT3Icon("provider", Own, on0117)).default, T3Provider, "0.1.17 也能用");
  const badge = (project) => render(createElement(out.ProjectBadge, { project, fallback: "x" }));
  const t3 = { environmentId: "env", workspaceRoot: "/w", faviconPath: null, projectIcon: { kind: "lucide", name: "circle-dollar-sign", color: "blue" }, title: "宿主" };
  assert(badge({ title: "宿主", t3 }).includes('class="t3x-mb-project-icon dark"'), "小窗固定是深色，用 T3 的深色配色");
  assert.equal(calls.limitsProps.project, t3);
  assert.equal((await calls.lastLazy()).default, T3Project, "用的是 T3 的项目图标组件");
  assert(badge({ title: "宿主", t3: null }).includes(">宿主<") && !badge({ title: "宿主", t3: null }).includes("project-icon"));
  assert(!badge({ title: "scratch", scratch: true, t3 }).includes("project-icon"), "无项目照旧");
  const Broken = () => { throw new Error("Element type is invalid"); };
  assert.equal(render(createElement(out.T3Boundary, { fallback: "缩写" }, createElement(Broken))), "缩写", "只换掉这个图标，不连累整个菜单栏");
});

test("标志：位图是 40×40 的 PNG，矢量的都有画布和路径", () => {
  const { out } = loadBundle({ files: VIEWS, tail: TAIL });
  for (const [kind, logo] of Object.entries(out.PROVIDER_LOGOS)) {
    assert.match(logo.viewBox, /^-?[\d.]+ -?[\d.]+ [\d.]+ [\d.]+$/, kind);
    if (logo.image) {
      const png = Buffer.from(logo.image.replace("data:image/png;base64,", ""), "base64");
      assert.deepEqual([png.toString("latin1", 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], ["PNG", 40, 40], kind);
    } else for (const d of [logo.d, ...(logo.details ?? []).map((x) => x[1])]) assert.match(d, /^m[\d\s.,-]/i, kind);
  }
});

test("会话行：展开时显示最后回复和多久前；出错的没有回复就显示错误", () => {
  const { out } = loadBundle({ files: VIEWS, tail: TAIL });
  const item = (more) => ({ th: th("a", more), status: bar.threadStatus(th("a", more), NOW) });
  const row = (more, reply) => render(createElement(out.ThreadRow, { item: item(more), project: { title: "宿主" }, provider: "codex", selected: false, expanded: true, reply, now: NOW }));
  const html = row({ needs: "input" }, { text: "**好了**", at: iso(5 * MIN) });
  assert(html.includes("最后回复 · 5 分钟前") && html.includes("好了") && !html.includes("**") && html.includes("待回答"));
  assert(row({ lastError: "额度用完" }, undefined).includes("额度用完"));
});

test("用量页：费用、Token、额度、读取中、出错和没数据", () => {
  const summary = { sinceDay: "2026-11-21", untilDay: "2026-11-27", sources: SOURCES, buckets: [bucket("2026-11-27", "claude", { costUsd: 2.5, model: "opus" }), bucket("2026-11-26", "codex", { costUsd: 0.5, model: "gpt-x", unpriced: true })] };
  const { out, calls } = loadBundle({ files: VIEWS, tail: TAIL, usage: { status: "ready", refreshing: false, summary, error: null } });
  const num = (usage, metric) => render(createElement(out.UsageNumbers, { usage, metric }));
  const cost = num({ status: "ready", summary }, "cost");
  for (const s of ["$3.00", "2 个会话", "按 API 价格估算", "Claude Code", "Codex", "占费用 83.3%", "每天费用", "<svg", "11月21日", "11月27日", "合计", "缓存节省", "明细", "opus", "有些记录没有价格"]) assert(cost.includes(s), s);
  const tokens = num({ status: "ready", summary }, "tokens");
  for (const s of ["处理的 token", "400", "按类型的 token", "未缓存的输入", "缓存读取", "按 provider", "每天处理的 token"]) assert(tokens.includes(s), s);
  assert(num({ status: "loading" }, "cost").includes("正在读取用量"));
  assert(num({ status: "error", error: "boom" }, "cost").includes("boom"));
  assert(num({ status: "ready", summary: { buckets: [] } }, "cost").includes("这段时间没有用量"));
  const screen = render(createElement(out.UsageScreen, { environmentIds: ["env", "vps"], now: NOW, onBack: () => {} }));
  for (const s of ["用量", "额度", "费用", "Token", 'data-t3="usage-limits"']) assert(screen.includes(s), s);
  assert.deepEqual([[...calls.limitsProps.selectedEnvironmentIds], calls.limitsProps.hiddenProviders.size, calls.limitsProps.now], [["env", "vps"], 0, NOW], "额度用 T3 自己的限制页，只给设置里没关掉的环境");
  assert(calls.lazy.some((src) => src.includes("loadLimits()")), "额度页按需加载 T3 的限制页模块");
  calls.lazyFails = true;
  assert(render(createElement(out.LimitsTab, { environmentIds: ["env"], now: NOW })).includes("找不到限制页"), "T3 换了模块时只有额度页报错，不连累整个菜单栏");
  calls.lazyFails = false;
  const limitsTab = out.LimitsTab({ environmentIds: ["env"], now: NOW });
  const click = (target) => {
    const e = { target, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
    limitsTab.props.onClickCapture(e);
    return [e.prevented, e.stopped];
  };
  const el = (popup) => ({ closest: (sel) => (popup && sel === ".cursor-pointer" ? {} : null) });
  assert.deepEqual([click(el(true)), click(el(false))], [[true, true], [false, false]], "点条不弹详情（弹框会跑到主窗口），别的按钮照常");
  assert(!screen.includes("24h") && calls.usageOpts === undefined, "打开用量页先看额度：不显示时间段，也还不查用量");
  assert(screen.indexOf("额度") < screen.indexOf("费用"), "额度排在最前");
  const data = render(createElement(out.UsageData, { range: "7d", metric: "cost", environmentIds: ["env", "vps"] }));
  assert(data.includes("$3.00"));
  assert.deepEqual(calls.usageOpts, { environmentIds: ["env", "vps"] }, "用量查设置里没关掉的那些环境");
  assert(render(createElement(out.UsageScreen, { environmentIds: [], allHidden: true, now: NOW, onBack: () => {} })).includes("没有选环境"));
  assert(render(createElement(out.SettingsBody)).includes("悬停预览最后回复"));
});

test("设置页：T3 设置里（有 ui）用 T3 原生组件，小窗里（没有 ui）用自己画的开关和分段按钮", () => {
  const { out, store } = loadBundle({ files: VIEWS, tail: TAIL });
  const seen = { Switch: [], Select: [] };
  const tag = (name, more) => (p) => {
    seen[name]?.push(p);
    return createElement(more ?? "div", { "data-ui": name }, p.title, p.description, p.control, p.children);
  };
  const ui = Object.fromEntries(["Section", "Row", "Switch", "Select", "SelectTrigger", "SelectValue", "SelectPopup", "SelectItem"].map((k) => [k, tag(k)]));
  const native = render(createElement(out.SettingsBody, { ui }));
  const count = (html, name) => html.split(`data-ui="${name}"`).length - 1;
  assert.deepEqual([count(native, "Section"), count(native, "Row"), count(native, "Switch"), count(native, "Select"), count(native, "SelectItem")], [2, 7, 5, 2, 6], "显示 + 环境两组，每个环境一个开关");
  assert(native.includes("本机") && native.includes("VPS"));
  assert(!native.includes("t3x-mb-toggle") && native.includes("会话排序") && native.includes("T3 顺序") && native.includes("拖出的顺序"));
  seen.Switch[0].onCheckedChange(false);
  seen.Select[0].onValueChange("recent");
  seen.Select[0].onValueChange("bogus");
  assert.deepEqual([store.pill, store.sort], [false, "recent"], "开关、下拉框写进扩展存储；认不出的选项不写");
  seen.Switch[4].onCheckedChange(false); // VPS
  assert.deepEqual(store.hiddenEnvironments, ["vps"], "存关掉的环境：新加的环境默认显示");
  seen.Switch[4].onCheckedChange(true);
  assert.deepEqual(store.hiddenEnvironments, []);
  const popover = render(createElement(out.SettingsBody));
  assert(popover.includes("t3x-mb-toggle") && popover.includes("t3x-mb-segments") && !popover.includes("data-ui=") && popover.includes("VPS"));
  const single = loadBundle({ files: VIEWS, tail: TAIL, environments: new Map([...ENVIRONMENTS].slice(0, 1)) });
  assert(!render(createElement(single.out.SettingsBody)).includes("本机"), "只有一个环境时不列环境");
  single.store.hiddenEnvironments = ["env"];
  assert(render(createElement(single.out.SettingsBody)).includes("本机"), "唯一的环境被关掉了也要列出来，能再打开");
});

(async () => {
  for (const [name, fn] of queue) {
    try {
      await fn();
      passed++;
    } catch (error) {
      console.error(`✗ ${name}\n`, error);
      process.exitCode = 1;
    }
  }
  console.log(`${passed}/${queue.length} passed`);
})();
