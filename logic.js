// 菜单栏会话：会话状态、排序、时间、项目徽标和回复预览（纯函数，tests/test.cjs 直接测）。
// 状态的种类、颜色和项目徽标的规则照 t3code-bar（MIT，见 THIRD_PARTY_NOTICES.md）。

const RUN_ACTIVE = new Set(["preparing", "starting", "running"]);
const RUN_WAITING = new Set(["queued", "waiting"]);
const DONE_FRESH_MS = 24 * 3600_000; // 跑完 24 小时内、你还没看过的才算“完成”
// 菜单栏取哪种状态：t3code-bar 的 ThreadStatus::priority（排队中、没在做什么的是 0，不参与；出错和限额同一级）
const PRIORITY = { approval: 8, input: 7, working: 5, failed: 4, limited: 4, done: 1 };
const ATTENTION = new Set(["approval", "input", "limited", "failed"]); // 要你处理：菜单栏画胶囊
// “要你处理的在前”排序：急的在前（批准、回答、限额、出错、运行、排队、刚完成、没事）
const KIND_ORDER = { approval: 0, input: 1, limited: 2, failed: 3, working: 4, waiting: 5, done: 6, settled: 7 };
const ORDER_DIGITS = 10;
const ORDER_MAX = 26 ** ORDER_DIGITS - 1;
const MAX_ROWS = 30;
// 项目徽标的调色板（t3code-bar 的 projectPalette）
const PROJECT_PALETTE = ["#9ca3af", "#f87171", "#fb923c", "#fbbf24", "#facc15", "#a3e635", "#4ade80", "#34d399", "#2dd4bf", "#22d3ee", "#38bdf8", "#60a5fa", "#818cf8", "#a78bfa", "#c084fc", "#e879f9", "#f472b6", "#fb7185"];

/** 一行会话的键：列表里有所有环境的会话，id 只在环境里唯一。 */
const rowKey = (th) => `${th.environmentId}\n${th.threadId}`;

/** T3 的时间可能是 ISO 字符串、Date 或 Effect 的 DateTime（epochMilliseconds）：统一成 ISO 字符串（和宿主一样），认不出是 null。 */
function isoTime(v) {
  const t = typeof v === "string" ? Date.parse(v) : v instanceof Date ? v.getTime() : typeof v === "number" ? v : typeof v?.epochMilliseconds === "number" ? v.epochMilliseconds : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** 设置里列的环境（presentationsAtom 里登记的）：本机主环境在前，其余按名字；认不出时是空的。 */
function environmentOptions(presentations) {
  if (!(presentations instanceof Map)) return [];
  return [...presentations]
    .map(([id, p]) => {
      const target = p?.entry?.target;
      return { id, label: (typeof target?.label === "string" && target.label.trim()) || id, primary: target?._tag === "PrimaryConnectionTarget" };
    })
    .sort((a, b) => b.primary - a.primary || a.label.localeCompare(b.label));
}

/** 用量和额度看哪些环境：设置里没关掉的。 */
function usageScope(presentations, hidden) {
  const off = Array.isArray(hidden) ? hidden : [];
  const all = environmentOptions(presentations);
  const envs = all.filter((e) => !off.includes(e.id));
  // allHidden：登记了环境但全被关掉（用量页提示去设置里打开，而不是“先打开一个会话”）
  return { environmentIds: envs.map((e) => e.id), allHidden: envs.length === 0 && all.length > 0 };
}

/**
 * T3 会话详情 atom（host.t3.atoms.threadState）的值里最后一条说完的 agent 回复：{ text, at }，还没读出来、没有回复是 null。
 * 跳过还在输出的（streaming），和本机回复（宿主读数据库时只取说完的）一样。
 * 值是 Result，成功时 value.data 是 Option<会话详情>，详情的 messages 是 [{ role, text, updatedAt, … }]。
 */
function lastReply(result) {
  const data = result?._tag === "Success" ? result.value?.data : null;
  const messages = data?._tag === "Some" ? data.value?.messages : null;
  const m = Array.isArray(messages) ? messages.findLast((x) => x?.role === "assistant" && x.streaming !== true && typeof x.text === "string" && x.text.trim()) : null;
  return m ? { text: m.text, at: isoTime(m.updatedAt ?? m.createdAt) } : null;
}

/**
 * 会话不在主环境时行里标出来（t3code-bar 也只标不是本机的）：返回 { label }，主环境的、认不出的是 null。
 * presentations 是 T3 的 presentationsAtom（Map<环境 id, { entry: { target: { _tag, label } } }>），主环境的 target 是 PrimaryConnectionTarget。
 * 不一定在别的机器上：T3 把本机多开的后台也登记成 BearerConnectionTarget。
 */
function remoteEnvironment(presentations, environmentId) {
  const target = presentations instanceof Map ? presentations.get(environmentId)?.entry?.target : undefined;
  if (typeof target?._tag !== "string" || target._tag === "PrimaryConnectionTarget") return null;
  return { label: typeof target.label === "string" && target.label.trim() ? target.label : environmentId };
}

const ms = (iso) => {
  const v = Date.parse(iso ?? "");
  return Number.isFinite(v) ? v : null;
};

/**
 * 认出侧聊（标上 sideChat），并把它们的“等你处理”从主会话那行拿掉：T3 把子会话的待批准、待回答都算到上级会话头上，侧聊有自己的一行，不用再算一次。
 * familyOf(th)：子会话的 { sideChat, parent: 上级的 rowKey }，还没读出来是 null；ownNeeds(th)：会话自己（不含子会话）在等什么，读不出来是 undefined。
 */
// shortcut: 还有别的子会话在等、或者数据没读全时，主会话照旧提示（可能和侧聊重复，但不会漏）；T3 按会话分开给出是谁在等后再细分
function splitSideChats(threads, familyOf, ownNeeds) {
  const moved = new Set(); // 有侧聊在自己那行提示的上级
  const kept = new Set(); // 有别的子会话在等的上级
  let unknown = false;
  const marked = threads.map((th) => {
    if (!th.child) return th;
    const family = familyOf(th);
    if (th.needs && !family) unknown = true;
    if (th.needs && family) (family.sideChat && !th.archived && !th.settled ? moved : kept).add(family.parent);
    return family?.sideChat ? { ...th, sideChat: true } : th;
  });
  if (unknown) return marked;
  return marked.map((th) => {
    const key = rowKey(th);
    const needs = moved.has(key) && !kept.has(key) ? ownNeeds(th) : undefined;
    return needs === undefined ? th : { ...th, needs };
  });
}

/**
 * 一个会话现在是什么状态；归档、收尾了的、稍后提醒中的、子会话（子代理、委派出来的）返回 null（T3 侧栏和 t3code-bar 都不列，
 * 子会话等你时 T3 会算到它的上级会话头上），没在做什么的是 settled（标题调暗、右边写多久前）。
 * 侧聊（sideChat，见 splitSideChats）没在做什么时返回 null，不占地方。
 */
function threadStatus(th, now, showDone = true) {
  if (!th || th.archived || th.settled || (th.child && !th.sideChat)) return null;
  if (th.needs === "approval") return { kind: "approval" };
  if (th.needs === "input") return { kind: "input" };
  const done = ms(th.lastRunCompletedAt);
  const seen = ms(th.lastVisitedAt);
  // T3 打开过会话后 lastError 还在，要自己比（T3 侧栏也是这么比的）；不是这一轮失败的错误一直算
  const error = th.lastRunStatus === "failed" && done !== null && seen !== null && seen >= done ? null : th.lastError;
  // shortcut: 出错就算“又要你处理”，不比较出错和设稍后提醒的先后；T3 把 snoozedAt 交出来后再按它比
  const snoozed = ms(th.snoozedUntil);
  if (snoozed !== null && snoozed > now && !error) return null;
  const reset = ms(th.limitResetAt);
  if (reset !== null && reset > now) return { kind: "limited", until: reset };
  if (RUN_WAITING.has(th.runStatus)) return { kind: "waiting" };
  if (th.running || RUN_ACTIVE.has(th.runStatus)) return { kind: "working", since: ms(th.runStartedAt) };
  if (error) return { kind: "failed", error: String(error) };
  if (showDone && th.lastRunStatus === "completed") {
    if (done !== null && now - done < DONE_FRESH_MS && (seen === null || seen < done)) return { kind: "done", at: done };
  }
  return th.sideChat ? null : { kind: "settled", at: ms(th.updatedAt) };
}

/** T3 的手动活动顺序键：有 activeOrderKey 用它；没有时按 max(创建, 取消收尾) 合成一个，新的在前（T3 entities 里的同一算法）。 */
function activeKey(th) {
  if (th.activeOrderKey != null) return th.activeOrderKey;
  let n = ORDER_MAX - Math.min(Math.max(0, ms(th.createdAt) ?? 0, ms(th.unsettledAt) ?? 0), ORDER_MAX);
  let s = "";
  for (let i = 0; i < ORDER_DIGITS; i++) {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return `0${s}n`;
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * t3code-bar 的顺序（它按 T3 的手动排序键排）：置顶的在前（有置顶顺序的按它，没有的新建的在前），其余按活动顺序；最后按 id。
 * T3 侧栏开着“进行中”分区或按项目分组时，它自己的显示顺序会不一样。
 */
function sidebarOrder(a, b) {
  if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
  if (!a.pinned) return cmp(activeKey(a), activeKey(b)) || a.threadId.localeCompare(b.threadId);
  const [x, y] = [a.pinOrderKey ?? null, b.pinOrderKey ?? null];
  if (x !== null && y !== null) return cmp(x, y) || a.threadId.localeCompare(b.threadId);
  if (x !== null || y !== null) return x !== null ? -1 : 1;
  return (ms(b.createdAt) ?? 0) - (ms(a.createdAt) ?? 0) || a.threadId.localeCompare(b.threadId);
}

/** 最近一次有动静的时间：更新、开始运行、跑完、创建里最晚的。 */
// 在跑的会话每有输出 updatedAt 就变：按开始运行的时间算，不然几个在跑的会话会跟着输出来回换位置
const recentAt = (th) =>
  th.running || RUN_ACTIVE.has(th.runStatus)
    ? Math.max(ms(th.runStartedAt) ?? 0, ms(th.createdAt) ?? 0)
    : Math.max(ms(th.updatedAt) ?? 0, ms(th.runStartedAt) ?? 0, ms(th.lastRunCompletedAt) ?? 0, ms(th.createdAt) ?? 0);
const byRecent = (a, b) => recentAt(b) - recentAt(a) || a.threadId.localeCompare(b.threadId);

// 设置里的“会话排序”：status 要你处理的在前（默认），recent 置顶在前、其余最近有动静的在前，manual 是 T3 的手动顺序（和 t3code-bar 一样）
const ORDERS = {
  manual: (a, b) => sidebarOrder(a.th, b.th),
  recent: (a, b) => !!b.th.pinned - !!a.th.pinned || byRecent(a.th, b.th),
  status: (a, b) => KIND_ORDER[a.status.kind] - KIND_ORDER[b.status.kind] || byRecent(a.th, b.th),
};

/** 要列出的会话，按 sort（ORDERS 的键，认不出按 status）排。全部返回（菜单栏的数量按全部算），小窗只画前 MAX_ROWS 个。 */
function listThreads(threads, now, showDone = true, sort = "status") {
  return (Array.isArray(threads) ? threads : [])
    .map((th) => ({ th, status: threadStatus(th, now, showDone) }))
    .filter((x) => x.status)
    .sort(ORDERS[sort] ?? ORDERS.status);
}

/**
 * 菜单栏上显示什么：优先级最高的那种状态（top，都没事时 null）和个数（在跑时是在跑的个数，要你处理时是同一级的个数，完成不数）；
 * attention 表示要你处理（画彩色胶囊），count 是要你处理的总数，running 是在跑的个数。
 */
function menuBarState(list) {
  let top = null;
  for (const x of list) if ((PRIORITY[x.status.kind] ?? 0) > (PRIORITY[top] ?? 0)) top = x.status.kind;
  const running = list.filter((x) => x.status.kind === "working").length;
  const attention = ATTENTION.has(top);
  return {
    top,
    topCount: top === "working" ? running : attention ? list.filter((x) => PRIORITY[x.status.kind] === PRIORITY[top]).length : 0,
    attention,
    count: list.filter((x) => ATTENTION.has(x.status.kind)).length,
    running,
  };
}

/** 方向键选下一个：↓ 往下、↑ 往上，两头绕回；还没选（-1）时 ↑ 选最后一个。 */
const stepSelection = (s, n, key) => (key === "ArrowDown" ? (s + 1) % n : s <= 0 ? n - 1 : s - 1);

/** 短时长：不到 1 分钟、N 分钟、N 小时、N 天（列表里地方小，只取最大的单位）。 */
function duration(d, t) {
  const m = Math.max(0, Math.floor(d / 60_000));
  if (m < 1) return t("不到 1 分钟", "<1m");
  if (m < 60) return t(`${m} 分钟`, `${m}m`);
  const h = Math.floor(m / 60);
  if (h < 48) return t(`${h} 小时`, `${h}h`);
  return t(`${Math.floor(h / 24)} 天`, `${Math.floor(h / 24)}d`);
}

const ago = (at, now, t) => (now - at < 60_000 ? t("刚刚", "just now") : t(`${duration(now - at, t)}前`, `${duration(now - at, t)} ago`));

/** 状态标签的文字：标签 + 补充（运行了多久、多久后恢复额度）；settled 只有补充（多久前）。 */
function statusText(status, now, t) {
  switch (status.kind) {
    case "approval":
      return { label: t("待批准", "Approval"), detail: "" };
    case "input":
      return { label: t("待回答", "Input"), detail: "" };
    case "limited":
      return { label: t("限额", "Limited"), detail: status.until ? `· ${duration(status.until - now, t)}` : "" };
    case "working":
      return { label: t("运行中", "Working"), detail: status.since ? duration(now - status.since, t) : "" };
    case "waiting":
      return { label: t("排队中", "Waiting"), detail: "" };
    case "failed":
      return { label: t("出错", "Failed"), detail: "" };
    case "done":
      return { label: t("完成", "Done"), detail: "" };
    default:
      return { label: "", detail: status.at ? duration(now - status.at, t) : "" };
  }
}

/** 项目徽标：两个字的缩写（t3code-bar 的 projectMonogram）和按名字固定的颜色。 */
function projectBadge(title) {
  const s = String(title ?? "").normalize("NFC").trim();
  const words = s.match(/[\p{L}\p{N}]+/gu) ?? [];
  let text = "PR";
  if (words.length) {
    const first = [...words[0]];
    const second = first.slice(1).find((c) => /\p{N}/u.test(c)) ?? (words.length > 1 ? [...words.at(-1)][0] : first.at(-1)) ?? first[0];
    // 中文名取前两个字（“宿主项目” -> 宿主），按首尾取会得到“宿目”
    text = /\p{Script=Han}/u.test(first[0]) ? first.slice(0, 2).join("") : [...(first[0] + second).toUpperCase()].slice(0, 2).join("");
  }
  let hash = 0;
  for (const ch of s.toLocaleLowerCase("en-US") || "project") hash = (hash * 31 + ch.codePointAt(0)) % PROJECT_PALETTE.length;
  return { text, color: PROJECT_PALETTE[hash] };
}

/** 回复预览：代码块换成占位，去掉行首的标题、引用记号和成对的强调、行内代码记号（正文里的 _ # > 不动），最多 600 字。 */
function previewText(text, t) {
  const plain = String(text ?? "")
    .replace(/```[\s\S]*?(?:```|$)/g, t("[代码]", "[code]"))
    .replace(/^[ \t]{0,3}(?:#{1,6}|>)[ \t]?/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  return plain.length > 600 ? `${plain.slice(0, 599)}…` : plain;
}

if (typeof module === "object" && module.exports) module.exports = { rowKey, splitSideChats, remoteEnvironment, environmentOptions, usageScope, lastReply, stepSelection, threadStatus, listThreads, menuBarState, duration, ago, statusText, projectBadge, previewText, MAX_ROWS, ATTENTION };
