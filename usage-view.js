// 菜单栏会话：小窗的用量页，版式照 t3code-bar。费用 / Token 来自 T3 用量页同一份数据（host.agent.useUsage，按 T3 里设的价格估算），
// 额度直接用 T3 用量页的「限制」页组件。两者都只算设置里没关掉的环境。
const RANGES = ["24h", "7d", "30d", "90d"];
const PLOT_H = 112; // 曲线图的高（像素），坐标系是 960×260
const TOKEN_TYPES = [
  ["uncached", ["未缓存的输入", "Uncached input"], 1],
  ["cacheRead", ["缓存读取", "Cache read"], 0.65],
  ["cacheWrite", ["缓存写入", "Cache write"], 0.4],
  ["output", ["输出", "Output"], 0.2],
];

const sessionsText = (n, t) => t(`${n.toLocaleString("en-US")} 个会话`, `${n.toLocaleString("en-US")} sessions`);

function Chart({ sum, metric, fmt }) {
  const t = host.t;
  const model = React.useMemo(() => chartModel(sum), [sum]);
  const [hover, setHover] = React.useState(null); // { x, y, w }：鼠标在图里的位置
  const tip = React.useRef(null);
  const n = model.columns.length;
  const col = hover ? model.columns[nearestColumn(hover.x / hover.w, n)] : null;
  const heading = metric === "tokens" ? (sum.hourly ? t("每小时处理的 token", "Hourly processed tokens") : t("每天处理的 token", "Daily processed tokens")) : sum.hourly ? t("每小时费用", "Hourly cost") : t("每天费用", "Daily cost");
  const tipW = tip.current?.offsetWidth ?? 130;
  const tipH = tip.current?.offsetHeight ?? 80;
  const name = (p) => providerMeta(p).name;
  return h(
    "section",
    { className: "t3x-mb-chart-section" },
    h("h2", null, heading),
    h(
      "div",
      { className: "t3x-mb-chart-layout" },
      h("div", { className: "t3x-mb-chart-axis" }, model.ticks.map((tick, i) => h("span", { key: i, style: { top: `${(tick.y / 260) * PLOT_H - 5.5}px` } }, tick.value === 0 ? "0" : fmt(tick.value)))),
      h(
        "div",
        {
          className: "t3x-mb-chart-plot",
          onMouseMove: (e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width });
          },
          onMouseLeave: () => setHover(null),
        },
        h(
          "svg",
          { viewBox: "0 0 960 260", preserveAspectRatio: "none", "aria-hidden": true },
          model.ticks.map((tick, i) => h("line", { key: `g${i}`, x1: 0, x2: 960, y1: tick.y, y2: tick.y, stroke: "#ffffff14", vectorEffect: "non-scaling-stroke" })),
          model.series.map((s) => (s.line ? h("g", { key: s.provider }, h("path", { d: s.area, fill: s.color, fillOpacity: 0.12 }), h("path", { d: s.line, fill: "none", stroke: s.color, strokeWidth: 2, strokeLinejoin: "round", vectorEffect: "non-scaling-stroke" })) : null)),
          col ? h("line", { x1: col.x, x2: col.x, y1: 0, y2: 260, stroke: "#ffffff40", vectorEffect: "non-scaling-stroke" }) : null,
        ),
        col
          ? h(
              "div",
              {
                className: "t3x-mb-chart-tooltip",
                ref: tip,
                style: {
                  left: Math.max(0, Math.min(hover.x + 12 + tipW <= hover.w ? hover.x + 12 : hover.x - 12 - tipW, hover.w - tipW)),
                  top: Math.max(0, Math.min(hover.y + 12 + tipH <= PLOT_H ? hover.y + 12 : hover.y - 12 - tipH, PLOT_H - tipH)),
                },
              },
              h("strong", null, periodLabel(col.key, sum.hourly, t)),
              col.rows.map((r) => h("div", { key: r.provider }, h("span", { className: "t3x-mb-tip-provider" }, h("i", { style: { background: providerMeta(r.provider).color } }), name(r.provider)), h("span", null, fmt(r.value)))),
              h("div", null, t("合计", "Total"), h("span", null, fmt(col.total))),
            )
          : null,
      ),
    ),
    n ? h("div", { className: "t3x-mb-chart-labels" }, [...new Set([0, Math.floor(n / 2), n - 1])].map((i) => h("span", { key: i }, periodLabel(model.columns[i].key, sum.hourly, t)))) : null,
  );
}

function Totals({ tok }) {
  const t = host.t;
  const rows = [
    [t("处理的 token", "Processed tokens"), compact(tok.tokens)],
    [t("缓存的输入", "Cached input"), compact(tok.cacheRead)], // 和 t3code-bar 一样只算缓存读取；缓存写入在下面的分类里
    [t("未缓存的输入", "Uncached input"), compact(tok.uncached)],
    [t("输出", "Output"), compact(tok.output)],
    [t("缓存节省", "Cache savings"), money(tok.savings)],
  ];
  return h("section", { className: "t3x-mb-totals" }, h("h2", null, t("合计", "Totals")), rows.map(([label, value]) => h("div", { key: label }, h("span", null, label), h("span", null, value))));
}

function Providers({ sum, metric }) {
  const t = host.t;
  const largest = Math.max(1, ...sum.providers.map((p) => p.tokens));
  return h(
    "section",
    { className: cx("t3x-mb-providers", metric === "tokens" && "is-tokens") },
    metric === "tokens" ? h("h2", null, t("按 provider", "By provider")) : null,
    sum.providers.map((p) =>
      h(
        "div",
        { key: p.provider, className: "t3x-mb-provider" },
        h(
          "div",
          { className: "t3x-mb-provider-heading" },
          metric === "cost" ? h("i", { style: { background: p.color } }) : null,
          h(ProviderLogo, { kind: p.provider }),
          h("span", { className: "t3x-mb-provider-name" }, p.name),
          metric === "cost" ? h("small", null, sessionsText(p.sessions, t)) : null,
          h("strong", null, metric === "cost" ? money(p.cost) : compact(p.tokens)),
          metric === "tokens" ? h("small", null, `· ${percent(p.tokenShare)}`) : null,
        ),
        metric === "cost" ? h("p", null, t(`占费用 ${percent(p.costShare)} · ${compact(p.tokens)} token`, `${percent(p.costShare)} of cost · ${compact(p.tokens)} tokens`)) : h("div", { className: "t3x-mb-share" }, h("span", { style: { width: `${(p.tokens / largest) * 100}%` } })),
      ),
    ),
  );
}

function TokenTypes({ tok }) {
  const t = host.t;
  const parts = TOKEN_TYPES.filter(([k]) => tok[k] > 0);
  if (!parts.length) return null;
  return h(
    "section",
    { className: "t3x-mb-breakdown" },
    h("h2", null, t("按类型的 token", "Tokens by type")),
    h("div", { className: "t3x-mb-breakdown-bar" }, parts.map(([k, , o]) => h("span", { key: k, style: { flexGrow: tok[k], opacity: o } }))),
    h("div", { className: "t3x-mb-breakdown-legend" }, parts.map(([k, label, o]) => h("div", { key: k }, h("i", { style: { opacity: o } }), h("span", null, t(...label)), h("strong", null, compact(tok[k]))))),
  );
}

function Models({ sum, metric }) {
  const t = host.t;
  const [all, setAll] = React.useState(false);
  const rows = all ? sum.models : sum.models.slice(0, 5);
  return h(
    "section",
    { className: "t3x-mb-models" },
    h("h2", null, t("明细", "Breakdown"), h("small", null, t("模型", "Model"))),
    h(
      "div",
      { className: "t3x-mb-model-list" },
      rows.map((m, i) =>
        h(
          "div",
          { key: `${m.provider}/${m.model}`, className: "t3x-mb-model" },
          h("span", { className: "t3x-mb-model-rank" }, i + 1),
          h(
            "div",
            { className: "t3x-mb-model-content" },
            h("div", { className: "t3x-mb-model-heading" }, h("span", { className: "t3x-mb-model-name", title: m.model }, m.model), h("strong", { className: cx(m.unpriced && m.cost === 0 && "is-muted") }, metric === "tokens" ? compact(m.tokens) : m.unpriced && m.cost === 0 ? t("未定价", "Unpriced") : money(m.cost))),
            h("div", { className: "t3x-mb-model-detail" }, h("div", null, h("span", { style: { width: `${m.share * 100}%`, background: m.color } })), h("span", null, `${percent(m.share)} · ${compact(m.tokens)}`)),
          ),
        ),
      ),
    ),
    sum.models.length > 5 ? h("button", { type: "button", className: "t3x-mb-model-toggle", onClick: () => setAll(!all) }, all ? t("收起", "Show less") : t(`显示全部 ${sum.models.length} 个模型`, `Show all ${sum.models.length} models`)) : null,
  );
}

function UsageNumbers({ usage, metric }) {
  const t = host.t;
  const sum = React.useMemo(() => summarizeUsage(usage.summary, { metric }), [usage.summary, metric]);
  if (usage.status === "loading" || (usage.status === "ready" && !usage.summary)) return h("div", { className: "t3x-mb-empty" }, h("strong", null, t("正在读取用量…", "Reading usage…")));
  if (usage.status === "unavailable") return h("div", { className: "t3x-mb-empty" }, h("strong", null, t("还不知道是哪个环境", "No environment yet")), h("p", null, t("先打开一个会话。", "Open a thread first.")));
  if (usage.status === "error") return h("div", { className: "t3x-mb-empty" }, h("strong", null, t("读不到用量", "Couldn’t read usage")), h("p", null, String(usage.error ?? "")));
  if (sum.models.length === 0) return h("div", { className: "t3x-mb-empty" }, h("strong", null, t("这段时间没有用量", "No usage in this period")));
  const tok = sum.totals;
  const fmt = metric === "tokens" ? compact : money;
  const note = tok.unpriced ? t("有些记录没有价格，实际费用比这里高", "Some records have no price, so the real cost is higher") : "";
  const hero = h(
    "section",
    { className: "t3x-mb-hero" },
    metric === "tokens" ? h("p", null, t("处理的 token", "Processed tokens")) : null,
    h("h1", null, metric === "tokens" ? compact(tok.tokens) : money(tok.cost)),
    h("p", null, sessionsText(tok.sessions, t), metric === "cost" ? t(" · 按 API 价格估算", " · API estimate") : null, metric === "cost" && note ? h("span", { className: "t3x-mb-unpriced", title: note, "aria-label": note }, h(Icon, { name: "info" })) : null, usage.refreshing ? h("span", { className: "t3x-mb-refreshing" }, " ↻") : null),
  );
  const chart = h(Chart, { sum, metric, fmt });
  return metric === "tokens"
    ? h(React.Fragment, null, hero, h(TokenTypes, { tok }), h(Totals, { tok }), h(Providers, { sum, metric }), chart, h(Models, { sum, metric }))
    : h(React.Fragment, null, hero, h(Providers, { sum, metric }), chart, h(Totals, { tok }), h(Models, { sum, metric }), note ? h("p", { className: "t3x-mb-notice" }, note) : null);
}

// 用量 hook 单独一个组件：只有切到费用 / Token 才订阅 T3 的用量数据
function UsageData({ range, metric, environmentIds }) {
  return h(UsageNumbers, { usage: host.agent.useUsage(range, { environmentIds }), metric });
}

const NO_HIDDEN_PROVIDERS = new Set(); // T3 的限制页用它当 memo 依赖：每次给同一个
// T3 用量页的「限制」页组件（参数 { selectedEnvironmentIds, hiddenProviders, now }）在哪个模块、叫什么。直接 import T3 自己的模块，
// 拿到的和 T3 用的是同一个实例；文件名带哈希、导出名是压缩后的字母，都跟着 T3 版本变，T3 升级时在最前面加一行。
// 按顺序试，前一个不存在就试下一个，新旧 T3 都能用。打开额度页时才加载
const LIMITS_MODULES = [
  ["/assets/usagePagePreferences-CMY9CT-f.js", "s"], // T3 0.1.18
  ["/assets/usagePagePreferences-CfHLxpes.js", "s"], // T3 0.1.17
  ["/assets/UsageAccessDialog-BxSJ598E.js", "a"], // T3 0.1.16
  ["/assets/UsageAccessDialog-f_soc5Ox.js", "a"], // T3 0.1.15
  ["/assets/UsageAccessDialog-COS1nskb.js", "a"], // T3 0.1.14
  ["/assets/UsageLimits-Dc1W_G1R.js", "r"], // T3 0.1.13
];
async function loadLimits(load = (src) => import(src)) {
  let last;
  for (const [src, name] of LIMITS_MODULES) {
    try {
      const m = await load(src);
      if (typeof m[name] === "function") return { default: m[name] };
      last = new Error(`${src} 里没有 ${name}`);
    } catch (error) {
      last = error;
    }
  }
  throw last;
}
const T3UsageLimits = React.lazy(() => loadLimits());

// T3 限制页里的条（.cursor-pointer）悬停、点击会弹出账号详情：弹框挂在 T3 主窗口的 body 上，不在小窗里（会“飞”到主窗口）。
// 悬停由 panel.css 的 pointer-events: none 挡掉，这里挡键盘回车触发的点击
const blockPopup = (e) => {
  if (!e.target?.closest?.(".cursor-pointer")) return;
  e.preventDefault();
  e.stopPropagation();
};

/** 额度页：直接用 T3 用量页的「限制」页组件，样式、数据和 T3 一致；只给设置里没关掉的环境。 */
function LimitsTab({ environmentIds, now }) {
  const t = host.t;
  const selected = React.useMemo(() => new Set(environmentIds), [environmentIds]);
  const loading = h("div", { className: "t3x-mb-empty" }, h("p", null, t("正在读取额度…", "Loading limits…")));
  const failed = h("div", { className: "t3x-mb-empty" }, h("p", null, t("这个 T3 版本里找不到限制页，请更新「菜单栏会话」扩展", "Can’t find the Limits tab in this T3 version. Update the Menu bar threads extension.")));
  return h("div", { className: "t3x-mb-limits", onClickCapture: blockPopup, onKeyDownCapture: (e) => (e.key === "Enter" || e.key === " ") && blockPopup(e) }, h(T3Boundary, { fallback: failed }, h(React.Suspense, { fallback: loading }, h(T3UsageLimits, { selectedEnvironmentIds: selected, hiddenProviders: NO_HIDDEN_PROVIDERS, now }))));
}

/** 用量页：头部（返回、时间段）、费用 / Token / 额度切换、内容。 */
function UsageScreen({ environmentIds, allHidden, now, onBack }) {
  const t = host.t;
  const stored = host.storage.use("usageRange", "7d");
  const range = RANGES.includes(stored) ? stored : "7d";
  const [tab, setTab] = React.useState("limits"); // 打开用量页先看额度
  return h(
    React.Fragment,
    null,
    h(Header, { title: t("用量", "Usage"), onBack }, tab === "limits" ? null : h(Segments, { className: "t3x-mb-periods", value: range, options: RANGES.map((r) => ({ id: r, label: r })), onChange: (r) => host.storage.set("usageRange", r) })),
    h(
      "div",
      { className: "t3x-mb-tab-bar" },
      h(Segments, {
        className: "t3x-mb-tabs",
        value: tab,
        onChange: setTab,
        options: [
          { id: "limits", label: t("额度", "Limits") },
          { id: "cost", label: t("费用", "Cost") },
          { id: "tokens", label: "Token" },
        ],
      }),
    ),
    h(
      "main",
      { className: "t3x-mb-usage t3x-mb-scroll" },
      allHidden
        ? h("div", { className: "t3x-mb-empty" }, h("strong", null, t("没有选环境", "No environments selected")), h("p", null, t("到设置里打开至少一个环境。", "Turn on at least one environment in Settings.")))
        : tab === "limits"
          ? h(LimitsTab, { environmentIds, now })
          : h(UsageData, { range, metric: tab, environmentIds }),
    ),
  );
}
