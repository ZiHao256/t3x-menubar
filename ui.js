// 菜单栏会话：小窗里共用的 React 小件（图标、开关、头部、设置页）。和其他 entries.web 脚本拼在同一个 function(host) 里。
// 状态、导航和底部的线条图标取自 Lucide（ISC，部分来自 Feather，MIT），设置齿轮和柱状图标照 t3code-bar（MIT），见 THIRD_PARTY_NOTICES.md。
const { React, h } = host;
const cx = (...a) => a.filter(Boolean).join(" ");

// 24×24 的线条图标：每项是 [标签, 属性] 列表
const ICONS = {
  working: [["path", { d: "M10.1 2.182a10 10 0 0 1 3.8 0" }], ["path", { d: "M13.9 21.818a10 10 0 0 1-3.8 0" }], ["path", { d: "M17.609 3.721a10 10 0 0 1 2.69 2.7" }], ["path", { d: "M2.182 13.9a10 10 0 0 1 0-3.8" }], ["path", { d: "M20.279 17.609a10 10 0 0 1-2.7 2.69" }], ["path", { d: "M21.818 10.1a10 10 0 0 1 0 3.8" }], ["path", { d: "M3.721 6.391a10 10 0 0 1 2.7-2.69" }], ["path", { d: "M6.391 20.279a10 10 0 0 1-2.69-2.7" }]],
  waiting: [["path", { d: "M10.1 2.18a9.93 9.93 0 0 1 3.8 0" }], ["path", { d: "M17.6 3.71a9.95 9.95 0 0 1 2.69 2.7" }], ["path", { d: "M21.82 10.1a9.93 9.93 0 0 1 0 3.8" }], ["path", { d: "M20.29 17.6a9.95 9.95 0 0 1-2.7 2.69" }], ["path", { d: "M13.9 21.82a9.94 9.94 0 0 1-3.8 0" }], ["path", { d: "M6.4 20.29a9.95 9.95 0 0 1-2.69-2.7" }], ["path", { d: "M2.18 13.9a9.93 9.93 0 0 1 0-3.8" }], ["path", { d: "M3.71 6.4a9.95 9.95 0 0 1 2.7-2.69" }], ["circle", { cx: 12, cy: 12, r: 1 }]],
  approval: [["path", { d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" }], ["path", { d: "M9.1 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3" }], ["path", { d: "M12 17h.01" }]],
  input: [["path", { d: "M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" }], ["path", { d: "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" }], ["path", { d: "M12 17h.01" }]],
  failed: [["circle", { cx: 12, cy: 12, r: 10 }], ["line", { x1: 12, x2: 12, y1: 8, y2: 12 }], ["line", { x1: 12, x2: 12.01, y1: 16, y2: 16 }]],
  done: [["circle", { cx: 12, cy: 12, r: 10 }], ["path", { d: "m9 12 2 2 4-4" }]],
  back: [["path", { d: "m15 18-6-6 6-6" }]],
  usage: [["path", { d: "M5 21v-6M12 21V3M19 21V9" }]],
  settings: [["path", { d: "M9.67 4.14a2 2 0 0 1 4.66 0 2 2 0 0 0 2.88 1.66 2 2 0 0 1 2.33 4.04 2 2 0 0 0 0 3.32 2 2 0 0 1-2.33 4.04 2 2 0 0 0-2.88 1.66 2 2 0 0 1-4.66 0 2 2 0 0 0-2.88-1.66 2 2 0 0 1-2.33-4.04 2 2 0 0 0 0-3.32A2 2 0 0 1 6.79 5.8a2 2 0 0 0 2.88-1.66" }], ["circle", { cx: 12, cy: 12, r: 3 }]],
  info: [["circle", { cx: 12, cy: 12, r: 9.5 }], ["path", { d: "M12 10.6v6M12 7v.4" }]],
  server: [["rect", { width: 20, height: 8, x: 2, y: 2, rx: 2, ry: 2 }], ["rect", { width: 20, height: 8, x: 2, y: 14, rx: 2, ry: 2 }], ["line", { x1: 6, x2: 6.01, y1: 6, y2: 6 }], ["line", { x1: 6, x2: 6.01, y1: 18, y2: 18 }]],
  noProject: [["path", { d: "M9 3h1m4 0h1m3 0q3 0 3 3m0 4v1m0 4v1m0 2q0 3-3 3m-4-4h1m-5 0H7l-4 4V6q0-3 3-3" }]],
};
ICONS.limited = ICONS.failed;

function Icon({ name, className, strokeWidth = 2 }) {
  return h("svg", { className, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true }, ICONS[name].map(([tag, props], i) => h(tag, { key: i, ...props })));
}

const PIN_PATH = "M14 2 22 10 19 11 16 14 16 17 14 19 10 15 4 21 3 20 9 14 5 10 7 8 10 8 13 5Z";
const Pin = () => h("svg", { className: "t3x-mb-pin", viewBox: "0 0 24 24", "aria-hidden": true }, h("path", { fill: "currentColor", d: PIN_PATH }));

/** 头部：返回按钮、标题、右边的东西（时间段切换、版本号）。 */
function Header({ title, onBack, children }) {
  return h("header", { className: "t3x-mb-header" }, h("button", { type: "button", "aria-label": host.t("返回", "Back"), onClick: onBack }, h(Icon, { name: "back", className: "t3x-mb-chevron", strokeWidth: 2.2 })), h("strong", null, title), children);
}

/** 分段切换：value 选中的 id，options [{ id, label }]。 */
function Segments({ value, options, onChange, className }) {
  return h(
    "div",
    { className: cx("t3x-mb-segments", className), role: "group" },
    options.map((o) => h("button", { key: o.id, type: "button", "aria-pressed": value === o.id, onClick: () => onChange(o.id) }, o.label)),
  );
}

function Toggle({ checked, onChange, label }) {
  return h("label", { className: "t3x-mb-toggle" }, h("span", null, label), h("input", { type: "checkbox", role: "switch", checked, onChange: (e) => onChange(e.target.checked) }));
}

const PREF_KEYS = ["hoverPreview", "showDone", "pill"]; // 默认都开
function usePrefs() {
  const values = PREF_KEYS.map((k) => host.storage.use(k, true) !== false);
  return Object.fromEntries(PREF_KEYS.map((k, i) => [k, values[i]]));
}

/** 设置项（小窗的设置页和 T3 设置里的扩展设置共用）：开关是 checked，选项是 value + options。 */
function useSettingRows(t) {
  const prefs = usePrefs();
  const sort = host.storage.use("sort", "status");
  const theme = host.storage.use("trayTheme", "auto");
  return [
    { key: "pill", title: t("要你处理时，菜单栏显示状态胶囊", "Status capsule in the menu bar when threads need you"), checked: prefs.pill },
    { key: "hoverPreview", title: t("悬停预览最后回复", "Hover previews"), checked: prefs.hoverPreview },
    { key: "showDone", title: t("标出刚完成、还没看的会话", "Mark finished threads you haven’t opened"), checked: prefs.showDone },
    {
      key: "sort",
      title: t("会话排序", "Thread order"),
      description: t(
        "按状态（默认）：要你处理的在前，同一类里最近的在前。最近活动：置顶在前，其余最近有动静的在前。T3 顺序和 t3code-bar 一样：置顶在前，其余按你在 T3 侧栏里拖出的顺序，没拖过的按创建时间。",
        "By status (default): threads that need you first, the most recent first within each kind. Recent: pinned first, then the most recently active. T3 order matches t3code-bar: pinned first, then the order you dragged in T3’s sidebar, otherwise by creation time.",
      ),
      value: sort,
      options: [{ id: "status", label: t("按状态", "By status") }, { id: "recent", label: t("最近活动", "Recent") }, { id: "manual", label: t("T3 顺序", "T3 order") }],
    },
    {
      key: "trayTheme",
      title: t("菜单栏图标", "Menu bar icon"),
      description: t("自动跟着菜单栏（Windows 上是任务栏）的深浅色。", "Auto follows the menu bar’s (on Windows, the taskbar’s) appearance."),
      value: theme,
      options: [{ id: "auto", label: t("自动", "Auto") }, { id: "dark", label: t("深色", "Dark") }, { id: "light", label: t("浅色", "Light") }],
    },
  ];
}

/** T3 原生的下拉框（宿主给的 ui）。 */
function NativeSelect({ ui, row, onChange }) {
  const current = row.options.find((o) => o.id === row.value) ?? row.options[0];
  return h(
    ui.Select,
    { value: current.id, onValueChange: (v) => row.options.some((o) => o.id === v) && onChange(v) },
    h(ui.SelectTrigger, { size: "sm", className: "w-full sm:w-40", "aria-label": row.title }, h(ui.SelectValue, null, current.label)),
    h(ui.SelectPopup, { align: "end", alignItemWithTrigger: false }, row.options.map((o) => h(ui.SelectItem, { key: o.id, value: o.id }, o.label))),
  );
}

/**
 * 设置页。T3 设置里（宿主传了 ui）用 T3 原生的 Section / Row / Switch / Select；
 * 小窗里没有 ui，用照 t3code-bar 画的开关和分段按钮（T3 的下拉框会弹到主窗口里去）。
 */
const NO_HIDDEN_ENVS = [];

/** 显示哪些环境：一个环境一个开关，默认都开；存的是关掉的（新加的环境默认显示）。只有一个环境、而且没被关掉时不列。 */
function useEnvironmentRows() {
  const options = environmentOptions(host.t3.useAtom(host.t3.atoms.environments.presentationsAtom));
  const stored = host.storage.use("hiddenEnvironments", NO_HIDDEN_ENVS);
  const hidden = Array.isArray(stored) ? stored : NO_HIDDEN_ENVS;
  if (options.length < 2 && !options.some((e) => hidden.includes(e.id))) return []; // 关掉的那个还在时要列出来，不然打不开
  return options.map((e) => ({
    key: e.id,
    title: e.label,
    checked: !hidden.includes(e.id),
    set: (on) => host.storage.set("hiddenEnvironments", on ? hidden.filter((id) => id !== e.id) : [...hidden.filter((id) => id !== e.id), e.id]),
  }));
}

function SettingsBody({ ui } = {}) {
  host.useLang();
  const t = host.t;
  const rows = useSettingRows(t);
  const envRows = useEnvironmentRows();
  const set = (k) => (v) => host.storage.set(k, v);
  const envNotice = t("关掉的环境，会话、用量和额度都不显示。", "Threads, usage and limits from environments you turn off are hidden.");
  if (ui) {
    return h(
      React.Fragment,
      null,
      h(
        ui.Section,
        { title: t("显示", "Display") },
        rows.map((r) =>
          h(ui.Row, {
            key: r.key,
            title: r.title,
            description: r.description,
            control: r.options ? h(NativeSelect, { ui, row: r, onChange: set(r.key) }) : h(ui.Switch, { checked: r.checked, onCheckedChange: (v) => set(r.key)(!!v), "aria-label": r.title }),
          }),
        ),
      ),
      envRows.length
        ? h(
            ui.Section,
            { title: t("环境", "Environments"), description: envNotice },
            envRows.map((r) => h(ui.Row, { key: r.key, title: r.title, control: h(ui.Switch, { checked: r.checked, onCheckedChange: (v) => r.set(!!v), "aria-label": r.title }) })),
          )
        : null,
    );
  }
  return h(
    "div",
    { className: "t3x-mb-settings-body" },
    h(
      "section",
      null,
      h("h2", null, t("显示", "Display")),
      rows.map((r) =>
        r.options
          ? h("div", { key: r.key, className: "t3x-mb-toggle" }, h("span", null, r.title), h(Segments, { value: r.value, options: r.options, onChange: set(r.key) }))
          : h(Toggle, { key: r.key, checked: r.checked, onChange: set(r.key), label: r.title }),
      ),
    ),
    envRows.length
      ? h("section", null, h("h2", null, t("环境", "Environments")), envRows.map((r) => h(Toggle, { key: r.key, checked: r.checked, onChange: r.set, label: r.title })), h("p", { className: "t3x-mb-notice" }, envNotice))
      : null,
  );
}
