// 菜单栏会话：把 host.agent.useUsage() 的按天 / 按小时、provider、模型的用量汇总成用量页要的数字（纯函数，tests/test.cjs 直接测）。

// provider 的名字和颜色照 t3code-bar 的 providerStyles（标志在 provider-logos.js）
const PROVIDERS = {
  claude: { name: "Claude Code", color: "#d97757" },
  codex: { name: "Codex", color: "#f4f4f5" },
  grok: { name: "Grok Build", color: "#b0b0b0" },
  cursor: { name: "Cursor", color: "#8b8b8b" },
  opencode: { name: "OpenCode", color: "#5b9bbd" },
  antigravity: { name: "Antigravity", color: "#8c7bd1" },
  pi: { name: "Pi", color: "#4d9f8a" },
  muse: { name: "Muse Code", color: "#0866ff" },
  githubCopilot: { name: "GitHub Copilot", color: "#be62bb" },
};
const providerMeta = (p) => PROVIDERS[p] ?? { name: p, color: "#8b8b8b" };
const tokensOf = (b) => b.uncachedInput + b.cacheRead + b.cacheWrite + b.output;

/** 从 sinceDay 到 untilDay（含）的每一天，YYYY-MM-DD。 */
function daysBetween(since, until) {
  const out = [];
  const end = Date.parse(`${until}T00:00:00Z`);
  for (let d = Date.parse(`${since}T00:00:00Z`); Number.isFinite(d) && d <= end && out.length < 400; d += 864e5) out.push(new Date(d).toISOString().slice(0, 10));
  return out;
}

const HOUR_MS = 3600_000;

/** 按小时：T3 后台从 sinceTime 起每 60 分钟分一个桶（untilTime 不含），共 24 个。 */
function hoursFrom(sinceTime) {
  const since = Date.parse(sinceTime ?? "");
  return Number.isFinite(since) ? Array.from({ length: 24 }, (_, i) => new Date(since + i * HOUR_MS).toISOString()) : [];
}

/**
 * 汇总：总费用、总 token、会话数、各类 token、缓存省下的钱；按 provider 拆（按费用从高到低）；
 * series 是每天（24h 是从 sinceTime 起的每小时）各 provider 的值，metric 为 "cost" 或 "tokens"。
 * 会话数用 sources 里每个来源去重后的 distinctSessions：同一个会话跨天、跨模型会出现在几个桶里，桶里的 sessions 不能相加。
 */
function summarizeUsage(summary, { metric = "cost" } = {}) {
  const buckets = Array.isArray(summary?.buckets) ? summary.buckets : [];
  const hourly = Boolean(summary?.sinceTime);
  const periods = hourly ? hoursFrom(summary.sinceTime) : summary?.sinceDay && summary?.untilDay ? daysBetween(summary.sinceDay, summary.untilDay) : [];
  const dayIndex = new Map(periods.map((d, i) => [d, i]));
  const slotOf = hourly ? (b) => Math.floor((Date.parse(b.hourStart ?? "") - Date.parse(summary.sinceTime)) / HOUR_MS) : (b) => dayIndex.get(b.day);
  const totals = { cost: 0, tokens: 0, sessions: 0, uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, savings: 0, unpriced: false };
  const byModel = new Map(); // `${provider}|${model}` -> 这个模型的合计
  const byProvider = new Map();
  const cells = new Map(); // `${第几个时间段}|${provider}` -> 值
  for (const b of buckets) {
    const tokens = tokensOf(b);
    totals.cost += b.costUsd;
    totals.tokens += tokens;
    totals.uncached += b.uncachedInput;
    totals.cacheRead += b.cacheRead;
    totals.cacheWrite += b.cacheWrite;
    totals.output += b.output;
    totals.savings += b.cacheSavingsUsd;
    totals.unpriced ||= b.unpriced;
    const p = byProvider.get(b.provider) ?? { provider: b.provider, ...providerMeta(b.provider), cost: 0, tokens: 0, sessions: 0 };
    p.cost += b.costUsd;
    p.tokens += tokens;
    byProvider.set(b.provider, p);
    const mk = `${b.provider}|${b.model}`;
    const md = byModel.get(mk) ?? { provider: b.provider, model: b.model || "?", color: p.color, cost: 0, tokens: 0, unpriced: false };
    md.cost += b.costUsd;
    md.tokens += tokens;
    md.unpriced ||= b.unpriced;
    byModel.set(mk, md);
    const k = `${slotOf(b)}|${b.provider}`;
    cells.set(k, (cells.get(k) ?? 0) + (metric === "tokens" ? tokens : b.costUsd));
  }
  for (const src of Array.isArray(summary?.sources) ? summary.sources : []) {
    if (src.status === "missing") continue; // 和 T3 用量页一样：没找到的来源不算
    totals.sessions += src.distinctSessions;
    const p = byProvider.get(src.provider);
    if (p) p.sessions += src.distinctSessions;
  }
  const providers = [...byProvider.values()].sort((a, b) => b.tokens - a.tokens || b.cost - a.cost); // t3code-bar 按处理的 token 排
  for (const p of providers) {
    p.costShare = totals.cost > 0 ? p.cost / totals.cost : 0;
    p.tokenShare = totals.tokens > 0 ? p.tokens / totals.tokens : 0;
  }
  const series = providers.map((p) => ({ provider: p.provider, color: p.color, values: periods.map((_, i) => cells.get(`${i}|${p.provider}`) ?? 0) }));
  // 明细：按当前看的那项（费用或 token）从高到低
  const key = metric === "tokens" ? "tokens" : "cost";
  const models = [...byModel.values()].sort((a, b) => b[key] - a[key] || b.tokens - a.tokens);
  for (const md of models) md.share = totals[key] > 0 ? md[key] / totals[key] : 0;
  return { totals, providers, periods, hourly, series, models };
}

// ---------- 曲线图（坐标系 960×260，和 t3code-bar 的 chart.ts 一样：每个 provider 一条单调三次曲线，不堆叠） ----------
const CHART_W = 960;
const CHART_H = 260;

/** 纵轴刻度：把最大值向上取到 1、2、5 × 10^n 的整数倍，大约 4 格。 */
function niceScale(max) {
  if (!(max > 0)) return { max: 0, ticks: [0] };
  const raw = max / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const ratio = raw / power;
  const step = (ratio > 5 ? 10 : ratio > 2 ? 5 : ratio > 1 ? 2 : 1) * power;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step * 1e-6; v += step) ticks.push(v);
  return { max: top, ticks };
}

/** 过各点的单调三次曲线（Fritsch–Carlson），不会冲过相邻两点，返回 SVG path 的 d（不含收口）。 */
function smoothPath(points) {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  const sec = points.slice(1).map((p, i) => (p.x - points[i].x === 0 ? 0 : (p.y - points[i].y) / (p.x - points[i].x)));
  const m = points.map((_, i) => (i === 0 ? sec[0] : i === points.length - 1 ? sec.at(-1) : sec[i - 1] * sec[i] <= 0 ? 0 : (sec[i - 1] + sec[i]) / 2));
  sec.forEach((d, i) => {
    if (d === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      return;
    }
    const a = m[i] / d;
    const b = m[i + 1] / d;
    const sum = a * a + b * b;
    if (sum > 9) {
      const f = 3 / Math.sqrt(sum);
      m[i] = f * a * d;
      m[i + 1] = f * b * d;
    }
  });
  const r = (v) => Math.round(v * 100) / 100;
  return `M ${r(points[0].x)} ${r(points[0].y)} ${points
    .slice(1)
    .map((to, i) => {
      const from = points[i];
      const run = to.x - from.x;
      return `C ${r(from.x + run / 3)} ${r(from.y + (m[i] * run) / 3)}, ${r(to.x - run / 3)} ${r(to.y - (m[i + 1] * run) / 3)}, ${r(to.x)} ${r(to.y)}`;
    })
    .join(" ")}`;
}

/** 曲线图要画的：刻度（y 是 0–260 里的位置）、每个 provider 的线和填充、每一列的合计（悬停提示用）。 */
function chartModel(sum) {
  const n = sum.periods.length;
  const max = Math.max(0, ...sum.series.flatMap((s) => s.values));
  const scale = niceScale(max);
  const y = (v) => (scale.max === 0 ? CHART_H : CHART_H - (v / scale.max) * (CHART_H - 8));
  const x = (i) => (n < 2 ? 0 : (i * CHART_W) / (n - 1));
  const series = sum.series
    .map((s) => {
      const line = smoothPath(s.values.map((v, i) => ({ x: x(i), y: y(v) })));
      return { provider: s.provider, color: s.color, line, area: line && `${line} L ${CHART_W} ${CHART_H} L 0 ${CHART_H} Z`, total: s.values.reduce((a, b) => a + b, 0) };
    })
    .sort((a, b) => b.total - a.total);
  const columns = sum.periods.map((key, i) => ({ key, x: x(i), rows: sum.series.map((s) => ({ provider: s.provider, value: s.values[i] })), total: sum.series.reduce((a, s) => a + s.values[i], 0) }));
  return { ticks: scale.ticks.map((v) => ({ value: v, y: y(v) })), series, columns, max: scale.max };
}

/** 鼠标在横向 fraction（0–1）处时最近的那一列。 */
const nearestColumn = (fraction, count) => (count ? Math.round(Math.min(1, Math.max(0, fraction)) * (count - 1)) : null);

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const INTEGER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const money = (v) => (v > 0 && v < 0.01 ? "<$0.01" : USD.format(v));
/** 大数缩写，三位有效数字、去掉末尾的 0（t3code-bar 的 compact）：1.10T、842B、12.5K。 */
function compact(v) {
  for (const [scale, unit] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (Math.abs(v) < scale) continue;
    const n = v / scale;
    return n.toFixed(Math.abs(n) >= 100 ? 0 : Math.abs(n) >= 10 ? 1 : 2).replace(/\.0+$/, "") + unit;
  }
  return INTEGER.format(Math.floor(v + 0.5));
}
const percent = (v) => (v > 0 && v < 0.001 ? "<0.1%" : `${(v * 100).toFixed(1)}%`);

/** 横轴标签：按天是 11月27日 / NOV 27，按小时是这个桶开始的时刻（本地时区），比如 14:05。 */
function periodLabel(key, hourly, t) {
  const d = new Date(hourly ? key : `${key}T00:00:00Z`);
  if (hourly) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return t(`${d.getUTCMonth() + 1}月${d.getUTCDate()}日`, d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }).toUpperCase());
}

if (typeof module === "object" && module.exports) module.exports = { PROVIDERS, providerMeta, daysBetween, summarizeUsage, niceScale, smoothPath, chartModel, nearestColumn, money, compact, percent, periodLabel };
