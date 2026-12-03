// 菜单栏会话：菜单栏上的图标，版式照 t3code-bar 的 tray_macos.rs：T3 Code Extensions 自己的标志（深色、浅色两版，canvas 画的 36×36 PNG），
// 右下角一个状态色小圆点；要你处理时旁边再加同色胶囊写状态。圆点和胶囊由宿主按平台画（host.tray.set 的 status，apiVersion 9）：
// macOS 菜单栏上和以前一样，Windows 任务栏上胶囊的字放到悬停说明里。
const ICON_H = 36;
const TRAY_COLORS = { working: "#60a5fa", approval: "#fbbf24", limited: "#fbbf24", input: "#a5b4fc", failed: "#f87171", done: "#34d399", waiting: "#a3a3a3" };
const logoCache = new Map(); // 深浅 -> data URL：只画一次

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 我们自己的标志（宿主仓库 docs/logo.svg，128×128）：圆角方块里四片花瓣，右上那片是琥珀色。深色版就是 logo.svg，浅色版把底和花瓣的深浅对调
const LOGO_THEMES = {
  dark: { bg: "#0f172a", petal: "#e2e8f0", edge: "rgba(255, 255, 255, 0.14)" },
  light: { bg: "#f8fafc", petal: "#0f172a", edge: "rgba(15, 23, 42, 0.18)" },
};
const LOGO_ACCENT = "#f59e0b";
const PETALS = [[-135, false], [135, false], [45, false], [-45, true]]; // [旋转角度, 是不是琥珀色]

/** 在 (1, 1) 画 34×34 的标志。 */
function drawLogo(ctx, theme) {
  const c = LOGO_THEMES[theme] ?? LOGO_THEMES.dark;
  ctx.save();
  ctx.translate(1, 1);
  ctx.scale((ICON_H - 2) / 128, (ICON_H - 2) / 128);
  roundRect(ctx, 1, 1, 126, 126, 28);
  ctx.fillStyle = c.bg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = c.edge;
  ctx.stroke();
  ctx.translate(64, 64);
  for (const [deg, accent] of PETALS) {
    ctx.save();
    ctx.rotate((deg * Math.PI) / 180);
    roundRect(ctx, 7, -9, 36, 18, 9);
    ctx.fillStyle = accent ? LOGO_ACCENT : c.petal;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/** 标志的 PNG，theme 是 "dark" / "light"。doc 是画图用的 document（测试里传假的）。 */
function logoIcon(theme, doc = document) {
  const hit = logoCache.get(theme);
  if (hit) return hit;
  const canvas = doc.createElement("canvas");
  canvas.width = ICON_H;
  canvas.height = ICON_H;
  drawLogo(canvas.getContext("2d"), theme);
  const url = canvas.toDataURL("image/png");
  logoCache.set(theme, url);
  return url;
}

/** 设置里选了深色、浅色就用那一版；自动时两版都给，宿主按图标所在区域的深浅挑（深色的菜单栏、任务栏上用深色版）。 */
const trayIcon = (theme, doc) => (theme === "dark" || theme === "light" ? logoIcon(theme, doc) : { onDark: logoIcon("dark", doc), onLight: logoIcon("light", doc) });

/**
 * 菜单栏上的图标、状态、文字和悬停说明。state 来自 menuBarState；theme 是设置里的 auto / dark / light。
 * 要你处理时状态带胶囊的字（“待批准”，同一种不止一个时加个数）；胶囊关掉或者只是在跑、完成时，同一种不止一个就把个数写在图标旁边。
 */
function trayLook(state, { pill, t, label, theme }, doc) {
  const parts = [];
  if (state.count) parts.push(t(`${state.count} 个等你处理`, `${state.count} need you`));
  if (state.running) parts.push(t(`${state.running} 个运行中`, `${state.running} running`));
  const tooltip = parts.length ? parts.join(" · ") : t("没有要处理的会话", "No threads need you");
  const capsule = state.attention && pill ? `${label(state.top)}${state.topCount > 1 ? ` ${state.topCount}` : ""}` : "";
  const status = state.top ? { color: TRAY_COLORS[state.top], text: capsule } : null;
  return { icon: trayIcon(theme, doc), template: false, status, title: !capsule && state.topCount > 1 ? String(state.topCount) : "", tooltip };
}

if (typeof module === "object" && module.exports) module.exports = { logoIcon, trayIcon, trayLook, TRAY_COLORS, LOGO_THEMES, ICON_H };
