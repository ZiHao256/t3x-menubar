// 菜单栏会话：菜单栏上的图标，canvas 画的 2x PNG（高 36 像素 = 18 点），版式照 t3code-bar 的 tray_macos.rs：
// T3 Code Extensions 自己的标志（深色、浅色两版），右下角一个状态色小圆点；要你处理时右边再加同色胶囊写状态。
const ICON_H = 36;
const ICON_MAX_W = 512; // 宿主上限
const TRAY_COLORS = { working: "#60a5fa", approval: "#fbbf24", limited: "#fbbf24", input: "#a5b4fc", failed: "#f87171", done: "#34d399", waiting: "#a3a3a3" };
const CAPSULE_FONT = '500 24px ui-rounded, "SF Pro Rounded", -apple-system, "PingFang SC", system-ui, sans-serif';
const iconCache = new Map(); // `${状态}|${胶囊文字}|${深浅}` -> data URL：同样的不重画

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

/**
 * 画图标：kind 是状态（null 是没事，不画圆点），capsule 是胶囊里的字（没有就不画胶囊），theme 是标志用深色版还是浅色版。
 * doc 是画图用的 document（测试里传假的）。
 */
function drawTrayIcon(kind, capsule, theme = "dark", doc = document) {
  const key = `${kind}|${capsule}|${theme}`;
  const hit = iconCache.get(key);
  if (hit) return hit;
  const color = TRAY_COLORS[kind];
  const canvas = doc.createElement("canvas");
  let ctx = canvas.getContext("2d");
  ctx.font = CAPSULE_FONT;
  const capW = capsule ? Math.ceil(ctx.measureText(capsule).width) + 24 : 0;
  canvas.width = Math.min(ICON_MAX_W, ICON_H + (capsule ? 6 + capW : 0));
  canvas.height = ICON_H;
  ctx = canvas.getContext("2d"); // 改了画布大小，状态会重置
  drawLogo(ctx, theme);
  if (color) {
    ctx.fillStyle = (LOGO_THEMES[theme] ?? LOGO_THEMES.dark).bg; // 圆点描一圈标志的底色，压在花瓣上也分得清
    ctx.beginPath();
    ctx.arc(29, 29, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(29, 29, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (capsule) {
    const h = 32;
    ctx.fillStyle = color ?? "#a3a3a3";
    roundRect(ctx, ICON_H + 6, (ICON_H - h) / 2, canvas.width - ICON_H - 6, h, h / 2);
    ctx.fill();
    ctx.font = CAPSULE_FONT;
    ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
    ctx.textBaseline = "middle";
    ctx.fillText(capsule, ICON_H + 18, ICON_H / 2 + 1, canvas.width - ICON_H - 30);
  }
  const url = canvas.toDataURL("image/png");
  if (iconCache.size > 32) iconCache.clear();
  iconCache.set(key, url);
  return url;
}

/**
 * 菜单栏上的图标、文字和悬停说明。state 来自 menuBarState。要你处理时画胶囊（“待批准”，同一种不止一个时加个数）；
 * 胶囊关掉或者只是在跑、完成时，同一种不止一个就把个数写在图标旁边（系统画的字，跟着菜单栏深浅色）。
 */
function trayLook(state, { pill, t, label, theme }, doc) {
  const parts = [];
  if (state.count) parts.push(t(`${state.count} 个等你处理`, `${state.count} need you`));
  if (state.running) parts.push(t(`${state.running} 个运行中`, `${state.running} running`));
  const tooltip = parts.length ? parts.join(" · ") : t("没有要处理的会话", "No threads need you");
  const capsule = state.attention && pill ? `${label(state.top)}${state.topCount > 1 ? ` ${state.topCount}` : ""}` : "";
  return { icon: drawTrayIcon(state.top, capsule, theme, doc), template: false, title: !capsule && state.topCount > 1 ? String(state.topCount) : "", tooltip };
}

if (typeof module === "object" && module.exports) module.exports = { drawTrayIcon, trayLook, TRAY_COLORS, LOGO_THEMES, ICON_H, ICON_MAX_W };
