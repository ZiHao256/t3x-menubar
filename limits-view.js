// 菜单栏会话：用量页的「额度」。数据来自 host.agent.useLimits()，和 T3 用量页「限制」那一页是同一份，这里只管画。
const PACE = { ahead: ["用得偏快", "Ahead of pace"], on: ["进度正常", "On pace"], under: ["还有余量", "Under pace"] };

const creditsText = (n, t) => t(`可重置 ${n} 次`, `${n} reset credit${n === 1 ? "" : "s"}`);

/** 条的长度是剩下的额度，竖线是这个时间窗还剩多少时间；T3 里设了“显示已用”时两个都反过来。 */
function LimitBar({ account, showUsed, color }) {
  const shown = (left) => `${showUsed ? 100 - left : left}%`;
  return h(
    "div",
    { className: "t3x-mb-limit-bar", "aria-hidden": true },
    h("span", { style: { width: shown(account.remainingPercent), background: color } }),
    account.timeLeftPercent === null ? null : h("i", { style: { left: shown(account.timeLeftPercent) } }),
  );
}

/** pooled：这个 provider 有几个账号，每个窗口下面都要写明是哪个账号的。 */
function LimitWindow({ window: w, pooled, showUsed, color, now }) {
  const t = host.t;
  const percentText = (x) => (showUsed ? t(`已用 ${x.usedPercent}%`, `${x.usedPercent}% used`) : t(`剩 ${x.remainingPercent}%`, `${x.remainingPercent}% left`));
  const resetText = ({ resetsAt }) => {
    if (!resetsAt) return "";
    const span = timeUntil(resetsAt, now, t);
    return span ? t(`${span}后重置`, `Resets in ${span}`) : t("已到重置时间", "Resets now");
  };
  const refillText = ({ at, percent }) => {
    const span = timeUntil(at, now, t);
    return span ? t(`${span}后恢复 ${percent}%`, `+${percent}% in ${span}`) : t(`即将恢复 ${percent}%`, `+${percent}% soon`);
  };
  return h(
    "div",
    { className: "t3x-mb-limit" },
    h("div", { className: "t3x-mb-limit-heading" }, h("span", null, w.label ?? t("总额度", "Total")), h("strong", null, percentText(w))),
    pooled ? null : w.accounts.map((a) => h(LimitBar, { key: a.id, account: a, showUsed, color })),
    h("div", { className: "t3x-mb-limit-detail" }, w.pace ? h("span", { className: cx(w.pace === "ahead" && "is-ahead") }, t(...PACE[w.pace])) : null, h("time", null, pooled ? w.refill && refillText(w.refill) : w.accounts.map(resetText))),
    pooled
      ? w.accounts.map((a) =>
          h(
            "div",
            { key: a.id, className: "t3x-mb-limit-account" },
            h("div", { className: "t3x-mb-limit-detail" }, h("span", { className: "t3x-mb-limit-name" }, a.name), h("span", null, a.zeroCap ? t("上限 $0", "$0 cap") : percentText(a), a.resetCredits ? ` · ${creditsText(a.resetCredits, t)}` : null), h("time", null, resetText(a))),
            a.zeroCap ? null : h(LimitBar, { account: a, showUsed, color }),
          ),
        )
      : null,
  );
}

function LimitsTab({ environmentIds, now }) {
  const t = host.t;
  const { showUsed, groups, notices } = host.agent.useLimits({ environmentIds });
  if (!groups.length && !notices.length) return h("div", { className: "t3x-mb-empty" }, h("strong", null, t("没有可显示的额度", "No limits to show")));
  return h(
    "div",
    { className: "t3x-mb-limits" },
    groups.map((g) => {
      const accounts = new Map(g.windows.flatMap((w) => w.accounts.map((a) => [a.id, a]))); // 同一个账号在每个时间窗里都有
      const pooled = accounts.size > 1;
      const credits = pooled ? 0 : [...accounts.values()][0]?.resetCredits; // 几个账号时写在各自那行
      return h(
        "section",
        { key: g.id },
        h("h2", null, h(host.ui.ProviderIcon, { driver: g.driver, className: "t3x-mb-provider-logo" }), g.name, credits ? h("small", null, creditsText(credits, t)) : null),
        g.windows.map((w) => h(LimitWindow, { key: w.id, window: w, pooled, showUsed, color: g.color, now })),
      );
    }),
    notices.map((text) => h("p", { key: text, className: "t3x-mb-notice" }, text)),
  );
}
