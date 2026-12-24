// 菜单栏会话：菜单栏上一个图标（右下角是最靠前那种状态的颜色），有会话等你时旁边加状态胶囊；点开是一个小窗：
// 会话列表（悬停看最后回复、点一下打开）、用量页（费用 / Token / 额度）和设置页，版式照 t3code-bar。
// 会话状态来自聊天视图（chat.overlay），离开会话视图时退回一个只有“打开 T3 Code”的菜单。
const PANEL_W = 320;
const DETACH_MS = 1500; // 换会话时 overlay 会卸载再挂上：等一会儿再退回菜单，免得小窗被关掉重开
let popSize = { width: PANEL_W, height: 420 }; // 小窗现在的大小：每次 set 都要带上（主进程按 set 的为准）
let lastSpec = "";
let disposed = false;
let detachTimer = null;
let detached = true; // 没有会话视图在维护图标（点开是原生菜单）

function apply(spec) {
  if (disposed) return;
  const key = JSON.stringify(spec);
  if (key === lastSpec) return; // 每次渲染都会算一遍：内容没变就不打扰主进程
  lastSpec = key;
  host.tray.set(spec).catch((error) => {
    if (lastSpec === key) lastSpec = ""; // 同样的内容下次还会再试
    console.error("[menubar]", error);
  });
}

// 右键菜单 / 没有会话视图时的菜单：点了主进程会把 T3 窗口提到前面，扩展不用处理
const openItem = () => ({ id: "open", label: host.t("打开 T3 Code", "Open T3 Code") });
// 没有会话视图时：点图标是原生菜单
const detachedSpec = () => ({
  icon: trayIcon(host.storage.get("trayTheme", "auto")), // 自动时宿主按菜单栏、任务栏的深浅挑，变了宿主重画
  template: false,
  tooltip: host.t("打开一个会话后，这里会列出会话", "Open a thread to list threads here"),
  items: [openItem(), { id: "hint", label: host.t("打开一个会话后，这里会列出会话", "Open a thread to list threads here"), disabled: true, separatorBefore: true }],
});

function useNow(ms) {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

function Panel({ list, projects, envs, providersByEnv, usage, replies, now, prefs, popover, onOpen }) {
  const t = host.t;
  const [view, setView] = React.useState("threads");
  const ref = React.useRef(null);
  React.useEffect(() => {
    if (!popover.open) setView("threads");
  }, [popover.open]);
  // 量出面板的实际高度，让小窗跟着变
  React.useLayoutEffect(() => {
    const el = ref.current;
    const win = el?.ownerDocument.defaultView;
    if (!win) return undefined;
    const report = () => {
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height === popSize.height) return;
      popSize = { width: PANEL_W, height };
      popover.resize(popSize).catch((error) => console.error("[menubar]", error));
    };
    report();
    const ro = new win.ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [popover.resize]);
  const back = () => setView("threads");
  const footButton = (id, label) => h("button", { type: "button", "aria-label": label, title: label, onClick: () => setView(id) }, h(Icon, { name: id, className: "t3x-mb-foot-icon" }));
  return h(
    "div",
    { className: "t3x-mb-app", ref, style: { width: PANEL_W } },
    view === "usage"
      ? h(UsageScreen, { environmentIds: usage.environmentIds, allHidden: usage.allHidden, now, onBack: back })
      : view === "settings"
        ? h(React.Fragment, null, h(Header, { title: t("设置", "Settings"), onBack: back }, h("span", { className: "t3x-mb-version" }, host.manifest.version)), h("main", { className: "t3x-mb-settings t3x-mb-scroll" }, h(SettingsBody)))
        : h(
            React.Fragment,
            null,
            h(ThreadsView, { list, projects, envs, providersByEnv, replies, now, prefs, active: popover.open, onOpen }),
            h("footer", { className: "t3x-mb-footer" }, footButton("usage", t("用量", "Usage")), footButton("settings", t("设置", "Settings"))),
          ),
  );
}

// 宿主只说是子会话（child）、把子会话在等你也算进 needs：是不是侧聊、上级是谁、会话自己在等什么，要看 T3 的会话数据
const shellOf = ({ environmentId, threadId }) => host.t3.get(host.t3.atoms.threads.threadShellAtom({ environmentId, threadId }));
const ownNeeds = (th) => {
  const s = shellOf(th);
  if (!s) return undefined;
  return s.hasPendingApprovals === true ? "approval" : s.hasPendingUserInput === true ? "input" : null;
};
const families = new Map(); // 侧聊和上级不会变，读到一次就记住
function familyOf(th) {
  const key = rowKey(th);
  if (!families.has(key)) {
    const s = shellOf(th);
    if (!s) return null; // 还没读出来，会话列表再变时重新看
    const parentId = s.lineage?.parentThreadId;
    families.set(key, { sideChat: s.lineage?.sideChat === true, parent: rowKey(parentId ? { environmentId: th.environmentId, threadId: parentId } : s.delegatedFrom ?? {}) });
  }
  return families.get(key);
}

/** T3 的项目数据（图标、favicon、目录都在里面，宿主给的项目只有名字），给 T3 的项目图标组件用；读不到是 null。 */
function t3Project({ environmentId, projectId }) {
  const { snapshot } = host.t3.get(host.t3.atoms.shells.stateValueAtom(environmentId)) ?? {};
  const project = snapshot?.value?.projects?.find((p) => p.id === projectId); // snapshot 是 Option：没有数据时没有 value
  return project ? { ...project, environmentId } : null;
}

const NO_REPLIES = {};
const NO_HIDDEN = [];

function MenuBarSync() {
  host.useLang();
  const t = host.t;
  const now = useNow(30_000);
  const prefs = usePrefs();
  const allThreads = host.agent.useThreads({ allEnvironments: true }); // 和 T3 侧栏一样列所有环境的
  const threads = React.useMemo(() => splitSideChats(allThreads, familyOf, ownNeeds), [allThreads]);
  const allProjects = host.agent.useProjects({ allEnvironments: true });
  const projects = React.useMemo(() => allProjects.map((p) => ({ ...p, t3: t3Project(p) })), [allProjects]);
  const popover = host.tray.usePopover();
  const sort = host.storage.use("sort", "status");
  // 环境默认都显示；设置里关掉的环境，会话、用量、额度都不算（菜单栏图标的状态也只看显示的会话）
  const envs = host.t3.useAtom(host.t3.atoms.environments.presentationsAtom);
  const providersByEnv = host.t3.useAtom(host.t3.atoms.environments.providersByEnvironmentAtom);
  const hidden = host.storage.use("hiddenEnvironments", NO_HIDDEN);
  const shown = React.useMemo(() => (Array.isArray(hidden) && hidden.length ? threads.filter((th) => !hidden.includes(th.environmentId)) : threads), [threads, hidden]);
  const usage = React.useMemo(() => usageScope(envs, hidden), [envs, hidden]);
  const all = React.useMemo(() => listThreads(shown, now, prefs.showDone, sort), [shown, now, prefs.showDone, sort]);
  const state = menuBarState(all);
  const list = React.useMemo(() => all.slice(0, MAX_ROWS), [all]);
  const theme = host.storage.use("trayTheme", "auto");
  const look = trayLook(state, { pill: prefs.pill, t, theme, label: (kind) => statusText({ kind }, now, t).label });
  React.useEffect(() => {
    clearTimeout(detachTimer);
    detached = false;
    apply({ ...look, items: [openItem()], popover: popSize });
  });
  React.useEffect(() => () => {
    detachTimer = setTimeout(() => {
      detached = true;
      apply(detachedSpec());
    }, DETACH_MS);
  }, []);
  // 小窗开着时读列出的会话的最后回复；状态变了（跑完、出错…）再读一次。宿主只给本机环境的回复，按会话 id 给
  // shortcut: 按会话 id 挂回复（宿主只给本机环境的）；其他环境里同 id 的行由 ThreadsView 挡掉，主环境认不出时仍可能挂错，宿主按 环境+id 给回复后再改
  const [replies, setReplies] = React.useState(NO_REPLIES);
  const replyKey = list.map((x) => `${rowKey(x.th)}:${x.status.kind}:${x.th.lastRunCompletedAt}`).join("|");
  React.useEffect(() => {
    if (!popover.open || !prefs.hoverPreview || list.length === 0) return undefined;
    let live = true;
    host.agent.replies(list.map((x) => x.th)).then(
      (data) => live && setReplies(data),
      (error) => live && (setReplies(NO_REPLIES), console.warn("[menubar] 读不到最新回复，不显示预览", error)),
    );
    return () => {
      live = false;
    };
  }, [popover.open, prefs.hoverPreview, replyKey]);
  const onOpen = React.useCallback(
    (key) => {
      const th = threads.find((x) => rowKey(x) === key);
      if (!th) return;
      host.agent.open(th);
      popover.close({ focusWindow: true }).catch((error) => console.error("[menubar]", error));
    },
    [threads, popover],
  );
  return h(host.tray.Popover, null, h(Panel, { list, projects, envs, providersByEnv, usage, replies, now, prefs, popover, onOpen }));
}

// side chat 里也挂了一份：只让主视图那份干活
const MenuBarSlot = ({ embedded }) => (embedded ? null : h(MenuBarSync));

apply(detachedSpec());
host.register("chat.overlay", MenuBarSlot);
host.settings(SettingsBody);
// 原生菜单时没有组件在听：改了图标深浅设置要自己重画（有会话视图时 MenuBarSync 会重画）
host.storage.subscribe("trayTheme", () => detached && apply(detachedSpec()));

return () => {
  disposed = true;
  clearTimeout(detachTimer);
};
