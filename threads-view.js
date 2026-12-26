// 菜单栏会话：小窗的会话列表，行的版式照 t3code-bar：第一行项目徽标、项目名，右边是状态（或多久前）；
// 第二行标题；有分支时第三行是分支；provider 标记在标题或分支那行的右边。鼠标停半秒（或用方向键选中）展开最后回复。
const HOVER_MS = 500;
const PROVIDER_MARK = { grok: "GK" }; // 没有标志的（其他的在 provider-logos.js）
const DRIVER_TO_KIND = { claudeAgent: "claude", anthropic: "claude" };
// 标题调暗的行：没在做什么的，和 agent 手上还有事的（t3code-bar 的 in-flight：运行中、待批准、待回答）
const RECEDED = new Set(["settled", "working", "approval", "input"]);

/** 会话用的是哪家：先按 harness 实例的 driver，认不出再按模型名猜（t3code-bar 的 resolveProvider）。 */
function providerKind(th, providers) {
  const p = providers.find((x) => x?.instanceId === th.instanceId);
  const driver = p?.driver ? DRIVER_TO_KIND[p.driver] ?? p.driver : null;
  if (driver && (PROVIDER_LOGOS[driver] || PROVIDER_MARK[driver])) return driver;
  const m = String(th.model ?? "").toLowerCase();
  if (/claude|sonnet|opus|haiku/.test(m)) return "claude";
  if (/gpt|codex|^o[34]/.test(m)) return "codex";
  if (/grok/.test(m)) return "grok";
  if (/gemini/.test(m)) return "antigravity";
  return null;
}

const replyAt = (reply) => {
  const v = Date.parse(reply?.at ?? "");
  return Number.isFinite(v) ? v : null;
};

function Monogram({ title }) {
  const b = projectBadge(title);
  return h("span", { className: "t3x-mb-badge", style: { color: b.color, backgroundColor: `${b.color}24` }, "aria-hidden": true }, b.text);
}

// T3 自己的图标组件，直接 import T3 的模块。文件名和导出名跟着 T3 版本变（同 usage-view.js 的 LIMITS_MODULES），别的版本里找不到时用这里自己画的。
const T3_ICONS_MODULES = [
  ["/assets/PierreEntryIcon-DWjsIoyw.js", { project: "Is", provider: "ml" }], // T3 0.1.18
  ["/assets/PierreEntryIcon-CBgEP0BP.js", { project: "As", provider: "vi" }], // T3 0.1.17
];
async function loadT3Icon(kind, Fallback, load = (src) => import(src)) {
  for (const [src, names] of T3_ICONS_MODULES) {
    const m = await load(src).catch(() => null);
    if (m?.[names[kind]]) return { default: m[names[kind]] };
  }
  console.warn("[menubar] 找不到 T3 的图标组件，用自己画的");
  return { default: Fallback };
}
// 参数 { project, className }：在 T3 里设的图标、仓库里的 favicon 都由它画，都没有时画字母缩写
const T3ProjectIcon = React.lazy(() => loadT3Icon("project", ({ project }) => h(Monogram, { title: project.title })));
// ACP Registry 里的智能体各有各的图标（T3 按 iconUrl 下载并缓存）
const T3ProviderIcon = React.lazy(() => loadT3Icon("provider", () => h(ProviderLogo, { kind: "acpRegistry" })));

/** T3 的组件（图标、限制页）加载不到或出错时（别的版本里换了模块或导出）只换掉这一处，不然整个菜单栏都会被宿主卸掉。加载时也先画 fallback。 */
class T3Boundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    const { fallback, children } = this.props;
    return this.state.failed ? fallback : h(React.Suspense, { fallback }, children);
  }
}

/** 项目图标：project.t3 是 T3 的项目数据（web.js 的 t3Project），没有时画字母缩写。 */
function ProjectBadge({ project, fallback }) {
  if (project?.scratch) return h("span", { className: "t3x-mb-badge is-none" }, h(Icon, { name: "noProject", strokeWidth: 1.4 }));
  const monogram = h(Monogram, { title: project?.title ?? fallback });
  if (!project?.t3) return monogram;
  // dark：小窗固定是黑底，T3 用浅色主题时也要用深色配色
  return h("span", { className: "t3x-mb-project-icon dark", "aria-hidden": true }, h(T3Boundary, { fallback: monogram }, h(T3ProjectIcon, { project: project.t3, className: "size-4" })));
}

/** ACP Registry 里的智能体给 T3 图标组件的参数，其他是 null。图标照 T3 的规则：先看实例配置里的，本机自己加的（source: local）没有图标。 */
function acpAgent(providers, { environmentId, instanceId }) {
  const p = providers.find((x) => x?.driver === "acpRegistry" && x.instanceId === instanceId);
  if (!p) return null;
  const c = host.t3.get(host.t3.atoms.server.settingsValueAtom(environmentId))?.providerInstances?.[instanceId]?.config;
  return { driverKind: p.driver, displayName: p.displayName ?? "", ...(c?.source === "local" ? {} : { acpRegistryAgentId: c?.agentId, acpRegistryIconUrl: c?.registryIconUrl?.trim() || p.iconUrl }) };
}

/** acp 见 acpAgent。 */
function ProviderMark({ kind, model, acp }) {
  if (!kind && !model) return null;
  if (acp) return h("span", { className: "t3x-mb-provider-icon dark", title: acp.displayName || model || undefined }, h(T3Boundary, { fallback: h(ProviderLogo, { kind }) }, h(T3ProviderIcon, { ...acp, iconClassName: "size-3.5" })));
  if (PROVIDER_LOGOS[kind]) return h("span", { className: "t3x-mb-provider-icon", title: model ?? undefined }, h(ProviderLogo, { kind }));
  return h("span", { className: "t3x-mb-provider-mark", title: model ?? undefined }, kind ? PROVIDER_MARK[kind] : "·");
}

function ThreadRow({ item, project, env, provider, acp, selected, expanded, reply, now, onOpen, onFocus, onEnter, onLeave }) {
  const t = host.t;
  const { th, status } = item;
  const st = statusText(status, now, t);
  const mark = h(ProviderMark, { kind: provider, model: th.model, acp });
  // 其他环境的会话宿主读不到回复：展开时订阅 T3 的会话详情（T3 打开会话时读的那个），收起就取消
  const detailAtom = React.useMemo(() => (expanded && env ? host.t3.atoms.threadState(th.environmentId, th.threadId) : null), [expanded, !!env, th.environmentId, th.threadId]);
  const detail = host.t3.useAtom(detailAtom);
  const remoteReply = React.useMemo(() => (env ? lastReply(detail) : null), [env, detail]);
  const last = env ? remoteReply : reply;
  const at = replyAt(last);
  const preview = expanded && last?.text ? previewText(last.text, t) : "";
  const error = expanded && !preview && status.kind === "failed" ? status.error : "";
  const receded = RECEDED.has(status.kind);
  return h(
    "div",
    { className: cx("t3x-mb-thread", selected && "is-selected"), "data-status": status.kind, "data-receded": receded || undefined, onMouseEnter: onEnter, onMouseLeave: onLeave },
    h(
      "button",
      { type: "button", className: "t3x-mb-thread-row", onClick: onOpen, onFocus, "aria-current": selected || undefined },
      h(
        "div",
        { className: "t3x-mb-project-line" },
        env ? h("span", { className: "t3x-mb-env", role: "img", "aria-label": env.label, "data-label": env.label }, h(Icon, { name: "server" })) : null,
        h(ProjectBadge, { project, fallback: th.title }),
        th.pinned ? h(Pin) : null,
        h("span", { className: "t3x-mb-project-title" }, project?.scratch ? t("无项目", "No project") : project?.title ?? ""),
        th.sideChat ? h("span", { className: "t3x-mb-side" }, t("· 侧聊", "· Side chat")) : null,
        status.kind === "settled"
          ? h("time", null, st.detail)
          : h("span", { className: cx("t3x-mb-status", `t3x-mb-s-${status.kind}`), title: status.kind === "failed" ? status.error : undefined }, h(Icon, { name: status.kind }), st.label, st.detail ? h("small", null, st.detail) : null),
      ),
      h("div", { className: "t3x-mb-title-line" }, h("div", { className: "t3x-mb-thread-title" }, th.title), th.branch ? null : mark),
      th.branch ? h("div", { className: "t3x-mb-branch-line" }, h("span", { className: "t3x-mb-branch" }, th.branch), mark) : null,
    ),
    preview || error
      ? h(
          "div",
          { className: cx("t3x-mb-preview", error && "is-error"), role: "tooltip" },
          h("p", null, preview || error),
          error ? null : h("time", null, at ? `${t("最后回复", "Last reply")} · ${ago(at, now, t)}` : t("最后回复", "Last reply")),
        )
      : null,
  );
}

function EmptyThreads() {
  const t = host.t;
  return h("div", { className: "t3x-mb-empty" }, h("strong", null, t("收件箱是空的", "Your inbox is clear")), h("p", null, t("还没有会话。", "No threads yet.")));
}

/** list：要画的行（所有环境的）；replies：{ [threadId]: { text, at } }；active：小窗开着（才接键盘）。onOpen 收 rowKey。 */
function ThreadsView({ list, projects, envs, providersByEnv, replies, now, prefs, active, onOpen }) {
  const [sel, setSel] = React.useState(-1);
  const [expandedKey, setExpandedKey] = React.useState(null);
  const timer = React.useRef(null);
  const listRef = React.useRef(null);
  const byProject = React.useMemo(() => new Map(projects.map((p) => [`${p.environmentId}\n${p.projectId}`, p])), [projects]);
  const keys = list.map((x) => rowKey(x.th));
  const keysRef = React.useRef(keys);
  keysRef.current = keys;
  const selRef = React.useRef(sel);
  selRef.current = sel;
  const clearTimer = () => clearTimeout(timer.current);
  React.useEffect(() => clearTimer, []);
  React.useEffect(() => {
    if (active) return;
    clearTimer(); // 悬停定时器还在走的话，收起后会把行又展开（远端行就会一直订阅会话详情）
    setSel(-1); // 收起后再打开从头来
    setExpandedKey(null);
  }, [active]);
  React.useEffect(() => {
    const doc = listRef.current?.ownerDocument;
    if (!active || !doc) return undefined;
    const onKey = (e) => {
      const n = keysRef.current.length;
      if (n === 0) return;
      const s = selRef.current;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const next = stepSelection(s, n, e.key);
        setSel(next);
        // Tab 进了列表、焦点在某一行上时跟着移过去：回车由获得焦点的按钮处理，不移的话会打开原来那行
        if (doc.activeElement?.classList?.contains("t3x-mb-thread-row")) listRef.current?.querySelectorAll(".t3x-mb-thread-row")[next]?.focus();
        if (prefs.hoverPreview) setExpandedKey(keysRef.current[next]); // 键盘选中直接展开，不等半秒
      } else if (e.key === "Enter" && s >= 0 && s < n && !e.target?.closest?.("button, a, input, select, textarea")) {
        // 焦点在按钮（底部的用量、设置，或者 Tab 到的会话行）上时让它自己处理回车
        e.preventDefault();
        onOpen(keysRef.current[s]);
      }
    };
    doc.addEventListener("keydown", onKey);
    return () => doc.removeEventListener("keydown", onKey);
  }, [active, prefs.hoverPreview, onOpen, keys.length > 0]); // 列表从空变有时 listRef 才有
  React.useEffect(() => {
    listRef.current?.querySelector(".t3x-mb-thread.is-selected")?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  return h(
    "main",
    { className: "t3x-mb-threads t3x-mb-scroll", ref: listRef },
    list.length === 0
      ? h(EmptyThreads)
      : list.map((item, i) => {
          const id = rowKey(item.th);
          const env = remoteEnvironment(envs, item.th.environmentId);
          const found = providersByEnv instanceof Map ? providersByEnv.get(item.th.environmentId) : null;
          const providers = Array.isArray(found) ? found : [];
          return h(ThreadRow, {
            key: id,
            item,
            env,
            project: byProject.get(`${item.th.environmentId}\n${item.th.projectId}`),
            provider: providerKind(item.th, providers),
            acp: acpAgent(providers, item.th),
            selected: i === sel,
            expanded: active && prefs.hoverPreview && expandedKey === id,
            // replies 按 threadId 取、只有本机环境的：其他环境的行自己读 T3 的会话详情，不拿本机同 id 那条
            reply: env ? undefined : replies[item.th.threadId],
            now,
            onOpen: () => onOpen(id),
            onFocus: () => setSel(i),
            onEnter: () => {
              setSel(i);
              clearTimer();
              if (prefs.hoverPreview) timer.current = setTimeout(() => setExpandedKey(id), HOVER_MS);
            },
            onLeave: () => {
              clearTimer();
              setExpandedKey((k) => (k === id ? null : k));
            },
          });
        }),
  );
}
