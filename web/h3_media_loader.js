import { app } from "../../scripts/app.js";

// ============================================================
// MK-多媒体素材加载 —— 前端（DOM 面板，旧 LiteGraph 与 Nodes 2.0 通用）
//   把「素材库」子工作流（9 图 + 3 音频 + 3 视频）收成一个节点：
//     上：3×3 九宫格参考图（正方形预览，长边自适应）
//     中：3 个音频（预览窗 宽:高 = 2:1，带迷你波形 + 播放进度 + 裁剪）
//     下：3 个视频（正方形预览 + 视频设置）
//   所有配置都存进 media_settings（JSON 字符串 widget）→ 随工作流保存，
//   后端 nodes/minimax_h3_media_loader.py 解析后打包成一条素材总线，
//   由「MK-多媒体素材解包」拆成 18 个素材口 + 3 个视频帧率口（视频1FPS~视频3FPS）。
//
//   UI 结构（2026-11 重设计）：
//     - 样式集中在 PANEL_CSS 里，类名一律 mk-h3m-* 前缀，注入一次复用；
//       悬停 / 过渡 / 折叠动效都交给 CSS，不再用 JS 逐元素改 inline 样式
//     - 配色仍是 --mk-h3m-* 变量（PALETTE 表，深/浅两套值），切主题时重算
//     - 槽位卡：预览 + 编号 + 开关 + 悬停浮层（更换 / 清除）+ 底栏（参数摘要 + 齿轮）
//     - 空槽位虚线框 + 类型色微光；关闭态轻压暗 + 「已关闭」角标（不再整块灰度）
//     - 面板头显示 图 / 音 / 视频 的已载入数量；分组头显示已启用数量
// ============================================================

const NODE_TYPE = "MK_MinimaxH3MediaLoader";
const SETTINGS_WIDGET = "media_settings";
const DOM_WIDGET_NAME = "mk_h3_media";

const UPLOAD_ENDPOINT = "/mk_h3/upload_asset";
const IMAGE_PREVIEW = "/mk_h3/asset_preview";
const AUDIO_PREVIEW = "/mk_h3/audio_preview";
const VIDEO_PREVIEW = "/mk_h3/video_preview";
const VIDEO_THUMB = "/mk_h3/asset_video_thumb";
const AUDIO_WAVEFORM = "/mk_h3/audio_waveform";

const IMG_COUNT = 9;
const AUDIO_COUNT = 3;
const VIDEO_COUNT = 3;

// 节点固定最小尺寸：只能拉大，不能拉小（拖到比它还小会被夹回这个值）
// 宽 640 = 3 列正方形格子的下限；高 800 ≈ 面板自然高度（九宫格 + 三个分组标题，
// 音频/视频默认折叠时的整体高度），再往下拖只会把内容裁掉，所以干脆锁死
const MIN_NODE_W = 640;
const MIN_NODE_H = 800;
// 绝对下限：主动折叠分组后，节点可以比 MIN_NODE_H 更矮，但不会低于这个值
const HARD_MIN_H = 220;

// ── 配色：自带一套 --mk-h3m-* 变量 ─────────────────────────
// 面板里所有颜色都写成 var(--mk-h3m-*)，深/浅主题各一套值，
// 只在本包里用，和别的插件同装也不会互相覆盖。切主题时由 MutationObserver 重算。
const PALETTE = {
    // 变量名: [深色主题值, 浅色主题值]
    "--mk-h3m-stage": ["#14161b", "#f0f2f7"],
    "--mk-h3m-bg": ["#15171c", "#fafbfd"],
    "--mk-h3m-panel-2": ["#1b1e25", "#f2f4f8"],
    "--mk-h3m-raise": ["#242833", "#e9edf4"],
    "--mk-h3m-deep": ["#0c0d11", "#eef1f6"],
    "--mk-h3m-line": ["rgba(255,255,255,.075)", "rgba(18,25,38,.09)"],
    "--mk-h3m-line-2": ["rgba(255,255,255,.14)", "rgba(18,25,38,.18)"],
    "--mk-h3m-text": ["#e9ebf1", "#1a1e26"],
    "--mk-h3m-text-2": ["#b6bcc9", "#3f4654"],
    "--mk-h3m-dim": ["#818a9b", "#5f6774"],
    "--mk-h3m-dim-2": ["#5d6574", "#6f7887"],
    "--mk-h3m-blue": ["#5b9dff", "#2f7ddb"],
    "--mk-h3m-blue-soft": ["rgba(91,157,255,.14)", "rgba(47,125,219,.11)"],
    "--mk-h3m-violet": ["#a78bfa", "#7a5cf0"],
    "--mk-h3m-violet-soft": ["rgba(167,139,250,.14)", "rgba(122,92,240,.11)"],
    "--mk-h3m-amber": ["#f2a65a", "#c17818"],
    "--mk-h3m-amber-soft": ["rgba(242,166,90,.14)", "rgba(193,120,24,.12)"],
    "--mk-h3m-ok": ["#43d17c", "#16a34a"],
    "--mk-h3m-ok-soft": ["rgba(67,209,124,.14)", "rgba(22,163,74,.11)"],
    "--mk-h3m-danger": ["#f0625c", "#d63a35"],
    "--mk-h3m-danger-soft": ["rgba(240,98,92,.14)", "rgba(214,58,53,.11)"],
    "--mk-h3m-glass": ["rgba(12,14,18,.66)", "rgba(10,14,20,.62)"],
    "--mk-h3m-glass-line": ["rgba(255,255,255,.14)", "rgba(255,255,255,.2)"],
    // 面板自身的投影 / 浮层阴影（浅色主题下要轻很多）
    "--mk-h3m-shadow": ["0 6px 18px rgba(0,0,0,.35)", "0 6px 16px rgba(30,41,66,.12)"],
};

function prefersLightTheme() {
    const html = document.documentElement;
    const body = document.body;
    if (html?.classList?.contains("light-theme")) return true;
    if (html?.classList?.contains("dark-theme")) return false;
    if (body?.classList?.contains("light-theme")) return true;
    if (body?.classList?.contains("dark-theme")) return false;
    try {
        const palette = app?.ui?.settings?.getSettingValue?.("Comfy.ColorPalette");
        if (palette === "light") return true;
        if (palette === "dark") return false;
    } catch (_) { /* ignore */ }
    return false;
}

function applyMkTheme() {
    const light = prefersLightTheme();
    const root = document.documentElement;
    for (const [name, [dark, bright]] of Object.entries(PALETTE)) {
        root.style.setProperty(name, light ? bright : dark);
    }
    root.dataset.mkH3mTheme = light ? "light" : "dark";
}

let mkThemeInstalled = false;

function installMkTheme() {
    if (mkThemeInstalled) return;
    mkThemeInstalled = true;
    applyMkTheme();
    const observer = new MutationObserver(applyMkTheme);
    observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-theme"],
    });
    if (document.body) {
        observer.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    }
}

const ACCEPT = {
    image: "image/*",
    audio: "audio/*",
    video: "video/*",
};

// ── 线性图标（不用 emoji：深色底上 emoji 又糊又抢眼） ──────
const ICONS = {
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="M21 16l-4.5-4.5L8 20"/></svg>',
    audio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14V10a8 8 0 0 1 16 0v4"/><rect x="2.5" y="13" width="4" height="7" rx="1.6"/><rect x="17.5" y="13" width="4" height="7" rx="1.6"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5.5" width="13" height="13" rx="2.2"/><path d="M15.5 10.5l5-3v9l-5-3z"/></svg>',
    logo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15V9a2 2 0 0 1 2-2h1.5l3-3h3l3 3H18a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><circle cx="12" cy="12" r="2.6"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 7.5h9M18 7.5h2M4 16.5h4M13 16.5h7"/><circle cx="15" cy="7.5" r="2.2"/><circle cx="10" cy="16.5" r="2.2"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5h13"/><path d="M13 5.5l3 3-3 3"/><path d="M21 15.5H8"/><path d="M11 12.5l-3 3 3 3"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 12h12"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 6v12M6 12h12"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5M12 16.5v.5"/><path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg>',
};

/**
 * 造一个图标节点（直接返回 <svg>，类名挂在 svg 上便于 CSS 控制尺寸/颜色）。
 * @param {string} name ICONS 里的键
 * @param {string} [cls] 额外类名
 */
function icon(name, cls) {
    const tpl = document.createElement("template");
    tpl.innerHTML = ICONS[name] || "";
    const node = tpl.content.firstElementChild;
    if (!node) return document.createDocumentFragment();
    if (cls) node.setAttribute("class", cls);
    return node;
}

// ── 样式表：注入一次，所有节点共用 ─────────────────────────
const STYLE_ID = "mk-h3m-style";

const PANEL_CSS = `
/* ===== 外壳 ===== */
.mk-h3m-root{
  width:100%;height:100%;padding:8px;box-sizing:border-box;overflow:hidden;
  background:transparent;font-size:12px;line-height:1.3;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;
}
.mk-h3m-root *{box-sizing:border-box}
.mk-h3m-root button{font-family:inherit}
.mk-h3m-panel{
  width:100%;height:100%;display:flex;flex-direction:column;gap:10px;
  padding:10px;border-radius:9px;background:var(--mk-h3m-bg);color:var(--mk-h3m-text);
  overflow:hidden;
}

/* ===== 面板头 ===== */
.mk-h3m-head{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:0 2px 2px}
.mk-h3m-logo{
  width:28px;height:28px;flex:0 0 auto;border-radius:9px;display:grid;place-items:center;color:#fff;
  background:linear-gradient(140deg,#5b9dff,#7c6cff);
  box-shadow:0 6px 16px rgba(91,157,255,.32);
}
.mk-h3m-logo svg{width:15px;height:15px}
.mk-h3m-titles{min-width:0}
.mk-h3m-title{font-size:12.5px;font-weight:600;letter-spacing:.2px;color:var(--mk-h3m-text);line-height:1.3}
.mk-h3m-sub{
  font-size:9.5px;color:var(--mk-h3m-dim);letter-spacing:.2px;line-height:1.35;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.mk-h3m-stats{margin-left:auto;display:flex;align-items:center;gap:5px;flex:0 0 auto}
.mk-h3m-stat{
  display:flex;align-items:center;gap:4px;height:20px;padding:0 7px;border-radius:6px;
  font-size:10px;font-variant-numeric:tabular-nums;letter-spacing:.2px;
  border:1px solid var(--mk-h3m-line);background:var(--mk-h3m-panel-2);color:var(--mk-h3m-dim);
}
.mk-h3m-stat i{width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.85}
.mk-h3m-stat b{color:var(--mk-h3m-text-2);font-weight:600}
.mk-h3m-stat.is-img{color:var(--mk-h3m-blue)}
.mk-h3m-stat.is-aud{color:var(--mk-h3m-violet)}
.mk-h3m-stat.is-vid{color:var(--mk-h3m-amber)}

/* ===== 分组 ===== */
.mk-h3m-sec{flex:0 0 auto;display:flex;flex-direction:column;gap:7px}
.mk-h3m-sechead{
  display:flex;align-items:center;gap:7px;height:24px;padding:0 6px;
  border-radius:7px;cursor:pointer;user-select:none;transition:background .13s;
}
.mk-h3m-sechead:hover{background:var(--mk-h3m-raise)}
.mk-h3m-chev{width:9px;height:9px;flex:0 0 auto;color:var(--mk-h3m-dim);transition:transform .2s ease}
.mk-h3m-sec.is-folded .mk-h3m-chev,
.mk-h3m-sechead.is-folded .mk-h3m-chev{transform:rotate(-90deg)}
.mk-h3m-secico{width:16px;height:16px;flex:0 0 auto;display:grid;place-items:center}
.mk-h3m-secico svg{width:14px;height:14px}
.mk-h3m-secico.is-img{color:var(--mk-h3m-blue)}
.mk-h3m-secico.is-aud{color:var(--mk-h3m-violet)}
.mk-h3m-secico.is-vid{color:var(--mk-h3m-amber)}
.mk-h3m-sectitle{font-size:11.5px;font-weight:600;color:var(--mk-h3m-text-2);letter-spacing:.2px}
.mk-h3m-secrange{font-size:9.5px;color:var(--mk-h3m-dim-2);font-variant-numeric:tabular-nums}
.mk-h3m-secmeta{
  margin-left:auto;font-size:9.5px;color:var(--mk-h3m-dim);
  font-variant-numeric:tabular-nums;white-space:nowrap;
}
.mk-h3m-secmeta.is-ok{color:var(--mk-h3m-ok)}
.mk-h3m-secbody{display:flex;flex-direction:column;gap:6px}
.mk-h3m-sec.is-folded .mk-h3m-secbody{display:none}

/* 子分组：标签 + 分割线（比重复的「▼ 图 1–3」干净） */
.mk-h3m-rowhead{display:flex;align-items:center;gap:6px;height:15px;padding:0 3px;cursor:pointer;user-select:none}
.mk-h3m-rowhead .mk-h3m-chev{width:8px;height:8px}
.mk-h3m-rowhead.is-folded .mk-h3m-chev{transform:rotate(-90deg)}
.mk-h3m-rowt{font-size:9px;color:var(--mk-h3m-dim-2);letter-spacing:.6px;font-variant-numeric:tabular-nums}
.mk-h3m-rowdiv{flex:1 1 auto;height:1px;background:var(--mk-h3m-line);margin-left:2px}
.mk-h3m-rowm{order:2;font-size:9px;color:var(--mk-h3m-dim-2);font-variant-numeric:tabular-nums}
.mk-h3m-rowhead.is-folded + .mk-h3m-grid{display:none}

/* ===== 网格 / 槽位卡 ===== */
.mk-h3m-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
.mk-h3m-slot{
  position:relative;display:flex;flex-direction:column;border-radius:9px;overflow:hidden;
  cursor:pointer;background:var(--mk-h3m-deep);border:1px solid var(--mk-h3m-line);
  transition:border-color .15s, box-shadow .15s, transform .15s, background .15s;
}
.mk-h3m-slot:hover{border-color:var(--mk-h3m-line-2);box-shadow:var(--mk-h3m-shadow);transform:translateY(-1px)}
.mk-h3m-thumb{position:relative;flex:0 0 auto;aspect-ratio:1/1;overflow:hidden;background:#0a0b0f}
.mk-h3m-thumb > img{
  /* contain：完整显示素材本身，竖图左右留边、横图上下留边（不再裁掉画面） */
  width:100%;height:100%;object-fit:contain;display:block;
  transition:opacity .2s, filter .2s;
}

.mk-h3m-badge{
  position:absolute;left:5px;top:5px;z-index:3;min-width:19px;height:15px;padding:0 4px;
  display:flex;align-items:center;justify-content:center;border-radius:4px;
  font-size:9px;font-weight:600;letter-spacing:.4px;font-variant-numeric:tabular-nums;
  color:rgba(255,255,255,.9);background:var(--mk-h3m-glass);
  border:1px solid var(--mk-h3m-glass-line);backdrop-filter:blur(6px);
}
.mk-h3m-sw{
  position:absolute;right:5px;top:5px;z-index:5;width:30px;height:16px;padding:0;
  border-radius:9px;cursor:pointer;background:var(--mk-h3m-glass);
  border:1px solid var(--mk-h3m-glass-line);backdrop-filter:blur(6px);
  transition:background .18s,border-color .18s;
}
.mk-h3m-sw::after{
  content:"";position:absolute;left:2px;top:50%;transform:translateY(-50%);
  width:12px;height:12px;border-radius:50%;background:rgba(255,255,255,.55);
  transition:left .18s,background .18s;box-shadow:0 1px 2px rgba(0,0,0,.45);
}
.mk-h3m-sw.is-on{background:linear-gradient(180deg,#4bdc8d,#23b268);border-color:rgba(255,255,255,.3)}
.mk-h3m-sw.is-on::after{left:15px;background:#fff}
.mk-h3m-sw:hover{filter:brightness(1.08)}

.mk-h3m-grad{
  position:absolute;left:0;right:0;bottom:0;height:44px;z-index:1;pointer-events:none;
  background:linear-gradient(0deg,rgba(4,6,9,.85),rgba(4,6,9,.35) 55%,transparent);
  opacity:0;transition:opacity .18s;
}
.mk-h3m-slot:hover .mk-h3m-grad{opacity:1}
.mk-h3m-fname{
  position:absolute;left:6px;right:6px;bottom:5px;z-index:2;
  font-size:9.5px;color:rgba(255,255,255,.9);letter-spacing:.1px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  text-shadow:0 1px 3px rgba(0,0,0,.8);
  opacity:0;transform:translateY(2px);transition:.18s;pointer-events:none;
}
.mk-h3m-slot:hover .mk-h3m-fname{opacity:1;transform:none}

/* 底栏操作按钮（更换 / 清除 / 设置）
   为什么不做悬停浮层：浮层是 inset:0 的一整片，一悬停就把音频播放键、视频点击全部吃掉。
   放在底栏既不遮挡画面，也不拦播放器的点击。 */

/* 关闭态 */
.mk-h3m-slot.is-off .mk-h3m-thumb > img{opacity:.55;filter:saturate(.35)}
.mk-h3m-offlabel{
  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:3;
  height:17px;padding:0 7px;border-radius:5px;display:flex;align-items:center;
  font-size:9px;letter-spacing:.6px;color:rgba(255,255,255,.82);
  background:rgba(8,10,14,.6);border:1px solid var(--mk-h3m-glass-line);backdrop-filter:blur(6px);
}
/* 「已关闭」角标常驻：浮层撤掉后不再需要悬停时让位 */

/* 空槽位 */
.mk-h3m-slot.is-empty{border-style:dashed;border-color:var(--mk-h3m-line-2);background:transparent}
.mk-h3m-slot.is-empty .mk-h3m-thumb{
  background:radial-gradient(circle at 50% 42%, var(--mk-h3m-blue-soft), transparent 68%);
  display:flex;align-items:center;justify-content:center;
}
.mk-h3m-slot.is-empty:hover{border-color:rgba(91,157,255,.6);box-shadow:0 0 0 3px var(--mk-h3m-blue-soft)}
.mk-h3m-slot.is-empty[data-kind="audio"] .mk-h3m-thumb{
  background:radial-gradient(circle at 50% 42%, var(--mk-h3m-violet-soft), transparent 68%);
}
.mk-h3m-slot.is-empty[data-kind="audio"]:hover{
  border-color:rgba(167,139,250,.6);box-shadow:0 0 0 3px var(--mk-h3m-violet-soft);
}
.mk-h3m-slot.is-empty[data-kind="video"] .mk-h3m-thumb{
  background:radial-gradient(circle at 50% 42%, var(--mk-h3m-amber-soft), transparent 68%);
}
.mk-h3m-slot.is-empty[data-kind="video"]:hover{
  border-color:rgba(242,166,90,.6);box-shadow:0 0 0 3px var(--mk-h3m-amber-soft);
}
.mk-h3m-empty{display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--mk-h3m-dim-2)}
.mk-h3m-empty svg{width:22px;height:22px;transition:transform .2s,color .2s}
.mk-h3m-empty span{font-size:10px;letter-spacing:.2px}
.mk-h3m-slot.is-empty:hover .mk-h3m-empty{color:var(--mk-h3m-blue)}
.mk-h3m-slot.is-empty[data-kind="audio"]:hover .mk-h3m-empty{color:var(--mk-h3m-violet)}
.mk-h3m-slot.is-empty[data-kind="video"]:hover .mk-h3m-empty{color:var(--mk-h3m-amber)}
.mk-h3m-slot.is-empty:hover .mk-h3m-empty svg{transform:translateY(-1px) scale(1.06)}

/* 预览失败（文件被删 / 损坏） */
.mk-h3m-thumb.is-broken{
  display:flex;align-items:center;justify-content:center;
  background:repeating-linear-gradient(135deg, var(--mk-h3m-danger-soft) 0 7px, transparent 7px 14px), var(--mk-h3m-deep);
}
.mk-h3m-broken{display:flex;flex-direction:column;align-items:center;gap:6px;color:var(--mk-h3m-danger);opacity:.85}
.mk-h3m-broken svg{width:20px;height:20px}
.mk-h3m-broken span{font-size:10px;letter-spacing:.2px}

/* 拖拽悬停 */
.mk-h3m-slot.is-drop{border-color:rgba(91,157,255,.85);box-shadow:0 0 0 3px var(--mk-h3m-blue-soft)}

/* 底栏 */
.mk-h3m-foot{
  flex:0 0 auto;height:25px;display:flex;align-items:center;gap:5px;
  padding:0 4px 0 7px;background:var(--mk-h3m-panel-2);border-top:1px solid var(--mk-h3m-line);
}
.mk-h3m-spec{
  flex:1 1 auto;min-width:0;font-size:9.5px;color:var(--mk-h3m-dim);letter-spacing:.1px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;
}
.mk-h3m-spec b{color:var(--mk-h3m-text-2);font-weight:600}
.mk-h3m-spec.is-danger{color:var(--mk-h3m-danger)}
.mk-h3m-act{
  flex:0 0 auto;width:19px;height:19px;padding:0;border-radius:5px;cursor:pointer;
  display:grid;place-items:center;border:1px solid transparent;background:transparent;
  color:var(--mk-h3m-dim);transition:.14s;
}
.mk-h3m-act svg{width:12px;height:12px}
.mk-h3m-act:hover{background:var(--mk-h3m-raise);color:var(--mk-h3m-text)}
.mk-h3m-act.is-swap:hover{background:var(--mk-h3m-blue-soft);border-color:rgba(91,157,255,.35);color:var(--mk-h3m-blue)}
.mk-h3m-act.is-clear:hover{background:var(--mk-h3m-danger-soft);border-color:rgba(240,98,92,.4);color:var(--mk-h3m-danger)}
.mk-h3m-act.is-gear:hover{background:var(--mk-h3m-blue-soft);border-color:rgba(91,157,255,.35);color:var(--mk-h3m-blue)}

/* ===== 音频卡（2:1） ===== */
.mk-h3m-slot[data-kind="audio"] .mk-h3m-thumb{aspect-ratio:2/1;background:var(--mk-h3m-deep)}
.mk-h3m-audio{
  position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;
  gap:5px;padding:5px 8px 2px;
}
.mk-h3m-arow1{display:flex;align-items:center;gap:5px;min-width:0;padding-left:19px;padding-right:34px}
.mk-h3m-aname{
  flex:1 1 auto;min-width:0;font-size:10px;color:var(--mk-h3m-text-2);
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
}
.mk-h3m-adur{flex:0 0 auto;font-size:9px;color:var(--mk-h3m-dim-2);font-variant-numeric:tabular-nums}
.mk-h3m-wave{display:flex;align-items:center;gap:2px;height:22px;padding:0 1px}
.mk-h3m-wave i{
  flex:1 1 auto;min-width:1px;height:12%;border-radius:1px;
  background:var(--mk-h3m-violet);
  opacity:.78;transition:height .25s ease;
}
.mk-h3m-arow2{display:flex;align-items:center;gap:6px}
.mk-h3m-play{
  flex:0 0 auto;width:19px;height:19px;padding:0;border-radius:50%;cursor:pointer;
  display:grid;place-items:center;color:#fff;border:none;
  background:linear-gradient(180deg,#8f74f5,#6f52e8);
  box-shadow:0 2px 8px rgba(122,92,240,.4);transition:.14s;
}
.mk-h3m-play svg{width:9px;height:9px;margin-left:1px}
.mk-h3m-play:hover{filter:brightness(1.1);transform:scale(1.05)}
.mk-h3m-track{
  position:relative;flex:1 1 auto;height:5px;border-radius:3px;overflow:hidden;
  background:var(--mk-h3m-bg);border:1px solid var(--mk-h3m-line);cursor:pointer;
}
.mk-h3m-rg{position:absolute;top:0;bottom:0;left:0;width:100%;background:var(--mk-h3m-violet-soft);pointer-events:none}
.mk-h3m-fl{position:absolute;top:0;bottom:0;left:0;width:0;background:linear-gradient(90deg,#8f74f5,#a78bfa);pointer-events:none}
.mk-h3m-atime{flex:0 0 auto;font-size:8.5px;color:var(--mk-h3m-dim-2);font-variant-numeric:tabular-nums;letter-spacing:.1px}

/* ===== 视频卡 ===== */
/* 视频播放键：只有一个带阴影的白色三角，静止隐藏、悬停淡入
   不要圆盘、不要描边：半透明盘在深色画面上只剩一圈白边（像空心态图标），
   实心白盘又太抢眼；柔光暗晕在照片上会像一块污渍 */
.mk-h3m-vplay{
  position:absolute;left:50%;top:50%;z-index:3;
  width:44px;height:44px;display:grid;place-items:center;
  background:none;
  color:#fff;pointer-events:none;
  opacity:0;transform:translate(-50%,-50%) scale(.9);
  transition:opacity .16s ease, transform .16s ease;
}
.mk-h3m-vplay svg{
  width:24px;height:24px;margin-left:3px;
  filter:drop-shadow(0 2px 6px rgba(0,0,0,.65));
}
.mk-h3m-slot:hover .mk-h3m-vplay{opacity:1;transform:translate(-50%,-50%) scale(1)}
/* 播放中用 class 隐藏（原来改内联 display 会把 grid 居中顶掉，三角会偏到左边） */
.mk-h3m-vplay.is-hidden{display:none}
.mk-h3m-vbadge{
  position:absolute;right:5px;bottom:5px;z-index:3;height:15px;padding:0 5px;border-radius:4px;
  display:flex;align-items:center;gap:3px;font-size:8.5px;color:rgba(255,255,255,.9);
  background:var(--mk-h3m-glass);border:1px solid var(--mk-h3m-glass-line);backdrop-filter:blur(6px);
  font-variant-numeric:tabular-nums;letter-spacing:.2px;
}
.mk-h3m-slot[data-kind="video"] .mk-h3m-fname{right:66px}

/* ===== 参数弹窗 ===== */
.mk-h3m-modal{
  position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;
  background:rgba(6,8,12,.62);backdrop-filter:blur(3px);
  font-size:12px;line-height:1.3;
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
}
.mk-h3m-modal *{box-sizing:border-box}
.mk-h3m-modal button{font-family:inherit}
.mk-h3m-dlg{
  width:396px;max-width:92vw;border-radius:13px;overflow:hidden;
  background:var(--mk-h3m-stage);border:1px solid var(--mk-h3m-line-2);
  box-shadow:0 28px 80px rgba(0,0,0,.6);color:var(--mk-h3m-text);
  animation:mk-h3m-pop .18s ease;
}
@keyframes mk-h3m-pop{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
.mk-h3m-dlghead{display:flex;align-items:center;gap:10px;padding:13px 14px 11px;border-bottom:1px solid var(--mk-h3m-line)}
.mk-h3m-dlgico{
  width:26px;height:26px;flex:0 0 auto;border-radius:8px;display:grid;place-items:center;color:#fff;
  background:linear-gradient(140deg,#5b9dff,#7c6cff);box-shadow:0 6px 16px rgba(91,157,255,.32);
}
.mk-h3m-dlgico svg{width:14px;height:14px}
.mk-h3m-dlgt{font-size:12.5px;font-weight:600;letter-spacing:.2px}
.mk-h3m-dlgs{
  font-size:10px;color:var(--mk-h3m-dim);margin-top:2px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:250px;
}
.mk-h3m-x{
  margin-left:auto;width:24px;height:24px;flex:0 0 auto;border-radius:6px;cursor:pointer;
  display:grid;place-items:center;background:transparent;border:1px solid transparent;
  color:var(--mk-h3m-dim);transition:.14s;padding:0;
}
.mk-h3m-x:hover{background:var(--mk-h3m-raise);color:var(--mk-h3m-text);border-color:var(--mk-h3m-line)}
.mk-h3m-x svg{width:11px;height:11px}
.mk-h3m-dlgbody{padding:13px 14px 4px;max-height:min(66vh,560px);overflow:auto}
.mk-h3m-dlgbody.is-waveonly{padding-bottom:13px}
.mk-h3m-dlgbody.is-waveonly .mk-h3m-wavehost{margin-bottom:0}
.mk-h3m-field{display:flex;align-items:center;gap:9px;margin-bottom:9px}
.mk-h3m-field > label{flex:0 0 70px;font-size:11px;color:var(--mk-h3m-text-2);letter-spacing:.2px}
.mk-h3m-hint{font-size:9.5px;color:var(--mk-h3m-dim-2);line-height:1.55;margin:-4px 0 11px 79px}
.mk-h3m-seg{
  display:flex;flex:1 1 auto;padding:2px;gap:2px;border-radius:8px;
  background:var(--mk-h3m-deep);border:1px solid var(--mk-h3m-line);
}
.mk-h3m-seg button{
  flex:1 1 0;height:22px;border-radius:6px;border:1px solid transparent;cursor:pointer;
  background:transparent;color:var(--mk-h3m-dim);font-size:10.5px;transition:.14s;padding:0;
}
.mk-h3m-seg button:hover{color:var(--mk-h3m-text-2)}
.mk-h3m-seg button:focus{outline:none}
.mk-h3m-seg button:focus-visible{outline:none;box-shadow:0 0 0 2px var(--mk-h3m-blue-soft);border-color:rgba(91,157,255,.45)}
.mk-h3m-seg button.is-on{
  background:var(--mk-h3m-blue-soft);border-color:rgba(91,157,255,.4);
  color:var(--mk-h3m-blue);font-weight:600;
}
/* 数字步进：− | 数值 单位 | + 合成一个整体控件（不再是三个独立小方块） */
.mk-h3m-num{
  display:flex;flex:1 1 auto;align-items:stretch;min-width:0;height:27px;
  border-radius:7px;border:1px solid var(--mk-h3m-line);background:var(--mk-h3m-deep);
  overflow:hidden;transition:border-color .14s, box-shadow .14s;
}
.mk-h3m-num:hover{border-color:var(--mk-h3m-line-2)}
.mk-h3m-num:focus-within{border-color:var(--mk-h3m-blue);box-shadow:0 0 0 3px var(--mk-h3m-blue-soft)}
.mk-h3m-step{
  flex:0 0 auto;width:28px;padding:0;border:none;border-radius:0;background:transparent;
  color:var(--mk-h3m-dim);display:grid;place-items:center;cursor:pointer;transition:.12s;
}
.mk-h3m-step svg{width:11px;height:11px}
.mk-h3m-step:hover{background:var(--mk-h3m-raise);color:var(--mk-h3m-text)}
.mk-h3m-step:active{background:var(--mk-h3m-blue-soft);color:var(--mk-h3m-blue)}
.mk-h3m-numbox{
  flex:1 1 auto;min-width:0;display:flex;align-items:center;padding:0 9px 0 2px;
  border-left:1px solid var(--mk-h3m-line);border-right:1px solid var(--mk-h3m-line);
}
.mk-h3m-numbox input{
  flex:1 1 auto;min-width:0;width:100%;height:100%;border:none;outline:none;
  background:transparent;text-align:right;color:var(--mk-h3m-text);
  font-size:12px;font-family:inherit;font-variant-numeric:tabular-nums;
}
.mk-h3m-numbox input::-webkit-outer-spin-button,
.mk-h3m-numbox input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.mk-h3m-numbox input{-moz-appearance:textfield;appearance:textfield}
.mk-h3m-unit{flex:0 0 auto;font-size:9.5px;color:var(--mk-h3m-dim-2);padding-left:4px;letter-spacing:.2px}
.mk-h3m-sel{
  flex:1 1 auto;min-width:0;height:25px;padding:0 7px;border-radius:6px;
  background:var(--mk-h3m-deep);border:1px solid var(--mk-h3m-line);
  color:var(--mk-h3m-text);font-size:11px;font-family:inherit;outline:none;cursor:pointer;
}
.mk-h3m-wavehost{
  border-radius:8px;overflow:hidden;border:1px solid var(--mk-h3m-line);
  background:var(--mk-h3m-deep);margin-bottom:9px;
}
.mk-h3m-wavebar{display:flex;align-items:center;gap:8px;padding:7px 8px;border-bottom:1px solid var(--mk-h3m-line)}
.mk-h3m-wavebar .mk-h3m-play{width:22px;height:22px}
.mk-h3m-wavebar .mk-h3m-play svg{width:10px;height:10px}
.mk-h3m-waveinfo{font-size:9.5px;color:var(--mk-h3m-dim);font-variant-numeric:tabular-nums;letter-spacing:.2px}
.mk-h3m-wavecanvas{
  display:block;width:100%;height:92px;cursor:crosshair;touch-action:none;
}
.mk-h3m-wavelegend{
  font-size:9px;color:var(--mk-h3m-dim-2);padding:5px 8px 6px;
  border-top:1px solid var(--mk-h3m-line);letter-spacing:.2px;
}
.mk-h3m-dlgfoot{
  display:flex;justify-content:flex-end;gap:8px;padding:11px 14px 13px;
  border-top:1px solid var(--mk-h3m-line);background:var(--mk-h3m-bg);
}
.mk-h3m-btn{
  height:28px;padding:0 15px;border-radius:7px;cursor:pointer;font-size:11.5px;
  letter-spacing:.2px;transition:.14s;border:1px solid var(--mk-h3m-line-2);
}
.mk-h3m-btn.is-ghost{background:transparent;color:var(--mk-h3m-text-2)}
.mk-h3m-btn.is-ghost:hover{background:var(--mk-h3m-raise);color:var(--mk-h3m-text)}
.mk-h3m-btn.is-primary{
  background:linear-gradient(180deg,#5b9dff,#3d82ea);border-color:rgba(91,157,255,.6);color:#fff;
  box-shadow:0 4px 14px rgba(91,157,255,.35);
}
.mk-h3m-btn.is-primary:hover{filter:brightness(1.07)}

/* ===== 轻提示 ===== */
.mk-h3m-toasts{
  position:fixed;right:18px;bottom:18px;z-index:100000;display:flex;flex-direction:column;
  gap:8px;pointer-events:none;
}
.mk-h3m-toast{
  max-width:420px;padding:9px 14px;border-radius:8px;color:#fff;font-size:12px;line-height:1.45;
  background:rgba(30,90,60,.94);box-shadow:0 6px 20px rgba(0,0,0,.45);transition:opacity .25s;
}
.mk-h3m-toast.is-error{background:rgba(150,40,40,.94)}
`;

function installPanelStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = PANEL_CSS;
    document.head.appendChild(style);
}

// ── 旧界面的滚轮缩放转发 ─────────────────────────────────────────────
// 背景：LiteGraph 只把 wheel 监听绑在 <canvas> 上（processMouseWheel），而本节点的界面
// 是盖在 canvas 上方的 DOM 层，滚轮事件冒泡路径里没有 canvas → 旧界面在面板上滚轮没反应。
//
// 判断"该不该由我们转发"只靠一个办法：**先看有没有别人处理**。
//   - 事件派发完后（同一个任务结束）比对画布视图的 scale / offset，变了说明框架已经处理
//     （Nodes 2.0 的节点是 Vue 渲染、交互层在图视图容器上，滚轮本来就正常），我们就再也不插手；
//   - 没变说明没人管（旧界面），此后由我们调 canvas.processMouseWheel，效果与在空白画布上滚动一致。
//   注意不能再用 `[data-testid="dom-widgets"]` 判断模式：那是图视图的 DOM widget 图层，
//   新旧界面都会用它，按它判断会导致旧界面被误判成 2.0。
//
// 另外：面板内部有可滚动区域（缩略图网格等）时，滚轮必须留给它自己滚。
function enableWheelZoomPassthrough(el) {
    if (!el || el.__mkWheelZoom) return;
    el.__mkWheelZoom = true;

    let mode = null;      // null=未探测 / "ours"=由我们转发 / "framework"=框架自己处理
    let probing = false;
    let pending = null;   // 探测期间最后那个滚轮事件（决定后补发一次）

    const forward = (event) => {
        const canvas = app?.canvas;
        if (!canvas || typeof canvas.processMouseWheel !== "function") return;
        try {
            event.preventDefault();
            canvas.processMouseWheel(event);
        } catch (_) { /* 画布不可用时静默 */ }
    };

    el.addEventListener("wheel", (event) => {
        // 可滚动区域优先：从事件目标往上走到面板根，有能滚的就让路
        for (let node = event.target; node && node !== el; node = node.parentElement) {
            if (node.scrollHeight > node.clientHeight + 1) return;
        }

        if (mode === "framework") return;
        if (mode === "ours") { forward(event); return; }

        // 首次（或换了渲染层之后）探测：等这次事件派发完再看画布有没有动
        if (probing) { pending = event; return; }
        const canvas = app?.canvas;
        const ds = canvas?.ds;
        if (!ds) return;

        probing = true;
        pending = event;
        const s0 = ds.scale;
        const o0 = [ds.offset?.[0] || 0, ds.offset?.[1] || 0];

        setTimeout(() => {
            probing = false;
            const ev = pending;
            pending = null;
            const moved =
                Math.abs(ds.scale - s0) > 1e-6 ||
                Math.abs((ds.offset?.[0] || 0) - o0[0]) > 0.01 ||
                Math.abs((ds.offset?.[1] || 0) - o0[1]) > 0.01;
            mode = moved ? "framework" : "ours";
            if (mode === "ours" && ev) forward(ev);
        }, 50);
    }, { passive: false });
}

// ── 中键按住拖动平移画布 ─────────────────────────────────────────────
// 与滚轮同一个原因：DOM 图层盖在 canvas 上，画布收不到 pointerdown，
// 中键拖动就平移不了。这里把 down / move / up 依次喂给画布，走的是它自己的处理函数，
// 因此缩放、边界、光标等行为与在空白画布上拖动完全一致。
//
// Nodes 2.0 的节点本身就是 DOM，平移由图视图在容器层处理；再转一次会变成双倍，
// 所以命中 Vue 节点（.lg-node）或设置里开着 VueNodes 时直接不插手。
function enableMiddleDragPan(el) {
    if (!el || el.__mkMiddlePan) return;
    el.__mkMiddlePan = true;

    const isVueNode = () => {
        try { if (el.closest && el.closest(".lg-node")) return true; } catch (_) { /* ignore */ }
        try {
            const v = app?.ui?.settings?.getSettingValue?.("Comfy.VueNodes.Enabled");
            return v === true || v === "true";
        } catch (_) {
            return false;
        }
    };

    const send = (name, ev) => {
        const canvas = app && app.canvas;
        if (!canvas || typeof canvas[name] !== "function") return;
        try { canvas[name](ev); } catch (_) { /* 画布不可用时静默 */ }
    };

    let dragging = false;

    function stop(ev) {
        if (!dragging) return;
        dragging = false;
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", stop, true);
        window.removeEventListener("pointercancel", stop, true);
        send("processMouseUp", ev);
    }

    function onMove(ev) {
        if (!dragging) return;
        // 中键已经松开（某些环境 pointerup 会丢）
        if ((ev.buttons & 4) === 0) { stop(ev); return; }
        ev.preventDefault();
        send("processMouseMove", ev);
    }

    el.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 1 || dragging) return;
        if (isVueNode()) return;
        ev.preventDefault();
        ev.stopPropagation();
        dragging = true;
        send("processMouseDown", ev);
        window.addEventListener("pointermove", onMove, true);
        window.addEventListener("pointerup", stop, true);
        window.addEventListener("pointercancel", stop, true);
    }, true);

    // 顺手拦掉浏览器自己的中键行为（Windows 的自动滚动圈、Linux 的中键粘贴）
    el.addEventListener("mousedown", (ev) => {
        if (ev.button === 1 && !isVueNode()) ev.preventDefault();
    }, true);
    el.addEventListener("auxclick", (ev) => {
        if (ev.button === 1 && !isVueNode()) ev.preventDefault();
    }, true);
}

// ── 字段定义 ───────────────────────────────────────────────

const VIDEO_FIELDS = [
    {
        key: "force_rate", label: "强制帧率", step: 0.01, min: 0, max: 240, unit: "fps",
        hint: "0 = 保持原帧率",
    },
    {
        key: "skip", label: "跳过帧数", step: 1, min: 0, unit: "帧",
        hint: "在改帧率之后计数，从第 N 帧开始取（视频音轨同步从对应时间开始）",
    },
    {
        key: "width", label: "输出宽度", step: 2, min: 0, unit: "px",
        hint: "0 = 保持原尺寸；只填一边时另一边按比例并偶数对齐",
    },
    {
        key: "height", label: "输出高度", step: 2, min: 0, unit: "px",
        hint: "0 = 保持原尺寸",
    },
    {
        key: "cap", label: "帧数上限", step: 1, min: 0, unit: "帧",
        hint: "0 = 不限制（后端另有 6000 帧安全上限）；视频音轨同步裁到相同长度",
    },
];

// 音频没有数字字段：裁剪区间直接在波形上拖（精确到 0.01 秒），
// 区间值由 attachWaveTrimmer 写进 current.start / current.duration
const AUDIO_FIELDS = [];

const SCALE_MODES = [
    { value: "off", label: "禁用" },
    { value: "megapixels", label: "按总像素" },
];

// 缩放方式：与 ComfyUI 官方 upscale_method 同一套（名字与中文一致）
const SCALE_METHODS = [
    { value: "nearest-exact", label: "邻近-精确" },
    { value: "bilinear", label: "双线性插值" },
    { value: "area", label: "区域" },
    { value: "bicubic", label: "双三次插值" },
    { value: "lanczos", label: "Lanczos（高质量抗锯齿）" },
];
const SCALE_METHOD_DEFAULT = "lanczos";
// 摘要里用的短名
const METHOD_SHORT = {
    "nearest-exact": "邻近", bilinear: "双线性", area: "区域",
    bicubic: "双三次", lanczos: "Lanczos",
};

// 图片设置：缩放模式 + 目标总像素 + 缩放方式
const IMAGE_FIELDS = [
    {
        key: "scale_mode", label: "缩放模式", type: "seg", options: SCALE_MODES,
        hint: "「禁用」原图直出；「按总像素」等比缩放到下面填的百万像素",
    },
    {
        key: "target_megapixels", label: "目标总像素", type: "number",
        step: 0.01, min: 0.01, max: 64, unit: "MP",
        showIf: (s) => s.scale_mode === "megapixels",
        hint: "1.00 MP = 1024×1024 像素（与官方「缩放图像（像素）」同口径）",
    },
    {
        key: "size_multiple", label: "尺寸倍数", type: "number",
        step: 1, min: 1, max: 256, unit: "×",
        showIf: (s) => s.scale_mode === "megapixels",
        hint: "宽高就近对齐到该值的整数倍（1 = 不对齐）",
    },
    {
        key: "scale_method", label: "缩放方式", type: "select", options: SCALE_METHODS,
        showIf: (s) => s.scale_mode === "megapixels",
        hint: "缩小建议 Lanczos / 区域；放大建议 Lanczos / 双三次",
    },
];

// ── 小工具 ────────────────────────────────────────────────

function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
}

function readWidgetValue(w) {
    return w ? (w._state?.value ?? w.value) : undefined;
}

function setWidgetValue(node, w, value) {
    if (!w) return;
    w.value = value;
    if (w._state) w._state.value = value;
    node?.graph?.setDirtyCanvas?.(true, true);
}

function toNum(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function fmtTime(sec) {
    const s = Number.isFinite(sec) && sec > 0 ? sec : 0;
    const m = Math.floor(s / 60);
    const rest = s - m * 60;
    return `${m}:${rest < 10 ? "0" : ""}${rest.toFixed(2)}`;
}

// 卡片里的小字用 mm:ss（不带百分秒，窄卡片放得下）
function fmtShort(sec) {
    const s = Number.isFinite(sec) && sec > 0 ? sec : 0;
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.round(s - m * 60)).padStart(2, "0")}`;
}

function trimNum(v) {
    // 0.5 → "0.5"，10 → "10"（对话框回填用）
    return String(Math.round(Number(v) * 1000) / 1000);
}

// 步长的小数位数：0.01 → 2，2 → 0
function stepDecimals(step) {
    const s = String(step ?? 1);
    const i = s.indexOf(".");
    return i < 0 ? 0 : (s.length - i - 1);
}

// 按住不放连续微调（调时长/帧率很省手）
function bindHoldRepeat(btn, step) {
    let delayTimer = null;
    let repeatTimer = null;
    const stop = () => {
        clearTimeout(delayTimer);
        clearInterval(repeatTimer);
        delayTimer = null;
        repeatTimer = null;
    };
    // pointer capture：光标移出按钮也能收到 pointerup，不需要往 window 上挂监听
    btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        try { btn.setPointerCapture?.(e.pointerId); } catch (_) {}
        step();
        delayTimer = setTimeout(() => {
            repeatTimer = setInterval(step, 90);
        }, 420);
    });
    ["pointerup", "pointercancel", "lostpointercapture", "blur"].forEach(
        (ev) => btn.addEventListener(ev, stop)
    );
    return stop;
}

let toastHost = null;
function notify(msg, isError = false) {
    try {
        if (!toastHost || !toastHost.isConnected) {
            toastHost = el("div", "mk-h3m-toasts");
            document.body.appendChild(toastHost);
        }
        const box = el("div", "mk-h3m-toast" + (isError ? " is-error" : ""), msg);
        toastHost.appendChild(box);
        setTimeout(() => { box.style.opacity = "0"; }, 2400);
        setTimeout(() => { box.remove(); }, 2800);
    } catch (_) { /* ignore */ }
}

// ── 配置（与后端 parse_settings 一一对应） ─────────────────

function defaultSettings() {
    // 新节点默认所有槽位都关闭：只打开真正用到的，放进素材时 applyUploadedFile 会自动打开开关
    return {
        version: 1,
        images: Array.from({ length: IMG_COUNT }, () => ({
            path: "", enabled: false,
            scale_mode: "off", target_megapixels: 1, scale_method: SCALE_METHOD_DEFAULT,
            size_multiple: 1,
        })),
        audios: Array.from({ length: AUDIO_COUNT }, () => ({
            path: "", enabled: false, start: 0, duration: 0,
        })),
        videos: Array.from({ length: VIDEO_COUNT }, () => ({
            path: "", enabled: false, force_rate: 0, skip: 0, width: 0, height: 0, cap: 0,
        })),
    };
}

function normalizeSettings(raw) {
    const base = defaultSettings();
    let src = raw;
    if (typeof raw === "string") {
        try { src = raw.trim() ? JSON.parse(raw) : {}; } catch (_) { src = {}; }
    }
    if (!src || typeof src !== "object") src = {};

    const fill = (list, defs, map) => {
        const arr = Array.isArray(list) ? list : [];
        return defs.map((_, i) => {
            const it = (arr[i] && typeof arr[i] === "object") ? arr[i] : {};
            return map(it);
        });
    };
    const pickValue = (v, defs) => {
        const s = String(v ?? "");
        return defs.some((d) => String(d.value) === s) ? s : String(defs[0].value);
    };
    const pickMethod = (v) => {
        const s = String(v ?? "");
        return SCALE_METHODS.some((m) => m.value === s) ? s : SCALE_METHOD_DEFAULT;
    };

    base.images = fill(src.images, base.images, (it) => ({
        path: String(it.path || ""),
        enabled: it.enabled === true,
        scale_mode: pickValue(it.scale_mode, SCALE_MODES),
        target_megapixels: clamp(toNum(it.target_megapixels, 1), 0.01, 64),
        scale_method: pickMethod(it.scale_method),
        size_multiple: clamp(Math.round(toNum(it.size_multiple, 1)), 1, 256),
    }));
    base.audios = fill(src.audios, base.audios, (it) => ({
        path: String(it.path || ""),
        enabled: it.enabled === true,
        start: Math.max(0, toNum(it.start, 0)),
        duration: Math.max(0, toNum(it.duration, 0)),
    }));
    base.videos = fill(src.videos, base.videos, (it) => ({
        path: String(it.path || ""),
        enabled: it.enabled === true,
        force_rate: Math.max(0, toNum(it.force_rate, 0)),
        skip: Math.max(0, Math.round(toNum(it.skip, 0))),
        width: Math.max(0, Math.round(toNum(it.width, 0))),
        height: Math.max(0, Math.round(toNum(it.height, 0))),
        cap: Math.max(0, Math.round(toNum(it.cap, 0))),
    }));
    return base;
}

function getSettingsWidget(node) {
    return (node.widgets || []).find((w) => w.name === SETTINGS_WIDGET) || null;
}

function readSettings(node) {
    const st = node.__mkH3M;
    if (st && st.settings) return st.settings;
    const w = getSettingsWidget(node);
    const s = normalizeSettings(readWidgetValue(w));
    if (st) st.settings = s;
    return s;
}

function persistSettings(node) {
    const st = node.__mkH3M;
    if (!st) return;
    setWidgetValue(node, st.widget, JSON.stringify(st.settings));
}

// ── 上传 / 预览地址 ───────────────────────────────────────

function previewUrl(kind, path) {
    if (!path) return "";
    const base = kind === "image" ? IMAGE_PREVIEW : (kind === "audio" ? AUDIO_PREVIEW : VIDEO_PREVIEW);
    return `${base}?path=${encodeURIComponent(path)}`;
}

// 视频首帧缩略图：浏览器解不了 HEVC/H.265 时兜底显示
function videoThumbUrl(path) {
    if (!path) return "";
    return `${VIDEO_THUMB}?path=${encodeURIComponent(path)}`;
}

function fileNameOf(path) {
    const s = String(path || "");
    const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
    return i >= 0 ? s.slice(i + 1) : s;
}

async function uploadFile(kind, file) {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("kind", kind);
    const res = await fetch(UPLOAD_ENDPOINT, { method: "POST", body: fd });
    let data = null;
    try { data = await res.json(); } catch (_) { data = null; }
    if (!res.ok || !data || !data.ok || !data.path) {
        throw new Error((data && data.error) || `上传失败（HTTP ${res.status}）`);
    }
    return data;
}

function pickFile(node, kind, slotIndex) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ACCEPT[kind] || "*/*";
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", async () => {
        const file = input.files && input.files[0];
        input.remove();
        if (!file) return;
        applyUploadedFile(node, kind, slotIndex, file);
    });
    // 用户取消时不留垃圾节点
    input.addEventListener("cancel", () => input.remove());
    input.click();
}

async function applyUploadedFile(node, kind, slotIndex, file) {
    try {
        const info = await uploadFile(kind, file);
        const settings = readSettings(node);
        const list = settings[`${kind}s`];
        if (!list || !list[slotIndex]) return;
        list[slotIndex].path = info.path;
        list[slotIndex].enabled = true;   // 新素材默认启用
        persistSettings(node);
        renderSlot(node, kind, slotIndex);
        notify(`已载入 ${kind === "image" ? "图片" : kind === "audio" ? "音频" : "视频"}${slotIndex + 1}：${info.name || file.name}`);
    } catch (err) {
        notify(`上传失败：${err.message || err}`, true);
    }
}

function bindDropTarget(node, holder, kind, slotIndex) {
    holder.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.stopPropagation();
        holder.classList.add("is-drop");
    });
    const clear = () => holder.classList.remove("is-drop");
    holder.addEventListener("dragleave", clear);
    holder.addEventListener("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        clear();
        const file = e.dataTransfer?.files?.[0];
        if (file) applyUploadedFile(node, kind, slotIndex, file);
    });
}

// ── 槽位卡通用零件 ─────────────────────────────────────────

function numberBadge(text) {
    return el("span", "mk-h3m-badge", text);
}

function toggleSwitch(enabled, onChange) {
    const btn = el("button", "mk-h3m-sw" + (enabled ? " is-on" : ""));
    btn.type = "button";
    btn.title = "开启 / 关闭本槽位";
    btn.addEventListener("mousedown", (e) => e.stopPropagation());
    btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const next = !btn.classList.contains("is-on");
        btn.classList.toggle("is-on", next);
        onChange(next);
    });
    return btn;
}

// 槽位底栏的两个操作：有素材才给「更换 / 清除」（空槽位整张卡就是「点击 / 拖入」）
function slotActions(node, kind, index, hasMedia) {
    if (!hasMedia) return [];
    return [
        {
            icon: "swap", cls: "is-swap", title: "更换素材",
            onClick: () => pickFile(node, kind, index),
        },
        {
            icon: "trash", cls: "is-clear", title: "清除本槽位素材",
            onClick: () => {
                const s = readSettings(node);
                s[`${kind}s`][index].path = "";
                persistSettings(node);
                renderSlot(node, kind, index);
            },
        },
    ];
}

function actionButton(action) {
    const btn = el("button", "mk-h3m-act " + (action.cls || ""));
    btn.type = "button";
    btn.title = action.title;
    btn.appendChild(icon(action.icon));
    btn.addEventListener("mousedown", (e) => e.stopPropagation());
    btn.addEventListener("click", (e) => {
        e.stopPropagation();
        action.onClick();
    });
    return btn;
}

function footBar(specNode, onSettings, settingsTitle, actions) {
    const foot = el("div", "mk-h3m-foot");
    foot.appendChild(specNode);
    for (const action of (actions || [])) foot.appendChild(actionButton(action));
    foot.appendChild(actionButton({
        icon: "sliders", cls: "is-gear", title: settingsTitle, onClick: onSettings,
    }));
    return foot;
}

function slotShell(kind, index) {
    const cell = el("div", "mk-h3m-slot");
    cell.dataset.kind = kind;
    cell.dataset.index = String(index);
    return cell;
}

function emptyBody(kind) {
    const box = el("div", "mk-h3m-empty");
    box.appendChild(icon("upload"));
    box.appendChild(el("span", null,
        kind === "image" ? "点击 / 拖入图片" : kind === "audio" ? "点击 / 拖入音频" : "点击 / 拖入视频"));
    return box;
}

function applySlotState(cell, kind, item) {
    const hasMedia = !!item.path;
    cell.classList.toggle("is-empty", !hasMedia);
    cell.classList.toggle("is-off", hasMedia && !item.enabled);
}

// 摘要文本：用 <b> 强调关键值（数值都来自本地设置，不会有外部 HTML）
function specNodeOf(parts) {
    const node = el("span", "mk-h3m-spec");
    for (const p of parts) {
        if (p && p.strong) {
            const b = el("b", null, p.text);
            node.appendChild(b);
        } else if (p) {
            node.appendChild(document.createTextNode(p.text));
        }
    }
    return node;
}

// ── 音频迷你波形 ───────────────────────────────────────────
// 复用后端的 /mk_h3/audio_waveform（服务端解码，m4a / opus 也能画）。
// 只取 100 桶，落到卡片上再合并成 28 根；按 path 缓存，重绘不再重复请求。

const MINI_WAVE_BUCKETS = 100;
const MINI_WAVE_BARS = 28;
const miniWaveCache = new Map();     // path -> number[]（0..1）| "loading"

function paintMiniWave(host, amps) {
    const bars = host.children;
    for (let i = 0; i < bars.length; i++) {
        let v = 0.1;
        if (amps && amps.length) {
            const a = Math.floor(i * amps.length / bars.length);
            const b = Math.max(a + 1, Math.floor((i + 1) * amps.length / bars.length));
            let mx = 0;
            for (let k = a; k < b && k < amps.length; k++) mx = Math.max(mx, amps[k]);
            v = mx;
        }
        bars[i].style.height = `${Math.round(8 + v * 92)}%`;
    }
}

function fillMiniWave(host, path) {
    const cached = miniWaveCache.get(path);
    if (Array.isArray(cached)) {
        paintMiniWave(host, cached);
        return;
    }
    paintMiniWave(host, null);
    if (cached === "loading") return;
    miniWaveCache.set(path, "loading");
    fetch(`${AUDIO_WAVEFORM}?path=${encodeURIComponent(path)}&buckets=${MINI_WAVE_BUCKETS}`,
          { cache: "no-cache" })
        .then((r) => r.json())
        .then((d) => {
            const peaks = Array.isArray(d?.peaks) ? d.peaks : [];
            const amps = [];
            for (let i = 0; i + 1 < peaks.length; i += 2) {
                amps.push(Math.max(Math.abs(Number(peaks[i]) || 0), Math.abs(Number(peaks[i + 1]) || 0)));
            }
            let mx = 0;
            for (const v of amps) mx = Math.max(mx, v);
            const norm = mx > 0 ? amps.map((v) => Math.min(1, v / mx)) : [];
            miniWaveCache.set(path, norm);
            if (host.isConnected) paintMiniWave(host, norm);
        })
        .catch(() => { miniWaveCache.delete(path); });
}

function miniWaveEl(path) {
    const host = el("div", "mk-h3m-wave");
    for (let i = 0; i < MINI_WAVE_BARS; i++) host.appendChild(el("i"));
    if (path) fillMiniWave(host, path);
    return host;
}

// ── 图片槽位（正方形预览 + 参数底栏） ─────────────────────

function imageSpecParts(item) {
    if ((item.scale_mode || "off") !== "megapixels") {
        return [{ text: "原图直出" }];
    }
    const m = METHOD_SHORT[item.scale_method] || "Lanczos";
    return [
        { text: `${toNum(item.target_megapixels, 1).toFixed(2)} MP`, strong: true },
        { text: ` · ${m}` },
    ];
}

function renderImageSlot(node, index, cell) {
    const settings = readSettings(node);
    const item = settings.images[index];
    cell.innerHTML = "";
    cell.classList.remove("is-broken");

    const thumb = el("div", "mk-h3m-thumb");
    cell.appendChild(thumb);

    if (item.path) {
        const img = document.createElement("img");
        img.src = previewUrl("image", item.path);
        img.draggable = false;
        img.onerror = () => {
            thumb.innerHTML = "";
            thumb.classList.add("is-broken");
            const broken = el("div", "mk-h3m-broken");
            broken.appendChild(icon("warn"));
            broken.appendChild(el("span", null, "文件不存在"));
            thumb.appendChild(broken);
            const spec = cell.querySelector(".mk-h3m-spec");
            if (spec) {
                spec.className = "mk-h3m-spec is-danger";
                spec.textContent = "文件丢失 · 已跳过";
            }
        };
        thumb.appendChild(img);
        thumb.appendChild(el("div", "mk-h3m-grad"));
    } else {
        thumb.appendChild(emptyBody("image"));
    }

    thumb.appendChild(numberBadge(String(index + 1).padStart(2, "0")));
    thumb.appendChild(toggleSwitch(item.enabled, (on) => {
        const s = readSettings(node);
        s.images[index].enabled = on;
        persistSettings(node);
        renderSlot(node, "image", index);
    }));
    if (item.path) {
        const name = el("div", "mk-h3m-fname", fileNameOf(item.path));
        name.title = item.path;
        thumb.appendChild(name);
    }
    if (item.path && !item.enabled) {
        thumb.appendChild(el("span", "mk-h3m-offlabel", "已关闭"));
    }

    const parts = item.path && !item.enabled
        ? [{ text: "已关闭 · 不送总线" }]
        : (item.path ? imageSpecParts(item) : [{ text: "未载入" }]);
    const spec = specNodeOf(parts);
    spec.title = "当前图片参数：" + parts.map((p) => p.text).join("");
    cell.appendChild(footBar(spec, () => openParamDialog(node, "image", index), "图片设置 / 缩放",
        slotActions(node, "image", index, !!item.path)));

    applySlotState(cell, "image", item);
    cell.title = item.path ? `${item.path}\n点击可更换图片` : "点击选择图片（也可直接拖入）";
}

// ── 音频槽位（2:1 预览 + 迷你波形 + 播放进度） ─────────────

function renderAudioSlot(node, index, cell) {
    const settings = readSettings(node);
    const item = settings.audios[index];
    cell.innerHTML = "";

    const thumb = el("div", "mk-h3m-thumb");
    cell.appendChild(thumb);

    // 空槽位：只摆空态，底栏照样给「音频裁剪」，先设参数后选素材也能生效
    if (!item.path) {
        thumb.appendChild(emptyBody("audio"));
        thumb.appendChild(numberBadge(String(index + 1).padStart(2, "0")));
        thumb.appendChild(toggleSwitch(item.enabled, (on) => {
            const s = readSettings(node);
            s.audios[index].enabled = on;
            persistSettings(node);
            renderSlot(node, "audio", index);
        }));
        const spec = specNodeOf([{ text: "未载入" }]);
        cell.appendChild(footBar(spec, () => openParamDialog(node, "audio", index), "音频裁剪",
            slotActions(node, "audio", index, !!item.path)));
        applySlotState(cell, "audio", item);
        cell.title = "点击选择音频（也可直接拖入）";
        return;
    }

    const body = el("div", "mk-h3m-audio");
    thumb.appendChild(body);

    // 第一行：文件名 + 总时长
    const row1 = el("div", "mk-h3m-arow1");
    const nameText = el("div", "mk-h3m-aname", fileNameOf(item.path));
    nameText.title = item.path;
    row1.appendChild(nameText);
    const durText = el("div", "mk-h3m-adur", "");
    row1.appendChild(durText);
    body.appendChild(row1);

    // 迷你波形
    body.appendChild(miniWaveEl(item.path));

    // 播放控制 + 进度条
    const row2 = el("div", "mk-h3m-arow2");
    const audio = document.createElement("audio");
    audio.preload = "metadata";
    audio.src = previewUrl("audio", item.path);
    // 挂进槽位（display:none 不占位）：脱离 DOM 的 <audio> 重绘时抓不到，
    // 会一直播下去 —— 这就是「改了时长，旧的那条还在放被裁掉部分」的根源。
    audio.style.display = "none";
    audio.dataset.mkH3mAudio = "1";
    thumb.appendChild(audio);

    const playBtn = el("button", "mk-h3m-play");
    playBtn.type = "button";
    playBtn.title = "试听（按「开始时间 / 音频时长」预览）";
    playBtn.appendChild(icon("play"));
    row2.appendChild(playBtn);

    const track = el("div", "mk-h3m-track");
    const trimRange = el("div", "mk-h3m-rg");
    const fill = el("div", "mk-h3m-fl");
    track.appendChild(trimRange);
    track.appendChild(fill);
    row2.appendChild(track);
    const timeText = el("span", "mk-h3m-atime", "");
    row2.appendChild(timeText);
    body.appendChild(row2);

    const start = Math.max(0, toNum(item.start, 0));
    const dur = Math.max(0, toNum(item.duration, 0));
    // 试听区间：start ~ start+dur（dur=0 → 到结尾）。播放只能在这个窗口里跑。
    const trimEnd = dur > 0 ? start + dur : Infinity;
    const inWindow = (t) => t >= start - 0.01 && t < trimEnd - 0.005;

    const paintTime = () => {
        const total = Number.isFinite(audio.duration) ? audio.duration : 0;
        const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
        const pct = total > 0 ? clamp((cur / total) * 100, 0, 100) : 0;
        fill.style.width = `${pct}%`;
        const trimTo = dur > 0 ? Math.min(total || (start + dur), start + dur) : total;
        timeText.textContent = `${fmtShort(cur)}/${fmtShort(total)}`;
        timeText.title = `播放进度 ${fmtTime(cur)} / ${fmtTime(total)}；实际取用 ${trimNum(start)}–${trimTo.toFixed(2)} 秒`;
        if (total > 0) durText.textContent = fmtShort(total);
    };

    const paintTrim = () => {
        const total = Number.isFinite(audio.duration) ? audio.duration : 0;
        if (total <= 0) { trimRange.style.left = "0%"; trimRange.style.width = "100%"; return; }
        const s = clamp(start, 0, total);
        const e = dur > 0 ? clamp(s + dur, 0, total) : total;
        trimRange.style.left = `${(s / total) * 100}%`;
        trimRange.style.width = `${Math.max(0, ((e - s) / total) * 100)}%`;
    };

    audio.addEventListener("loadedmetadata", () => {
        paintTrim();
        // 载入后光标默认停在裁剪起点（而不是 0），所见即所取
        if (start > 0 && start < (audio.duration || 0)) {
            try { audio.currentTime = start; } catch (_) {}
        }
        paintTime();
    });
    audio.addEventListener("timeupdate", () => {
        const cur = audio.currentTime || 0;
        if (cur >= trimEnd - 0.01) {
            // 到裁剪末尾：停下并回到起点，下次点播放重头放这一小段
            audio.pause();
            try { audio.currentTime = start; } catch (_) {}
        } else if (cur < start - 0.01) {
            // 进度被拖到裁剪区之前（或残留位置）：拉回起点
            try { audio.currentTime = start; } catch (_) {}
        }
        paintTime();
    });
    audio.addEventListener("play", () => {
        playBtn.innerHTML = "";
        playBtn.appendChild(icon("pause"));
        // 关键：每次起播都确保落在裁剪窗口内（否则会放出被裁掉的部分）
        const cur = audio.currentTime || 0;
        if (!inWindow(cur)) {
            try { audio.currentTime = start; } catch (_) {}
        }
    });
    const toPlayIcon = () => {
        playBtn.innerHTML = "";
        playBtn.appendChild(icon("play"));
    };
    audio.addEventListener("pause", toPlayIcon);
    audio.addEventListener("ended", toPlayIcon);
    audio.addEventListener("error", () => { durText.textContent = "无法预览"; });

    playBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    playBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (audio.paused) {
            // 同时只允许一个音频在响
            document.querySelectorAll("audio[data-mk-h3m-audio]").forEach((a) => {
                if (a !== audio) { try { a.pause(); } catch (_) {} }
            });
            audio.dataset.mkH3mAudio = "1";
            if (!inWindow(audio.currentTime || 0)) {
                try { audio.currentTime = start; } catch (_) { /* 元数据未就绪 */ }
            }
            audio.play().catch((err) => notify(`无法播放：${err.message || err}`, true));
        } else {
            audio.pause();
        }
    });

    let seeking = false;
    const seek = (ev) => {
        const rect = track.getBoundingClientRect();
        if (!rect.width || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
        const ratio = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
        try { audio.currentTime = ratio * audio.duration; } catch (_) {}
        paintTime();
    };
    // 用 pointer capture 拖动进度条：不在 window 上挂监听，重绘后不会累积泄漏
    track.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        seeking = true;
        try { track.setPointerCapture?.(e.pointerId); } catch (_) {}
        seek(e);
    });
    track.addEventListener("pointermove", (e) => { if (seeking) seek(e); });
    const endSeek = (e) => {
        seeking = false;
        try { track.releasePointerCapture?.(e.pointerId); } catch (_) {}
    };
    track.addEventListener("pointerup", endSeek);
    track.addEventListener("pointercancel", endSeek);
    // 进度条的 click 不能冒泡到格子（否则会被当成「换素材」）
    track.addEventListener("click", (e) => e.stopPropagation());

    thumb.appendChild(numberBadge(String(index + 1).padStart(2, "0")));
    thumb.appendChild(toggleSwitch(item.enabled, (on) => {
        const s = readSettings(node);
        s.audios[index].enabled = on;
        persistSettings(node);
        renderSlot(node, "audio", index);
    }));
    if (!item.enabled) thumb.appendChild(el("span", "mk-h3m-offlabel", "已关闭"));

    const trimText = dur > 0
        ? `取 ${trimNum(start)} – ${start + dur}s`
        : `取 ${trimNum(start)}s → 结尾`;
    const spec = item.enabled
        ? specNodeOf([{ text: trimText.split(" ")[0] + " " },
                      { text: trimText.slice(trimText.indexOf(" ") + 1), strong: true }])
        : specNodeOf([{ text: "已关闭 · 不送总线" }]);
    spec.title = `取用区间：${trimText}`;
    cell.appendChild(footBar(spec, () => openParamDialog(node, "audio", index), "音频裁剪",
        slotActions(node, "audio", index, !!item.path)));

    applySlotState(cell, "audio", item);
    paintTime();
}

// ── 视频槽位（正方形预览 + 参数底栏） ──────────────────────

function videoSpecParts(item) {
    const parts = [];
    parts.push({ text: item.force_rate > 0 ? `${trimNum(item.force_rate)}fps` : "原帧率", strong: true });
    if (item.skip > 0) parts.push({ text: ` · 跳${item.skip}帧` });
    parts.push({ text: ` · ${(item.width || item.height) ? `${item.width || "auto"}×${item.height || "auto"}` : "原尺寸"}` });
    parts.push({ text: ` · ${item.cap > 0 ? `${item.cap}帧` : "不限帧"}` });
    return parts;
}

function renderVideoSlot(node, index, cell) {
    const settings = readSettings(node);
    const item = settings.videos[index];
    cell.innerHTML = "";

    const thumb = el("div", "mk-h3m-thumb");
    cell.appendChild(thumb);

    if (item.path) {
        const video = document.createElement("video");
        video.src = previewUrl("video", item.path);
        video.poster = videoThumbUrl(item.path);
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.dataset.mkH3mVideo = "1";
        // 同图片：完整显示（竖屏视频左右留边，横屏上下留边）
        video.style.cssText = "width:100%;height:100%;object-fit:contain;display:block;";
        thumb.appendChild(video);

        const playHint = el("div", "mk-h3m-vplay");
        playHint.appendChild(icon("play"));
        thumb.appendChild(playHint);

        // 右下角小角标：时长（强制帧率时补上 fps），元数据到了才写字
        const vbadge = el("span", "mk-h3m-vbadge", "");
        const paintBadge = (sec) => {
            const bits = [];
            if (Number.isFinite(sec) && sec > 0) {
                const m = Math.floor(sec / 60);
                const s = Math.round(sec - m * 60);
                bits.push(`${m}:${String(s).padStart(2, "0")}`);
            }
            if (item.force_rate > 0) bits.push(`${trimNum(item.force_rate)}fps`);
            vbadge.textContent = bits.join(" · ");
            vbadge.style.display = bits.length ? "flex" : "none";
        };
        paintBadge(NaN);
        video.addEventListener("loadedmetadata", () => paintBadge(video.duration));
        thumb.appendChild(vbadge);

        video.addEventListener("click", (e) => {
            e.stopPropagation();
            if (video.paused) {
                document.querySelectorAll("video[data-mk-h3m-video]").forEach((v) => {
                    if (v !== video) { try { v.pause(); } catch (_) {} }
                });
                video.dataset.mkH3mVideo = "1";
                video.play().catch(() => {});
            } else {
                video.pause();
            }
        });
        video.addEventListener("play", () => { playHint.classList.add("is-hidden"); });
        video.addEventListener("pause", () => { playHint.classList.remove("is-hidden"); });
        // 浏览器不支持该编码（HEVC/H.265 等）→ 首帧缩略图兜底，预览窗不会空白
        video.addEventListener("error", () => {
            thumb.innerHTML = "";
            const poster = document.createElement("img");
            poster.src = videoThumbUrl(item.path);
            poster.draggable = false;
            thumb.appendChild(poster);
            thumb.appendChild(el("div", "mk-h3m-grad"));
            const tip = el("div", "mk-h3m-vbadge", "首帧预览");
            tip.style.right = "5px";
            thumb.appendChild(tip);
            // 角标/开关等零件是后面挂的，这里重画一遍
            renderSlotDecor();
        });

        thumb.appendChild(el("div", "mk-h3m-grad"));

        const renderSlotDecor = () => {
            thumb.appendChild(numberBadge(String(index + 1).padStart(2, "0")));
            thumb.appendChild(toggleSwitch(item.enabled, (on) => {
                const s = readSettings(node);
                s.videos[index].enabled = on;
                persistSettings(node);
                renderSlot(node, "video", index);
            }));
            if (!item.enabled) thumb.appendChild(el("span", "mk-h3m-offlabel", "已关闭"));
        };
        renderSlotDecor();

        const fname = el("div", "mk-h3m-fname", fileNameOf(item.path));
        fname.title = item.path;
        thumb.appendChild(fname);
    } else {
        thumb.appendChild(emptyBody("video"));
        thumb.appendChild(numberBadge(String(index + 1).padStart(2, "0")));
        thumb.appendChild(toggleSwitch(item.enabled, (on) => {
            const s = readSettings(node);
            s.videos[index].enabled = on;
            persistSettings(node);
            renderSlot(node, "video", index);
        }));
    }

    const parts = item.path && !item.enabled
        ? [{ text: "已关闭 · 不送总线" }]
        : (item.path ? videoSpecParts(item) : [{ text: "未载入" }]);
    const spec = specNodeOf(parts);
    spec.title = "当前视频参数：" + parts.map((p) => p.text).join("");
    cell.appendChild(footBar(spec, () => openParamDialog(node, "video", index), "视频设置",
        slotActions(node, "video", index, !!item.path)));

    applySlotState(cell, "video", item);
    cell.title = item.path ? `${item.path}\n点击可更换视频` : "点击选择视频（也可直接拖入）";
}

// ── 槽位渲染分发 ─────────────────────────────────────────

const KIND_COUNT = { image: IMG_COUNT, audio: AUDIO_COUNT, video: VIDEO_COUNT };

// 重绘前必须把旧播放器停掉：脱离 DOM 的 <audio>/<video> 仍会继续播放，
// 造成「改了音频时长，旧的那条还在放被裁掉的部分」这种假象。
function stopMediaIn(el) {
    if (!el || !el.querySelectorAll) return;
    el.querySelectorAll("audio, video").forEach((m) => {
        try { m.pause(); } catch (_) { /* ignore */ }
        try {
            m.removeAttribute("src");
            m.load();
        } catch (_) { /* ignore */ }
    });
}

function slotCell(node, kind, index) {
    const st = node.__mkH3M;
    return st?.cells?.[kind]?.[index] || null;
}

function renderSlot(node, kind, index) {
    const cell = slotCell(node, kind, index);
    if (!cell) return;
    stopMediaIn(cell);
    if (kind === "image") renderImageSlot(node, index, cell);
    else if (kind === "audio") renderAudioSlot(node, index, cell);
    else renderVideoSlot(node, index, cell);
    updateSectionMeta(node);       // 分组头的「已启用」与面板头的统计
    node.setDirtyCanvas?.(true, true);
}

function renderAllSlots(node) {
    for (const kind of ["image", "audio", "video"]) {
        for (let i = 0; i < KIND_COUNT[kind]; i++) renderSlot(node, kind, i);
    }
    // 重绘后内容高度可能变化（无滚动条模式）→ 让节点高度重新贴合
    setTimeout(() => {
        try { node.__mkH3M?.fitPanelHeight?.(); } catch (_) {}
    }, 40);
}

// ── 音频裁剪面板：波形图 + 拖拽框选 + 试听 ─────────────────

const WAVE_BUCKETS = 600;

function attachWaveTrimmer(host, item, current, syncFields) {
    const head = el("div", "mk-h3m-wavebar");
    const playBtn = el("button", "mk-h3m-play");
    playBtn.type = "button";
    playBtn.title = "按当前裁剪区间试听";
    playBtn.appendChild(icon("play"));
    const info = el("div", "mk-h3m-waveinfo", "加载波形…");
    head.appendChild(playBtn);
    head.appendChild(info);
    const right = el("div", "mk-h3m-waveinfo", "");
    right.style.marginLeft = "auto";
    head.appendChild(right);

    const canvas = document.createElement("canvas");
    canvas.className = "mk-h3m-wavecanvas";

    const legend = el("div", "mk-h3m-wavelegend", "在波形上拖动框选；拖两端手柄微调；点空白重新框选");

    const audio = document.createElement("audio");
    audio.preload = "auto";
    audio.style.display = "none";

    host.appendChild(head);
    host.appendChild(canvas);
    host.appendChild(legend);
    host.appendChild(audio);

    const state = { dur: 0, peaks: null, buckets: 0, maxAbs: 1, playPos: -1 };
    const round2 = (v) => Math.round(v * 100) / 100;

    // 当前生效区间：duration = 0 视为「到结尾」
    const trimRange = () => {
        const total = state.dur;
        const s = clamp(toNum(current.start, 0), 0, total || 0);
        const d = Math.max(0, toNum(current.duration, 0));
        const e = d > 0 ? Math.min(total, s + d) : total;
        return [s, Math.max(s + 0.01, e)];
    };

    const draw = () => {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        const dpr = window.devicePixelRatio || 1;
        const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
        if (canvas.width !== pw || canvas.height !== ph) {
            canvas.width = pw;
            canvas.height = ph;
        }
        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const mid = h / 2;
        ctx.strokeStyle = "rgba(140,150,170,.22)";
        ctx.beginPath();
        ctx.moveTo(0, Math.round(mid) + .5);
        ctx.lineTo(w, Math.round(mid) + .5);
        ctx.stroke();

        if (!state.peaks || !state.buckets || state.dur <= 0) return;

        const [s, e] = trimRange();
        const xs = (s / state.dur) * w;
        const xe = (e / state.dur) * w;

        // 选区底色
        ctx.fillStyle = "rgba(167,139,250,.14)";
        ctx.fillRect(xs, 0, Math.max(1, xe - xs), h);

        // 波形
        const step = w / state.buckets;
        const amp = (mid - 4) / state.maxAbs;
        for (let i = 0; i < state.buckets; i++) {
            const mn = state.peaks[2 * i], mx = state.peaks[2 * i + 1];
            if (mn === undefined || mx === undefined) continue;
            const x = i * step;
            const y0 = mid - mx * amp, y1 = mid - mn * amp;
            const inSel = (x + step) >= xs && x <= xe;
            ctx.fillStyle = inSel ? "rgba(150,124,245,.95)" : "rgba(140,150,170,.4)";
            ctx.fillRect(x, Math.min(y0, y1), Math.max(1, step * 0.9),
                         Math.max(1, Math.abs(y1 - y0)));
        }

        // 两端手柄
        ctx.fillStyle = "#8f74f5";
        ctx.fillRect(xs - 1, 0, 2.5, h);
        ctx.fillRect(xe - 1.5, 0, 2.5, h);

        // 播放头
        if (state.playPos >= 0) {
            ctx.fillStyle = "#ff7b72";
            ctx.fillRect((state.playPos / state.dur) * w - 1, 0, 2, h);
        }
    };

    const paintInfo = () => {
        if (!state.dur) return;
        const [s, e] = trimRange();
        info.textContent = `时长 ${fmtTime(state.dur)}`;
        right.textContent = `取 ${s.toFixed(2)} – ${e.toFixed(2)} s`;
        legend.textContent =
            `共 ${(e - s).toFixed(2)}s  ·  拖动框选 / 拖手柄微调 / 空白处重选 · 确定后生效`;
    };

    const syncAll = () => { syncFields?.(); paintInfo(); draw(); };

    // ── 拖拽交互 ──────────────────────────────────────────
    const timeAt = (clientX) => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || state.dur <= 0) return 0;
        return clamp((clientX - rect.left) / rect.width, 0, 1) * state.dur;
    };

    let drag = null;
    canvas.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        if (state.dur <= 0) return;
        const t = timeAt(e.clientX);
        const [s, en] = trimRange();
        const tol = state.dur * 0.02;                 // 手柄判定半径（约 2% 宽度）
        if (Math.abs(t - s) <= tol) drag = { mode: "start" };
        else if (Math.abs(t - en) <= tol) drag = { mode: "end" };
        else if (t > s && t < en) drag = { mode: "move", grab: t - s };
        else {
            drag = { mode: "new", anchor: t };
            current.start = round2(t);
            current.duration = 0;                     // 先当成「到结尾」，拖开再定
            syncAll();
        }
        try { canvas.setPointerCapture?.(e.pointerId); } catch (_) {}
        if (drag.mode !== "new") draw();
    });

    canvas.addEventListener("pointermove", (e) => {
        if (!drag) return;
        e.stopPropagation();
        const t = timeAt(e.clientX);
        const total = state.dur;
        const [s, en] = trimRange();
        if (drag.mode === "start") {
            const ns = clamp(t, 0, en - 0.02);
            current.start = round2(ns);
            current.duration = en >= total - 0.005 ? 0 : round2(en - ns);
            syncAll();
        } else if (drag.mode === "end") {
            const ne = clamp(t, s + 0.02, total);
            current.start = round2(s);
            current.duration = ne >= total - 0.005 ? 0 : round2(ne - s);
            syncAll();
        } else if (drag.mode === "move") {
            const span = Math.max(0.02, en - s);
            const ns = clamp(t - drag.grab, 0, Math.max(0, total - span));
            current.start = round2(ns);
            if (current.duration > 0) current.duration = round2(span);
            syncAll();
        } else if (drag.mode === "new") {
            const a = drag.anchor;
            const lo = Math.min(a, t), hi = Math.max(a, t);
            current.start = round2(lo);
            current.duration = hi >= total - 0.005 ? 0 : round2(hi - lo);
            syncAll();
        }
    });

    const endDrag = (e) => {
        if (!drag) return;
        drag = null;
        try { canvas.releasePointerCapture?.(e.pointerId); } catch (_) {}
        syncAll();
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    // ── 试听（只在裁剪区间内放）───────────────────────────
    const ensureSrc = () => {
        if (audio.src || !item.path) return;
        audio.src = previewUrl("audio", item.path);
        audio.load();
    };
    playBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    playBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (!item.path) { notify("这个槽位还没选音频", true); return; }
        ensureSrc();
        if (!audio.paused) { audio.pause(); return; }
        const [s] = trimRange();
        try { audio.currentTime = s; } catch (_) { /* 元数据未就绪 */ }
        audio.play().catch((err) => notify(`无法播放：${err.message || err}`, true));
    });
    const paintPlayBtn = (playing) => {
        playBtn.innerHTML = "";
        playBtn.appendChild(icon(playing ? "pause" : "play"));
    };
    audio.addEventListener("play", () => paintPlayBtn(true));
    audio.addEventListener("pause", () => {
        paintPlayBtn(false);
        state.playPos = -1;
        draw();
    });
    audio.addEventListener("timeupdate", () => {
        const [s, en] = trimRange();
        state.playPos = Number.isFinite(audio.currentTime) ? audio.currentTime : -1;
        if (state.playPos >= en - 0.01) {
            audio.pause();
            try { audio.currentTime = s; } catch (_) {}
            state.playPos = -1;
        }
        draw();
    });
    audio.addEventListener("error", () => { info.textContent = "音频无法预览（格式不被浏览器支持）"; });

    // ── 拉波形 ────────────────────────────────────────────
    (async () => {
        if (!item.path) {
            info.textContent = "未选择音频";
            return;
        }
        try {
            const r = await fetch(
                `${AUDIO_WAVEFORM}?path=${encodeURIComponent(item.path)}&buckets=${WAVE_BUCKETS}`,
                { cache: "no-cache" });
            const d = await r.json().catch(() => ({}));
            if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
            state.dur = Math.max(0, Number(d.duration) || 0);
            state.peaks = Array.isArray(d.peaks) ? d.peaks : [];
            state.buckets = Math.max(0, Number(d.buckets) || 0);
            let maxAbs = 0;
            for (const v of state.peaks) maxAbs = Math.max(maxAbs, Math.abs(Number(v) || 0));
            state.maxAbs = maxAbs || 1;
            // 把越界的裁剪参数收回有效范围
            if (state.dur > 0) {
                if (toNum(current.start, 0) > state.dur) current.start = 0;
                if (toNum(current.duration, 0) > state.dur) current.duration = 0;
            }
            syncAll();
            requestAnimationFrame(draw);
        } catch (err) {
            info.textContent = `波形加载失败：${err.message || err}`;
        }
    })();

    // 对话框宽度变化时重绘
    if (typeof ResizeObserver !== "undefined") {
        try { new ResizeObserver(() => draw()).observe(canvas); } catch (_) {}
    }
    requestAnimationFrame(() => { paintInfo(); draw(); });
}

// ── 参数对话框（图片 / 视频 / 音频共用） ─────────────────────

const DIALOG_ID = "mk-h3m-param-dialog";

const DIALOG_TITLES = {
    image: ["image", "图片", "设置"],
    video: ["video", "视频", "设置"],
    audio: ["audio", "音频", "裁剪"],
};
const DIALOG_FIELDS = { image: IMAGE_FIELDS, video: VIDEO_FIELDS, audio: AUDIO_FIELDS };
// 「确定」时写回的键：音频没有数字字段，但波形拖出来的 start/duration 仍要落盘
const DIALOG_KEYS = {
    image: ["scale_mode", "target_megapixels", "size_multiple", "scale_method"],
    audio: ["start", "duration"],
    video: ["force_rate", "skip", "width", "height", "cap"],
};

let dialogKeyHandler = null;

function closeDialog() {
    const overlay = document.getElementById(DIALOG_ID);
    if (dialogKeyHandler) {
        document.removeEventListener("keydown", dialogKeyHandler, true);
        dialogKeyHandler = null;
    }
    if (!overlay) return;
    // 关掉正在试听的音频/视频，避免后台继续播
    overlay.querySelectorAll("audio, video").forEach((m) => {
        try { m.pause(); m.removeAttribute("src"); m.load(); } catch (_) { /* ignore */ }
    });
    overlay.remove();
}

function openParamDialog(node, kind, index) {
    closeDialog();
    const settings = readSettings(node);
    const list = settings[`${kind}s`];
    const item = list[index];
    if (!item) return;

    const fields = DIALOG_FIELDS[kind] || AUDIO_FIELDS;
    const [icoName, cn, action] = DIALOG_TITLES[kind] || ["sliders", "槽位", "设置"];
    const title = `${cn}${index + 1} ${action}`;
    const sub = item.path ? fileNameOf(item.path) : "（未选择素材，参数会先保存，选好素材后生效）";

    const overlay = el("div", "mk-h3m-modal");
    overlay.id = DIALOG_ID;
    overlay.addEventListener("mousedown", (e) => {
        if (e.target === overlay) closeDialog();
    });

    const panel = el("div", "mk-h3m-dlg");
    overlay.appendChild(panel);

    // 头：图标 + 标题 + 文件名 + 关闭
    const head = el("div", "mk-h3m-dlghead");
    const ico = el("div", "mk-h3m-dlgico");
    ico.appendChild(icon(icoName));
    head.appendChild(ico);
    const titleBox = el("div");
    titleBox.style.minWidth = "0";
    titleBox.appendChild(el("div", "mk-h3m-dlgt", title));
    const subEl = el("div", "mk-h3m-dlgs", sub);
    subEl.title = sub;
    titleBox.appendChild(subEl);
    head.appendChild(titleBox);
    const xBtn = el("button", "mk-h3m-x");
    xBtn.type = "button";
    xBtn.title = "关闭";
    xBtn.appendChild(icon("close"));
    xBtn.addEventListener("click", closeDialog);
    head.appendChild(xBtn);
    panel.appendChild(head);

    const body = el("div", "mk-h3m-dlgbody");
    panel.appendChild(body);

    const current = { ...item };   // 对话框内的编辑缓冲，确定时整体写回
    const rows = [];               // 用于 showIf 动态显隐

    // 音频：先摆一块波形区域（字段渲染完再异步填内容）
    let waveHost = null;
    if (kind === "audio") {
        // 音频弹窗里没有数字字段了，整个 body 就是一块波形 → 去掉多余的下边距
        body.classList.add("is-waveonly");
        waveHost = el("div", "mk-h3m-wavehost");
        body.appendChild(waveHost);
    }

    const refreshVisibility = () => {
        for (const r of rows) {
            const on = !r.field.showIf || r.field.showIf(current);
            r.row.style.display = on ? "flex" : "none";
            if (r.hint) r.hint.style.display = on ? "block" : "none";
        }
    };

    const labelOf = (field) => el("label", null, field.label);

    // 数字字段：− [数值 单位] +（可按住连续调）
    const buildNumberField = (field) => {
        const row = el("div", "mk-h3m-field");
        row.appendChild(labelOf(field));

        const stepVal = Number(field.step ?? 1);
        const dec = stepDecimals(field.step);

        const mkStepBtn = (icoName, title) => {
            const b = el("button", "mk-h3m-step");
            b.type = "button";
            b.title = title;
            b.style.userSelect = "none";
            b.style.touchAction = "none";
            b.appendChild(icon(icoName));
            return b;
        };
        const decBtn = mkStepBtn("minus", `减 ${stepVal}${field.unit || ""}（可按住连续调整）`);
        const incBtn = mkStepBtn("plus", `加 ${stepVal}${field.unit || ""}（可按住连续调整）`);

        const box = el("div", "mk-h3m-numbox");
        const input = document.createElement("input");
        input.type = "number";
        input.step = String(stepVal);
        if (field.min !== undefined) input.min = String(field.min);
        if (field.max !== undefined) input.max = String(field.max);
        // 按步长补零（0.01 步长 → 1.00），和底栏摘要里的写法一致
        const fmtVal = (v) => (dec === 0 ? String(Math.round(toNum(v, 0))) : toNum(v, 0).toFixed(dec));
        input.value = fmtVal(current[field.key] ?? 0);
        box.appendChild(input);
        if (field.unit) box.appendChild(el("span", "mk-h3m-unit", field.unit));

        const num = el("div", "mk-h3m-num");
        num.appendChild(decBtn);
        num.appendChild(box);
        num.appendChild(incBtn);
        row.appendChild(num);
        body.appendChild(row);

        const writeBuf = (v) => {
            current[field.key] = dec === 0 ? Math.round(v) : Number(v.toFixed(dec));
            refreshVisibility();
        };
        const nudge = (dir) => {
            let v = toNum(input.value, 0) + dir * stepVal;
            if (field.min !== undefined) v = Math.max(field.min, v);
            if (field.max !== undefined) v = Math.min(field.max, v);
            // 按步长精度取整，杜绝 0.01 步进累积出 4.0100000001 这种尾巴
            v = dec === 0 ? Math.round(v) : Number(v.toFixed(dec));
            input.value = dec === 0 ? String(v) : v.toFixed(dec);
            writeBuf(v);
        };
        bindHoldRepeat(decBtn, () => nudge(-1));
        bindHoldRepeat(incBtn, () => nudge(1));
        input.addEventListener("input", () => {
            let v = toNum(input.value, 0);
            if (field.min !== undefined) v = Math.max(field.min, v);
            if (field.max !== undefined) v = Math.min(field.max, v);
            writeBuf(v);
        });

        let hint = null;
        if (field.hint) {
            hint = el("div", "mk-h3m-hint", field.hint);
            body.appendChild(hint);
        }

        return { row, hint, input };
    };

    // 下拉字段
    const buildSelectField = (field) => {
        const row = el("div", "mk-h3m-field");
        row.appendChild(labelOf(field));

        const sel = document.createElement("select");
        sel.className = "mk-h3m-sel";
        for (const opt of field.options) {
            const o = document.createElement("option");
            o.value = String(opt.value);
            o.textContent = opt.label;
            // 原生下拉的弹层不继承父级配色：逐项指定，深色主题下不会白底白字
            o.style.background = "var(--mk-h3m-bg)";
            o.style.color = "var(--mk-h3m-text)";
            sel.appendChild(o);
        }
        sel.value = String(current[field.key] ?? field.options[0].value);
        sel.addEventListener("change", () => {
            current[field.key] = field.numeric ? toNum(sel.value, 0) : sel.value;
            refreshVisibility();
        });
        sel.addEventListener("mousedown", (e) => e.stopPropagation());
        row.appendChild(sel);
        body.appendChild(row);

        let hint = null;
        if (field.hint) {
            hint = el("div", "mk-h3m-hint", field.hint);
            body.appendChild(hint);
        }
        return { row, hint };
    };

    // 分段控件（两选一用按钮，比下拉直观）
    const buildSegField = (field) => {
        const row = el("div", "mk-h3m-field");
        row.appendChild(labelOf(field));

        const seg = el("div", "mk-h3m-seg");
        const btns = [];
        for (const opt of field.options) {
            const b = el("button", null, opt.label);
            b.type = "button";
            b.dataset.value = String(opt.value);
            b.classList.toggle("is-on", String(current[field.key]) === String(opt.value));
            b.addEventListener("mousedown", (e) => e.stopPropagation());
            b.addEventListener("click", (e) => {
                e.stopPropagation();
                current[field.key] = String(opt.value);
                for (const other of btns) other.classList.toggle("is-on", other === b);
                refreshVisibility();
            });
            btns.push(b);
            seg.appendChild(b);
        }
        row.appendChild(seg);
        body.appendChild(row);

        let hint = null;
        if (field.hint) {
            hint = el("div", "mk-h3m-hint", field.hint);
            body.appendChild(hint);
        }
        return { row, hint };
    };

    for (const field of fields) {
        let built;
        if (field.type === "select") built = buildSelectField(field);
        else if (field.type === "seg") built = buildSegField(field);
        else built = buildNumberField(field);
        rows.push({ field, ...built });
    }
    refreshVisibility();

    // 音频裁剪面板：波形 + 拖拽框选 + 试听（字段就绪后再挂，拖动时可同步输入框）
    if (kind === "audio" && waveHost) {
        attachWaveTrimmer(waveHost, item, current);
    }

    const btnRow = el("div", "mk-h3m-dlgfoot");
    const cancel = el("button", "mk-h3m-btn is-ghost", "取消");
    cancel.type = "button";
    cancel.addEventListener("click", closeDialog);
    const ok = el("button", "mk-h3m-btn is-primary", "确定");
    ok.type = "button";
    btnRow.appendChild(cancel);
    btnRow.appendChild(ok);
    panel.appendChild(btnRow);

    const commit = () => {
        const latest = readSettings(node);
        const target = latest[`${kind}s`][index];
        for (const key of (DIALOG_KEYS[kind] || [])) {
            if (key in current) target[key] = current[key];
        }
        persistSettings(node);
        closeDialog();
        renderSlot(node, kind, index);
    };
    ok.addEventListener("click", commit);

    dialogKeyHandler = (e) => {
        if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) {
            e.preventDefault();
            commit();
        } else if (e.key === "Escape") {
            e.preventDefault();
            closeDialog();
        }
    };
    document.addEventListener("keydown", dialogKeyHandler, true);

    document.body.appendChild(overlay);
    setTimeout(() => {
        try {
            // 优先聚焦数值框 / 下拉；只有分段控件的弹窗就不抢焦点（否则按钮会顶出焦点框）
            const firstInput = body.querySelector("input, select");
            firstInput?.focus?.();
            firstInput?.select?.();
        } catch (_) {}
    }, 30);
}

// ── 节点装配 ─────────────────────────────────────────────

// 分组折叠状态：存在节点 properties（随工作流保存），键名沿用包内 mk_ 前缀
const FOLDED_KEY = "mk_h3m_folded";

function readFolded(node, kind, fallback) {
    const m = node.properties?.[FOLDED_KEY];
    return (m && typeof m[kind] === "boolean") ? m[kind] : fallback;
}

function writeFolded(node, kind, folded) {
    if (!node.properties) node.properties = {};
    const cur = node.properties[FOLDED_KEY];
    const m = (cur && typeof cur === "object") ? { ...cur } : {};
    m[kind] = folded;
    node.properties[FOLDED_KEY] = m;
    try { node.graph?.setDirtyCanvas?.(true, true); } catch (_) {}
}

function buildSlotGrid(node, kind, count, start = 0) {
    const grid = el("div", "mk-h3m-grid");
    if (!start) node.__mkH3M.cells[kind] = [];
    for (let i = start; i < start + count; i++) {
        const cell = slotShell(kind, i);
        bindDropTarget(node, cell, kind, i);
        cell.addEventListener("mousedown", (e) => {
            // 左键点空白处 = 选/换素材（开关、按钮自己 stopPropagation）
            if (e.button !== 0) return;
            e.stopPropagation();
        });
        cell.addEventListener("click", (e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            pickFile(node, kind, i);
        });
        node.__mkH3M.cells[kind][i] = cell;
        grid.appendChild(cell);
    }
    return grid;
}

// 折叠头（整组 / 参考图的三档共用）：点标题行切换，折叠只藏显示、不影响装载
function makeFoldHeader(node, key, opts, applyFold) {
    const { kind, title, range, defaultFolded, small } = opts;
    const header = el("div", small ? "mk-h3m-rowhead" : "mk-h3m-sechead");
    header.title = "点击折叠 / 展开（折叠只影响显示，装载照旧）";

    header.appendChild(icon("chevron", "mk-h3m-chev"));
    let metaEl = null;
    if (!small) {
        const ico = el("span", "mk-h3m-secico is-" + (kind === "image" ? "img" : kind === "audio" ? "aud" : "vid"));
        ico.appendChild(icon(kind));
        header.appendChild(ico);
        header.appendChild(el("span", "mk-h3m-sectitle", title));
        if (range) header.appendChild(el("span", "mk-h3m-secrange", range));
        const meta = el("span", "mk-h3m-secmeta", "");
        header.appendChild(meta);
        metaEl = meta;
    } else {
        header.appendChild(el("span", "mk-h3m-rowt", title));
        const div = el("span", "mk-h3m-rowdiv");
        header.appendChild(div);
        const meta = el("span", "mk-h3m-rowm", "");
        header.appendChild(meta);
        metaEl = meta;
    }

    let folded = readFolded(node, key, defaultFolded);
    const paint = () => {
        header.classList.toggle("is-folded", folded);
        // 整组的折叠状态挂在 .mk-h3m-sec 上（CSS 用它转箭头 / 藏内容）
        if (!small) header.parentElement?.classList.toggle("is-folded", folded);
    };
    const setFold = (f, write = true) => {
        folded = !!f;
        paint();
        applyFold?.(folded);
        if (write) writeFolded(node, key, folded);
    };
    paint();
    applyFold?.(folded);

    header.addEventListener("pointerdown", (e) => e.stopPropagation());
    header.addEventListener("mousedown", (e) => e.stopPropagation());
    header.addEventListener("click", (e) => {
        e.stopPropagation();
        setFold(!folded);
        // 折叠 / 展开后让节点高度重新贴合内容（允许收缩，否则底部会永远留一截）
        setTimeout(() => {
            try { node.__mkH3M?.fitPanelHeight?.(true); } catch (_) {}
        }, 30);
    });

    return { header, meta: metaEl, setFold, isFolded: () => folded };
}

// 可折叠分组：标题行可点，折叠时只藏显示、不影响装载
function buildSection(node, kind, title, count, defaultFolded) {
    const sec = el("section", "mk-h3m-sec");
    sec.dataset.kind = kind;
    const body = el("div", "mk-h3m-secbody");
    const grid = buildSlotGrid(node, kind, count, 0);

    const hdr = makeFoldHeader(node, kind,
        { kind, title, range: `1–${count}`, defaultFolded, small: false },
        (folded) => { body.style.display = folded ? "none" : "flex"; });

    body.appendChild(grid);
    sec.appendChild(hdr.header);
    sec.appendChild(body);
    sec.classList.toggle("is-folded", hdr.isFolded());

    node.__mkH3M.sections[kind] = {
        sec, header: hdr.header, body, meta: hdr.meta, setFold: hdr.setFold,
    };
    return sec;
}

// 参考图 1–9 再分三档折叠（1–3 / 4–6 / 7–9）：整组折叠头 + 三个小折叠头
function buildImageSection(node) {
    const sec = el("section", "mk-h3m-sec");
    sec.dataset.kind = "image";
    const body = el("div", "mk-h3m-secbody");
    node.__mkH3M.rows = [];

    for (let r = 0; r * 3 < IMG_COUNT; r++) {
        const first = r * 3 + 1;
        const last = Math.min(first + 2, IMG_COUNT);
        const grid = buildSlotGrid(node, "image", last - first + 1, r * 3);
        const hdr = makeFoldHeader(node, `image_row${r + 1}`,
            { kind: "image", title: `图 ${first} – ${last}`, defaultFolded: false, small: true },
            (folded) => { grid.style.display = folded ? "none" : "grid"; });
        body.appendChild(hdr.header);
        body.appendChild(grid);
        node.__mkH3M.rows.push({
            header: hdr.header, body: grid, meta: hdr.meta, start: r * 3,
        });
    }

    const hdr = makeFoldHeader(node, "image",
        { kind: "image", title: "参考图", range: `1–${IMG_COUNT}`, defaultFolded: false, small: false },
        (folded) => { body.style.display = folded ? "none" : "flex"; });

    sec.appendChild(hdr.header);
    sec.appendChild(body);
    sec.classList.toggle("is-folded", hdr.isFolded());
    node.__mkH3M.sections.image = {
        sec, header: hdr.header, body, meta: hdr.meta, setFold: hdr.setFold,
    };
    return sec;
}

// 面板头：logo + 标题 + 副标题 + 三类统计
function buildPanelHead(node) {
    const head = el("div", "mk-h3m-head");

    const logo = el("div", "mk-h3m-logo");
    logo.appendChild(icon("logo"));
    head.appendChild(logo);

    const titles = el("div", "mk-h3m-titles");
    titles.appendChild(el("div", "mk-h3m-title", "多媒体素材加载"));
    const sub = el("div", "mk-h3m-sub", "9 图 · 3 音频 · 3 视频 → 素材总线");
    sub.title = "执行后这里会显示实际载入数量";
    titles.appendChild(sub);
    head.appendChild(titles);
    node.__mkH3M.status = sub;

    const stats = el("div", "mk-h3m-stats");
    const mkStat = (cls, total) => {
        const s = el("span", "mk-h3m-stat " + cls);
        s.appendChild(el("i"));
        const b = el("b", null, "0");
        s.appendChild(b);
        s.appendChild(document.createTextNode(`/${total}`));
        stats.appendChild(s);
        return b;
    };
    node.__mkH3M.statImage = mkStat("is-img", IMG_COUNT);
    node.__mkH3M.statAudio = mkStat("is-aud", AUDIO_COUNT);
    node.__mkH3M.statVideo = mkStat("is-vid", VIDEO_COUNT);
    head.appendChild(stats);

    return head;
}

function buildPanel(node) {
    const root = el("div", "mk-h3m-root");
    root.addEventListener("pointerdown", (e) => e.stopPropagation());
    root.addEventListener("mousedown", (e) => e.stopPropagation());

    const panel = el("div", "mk-h3m-panel");
    panel.appendChild(buildPanelHead(node));

    // 参考图：默认展开；内部再分三档（1–3 / 4–6 / 7–9）各自可折叠
    panel.appendChild(buildImageSection(node));
    // 参考音频 / 参考视频：默认折叠（平时用不到）
    panel.appendChild(buildSection(node, "audio", "参考音频", AUDIO_COUNT, true));
    panel.appendChild(buildSection(node, "video", "参考视频", VIDEO_COUNT, true));

    root.appendChild(panel);
    return root;
}

// 工作流载入后 properties 才反序列化 → 再按存下来的折叠状态重应用一遍
function applyFoldedState(node) {
    const st = node.__mkH3M;
    if (!st?.sections) return;
    const m = node.properties?.[FOLDED_KEY];
    if (!m || typeof m !== "object") return;
    for (const kind of ["image", "audio", "video"]) {
        const sec = st.sections[kind];
        if (!sec || typeof m[kind] !== "boolean") continue;
        const folded = m[kind];
        sec.body.style.display = folded ? "none" : (kind === "image" ? "flex" : "flex");
        sec.sec.classList.toggle("is-folded", folded);
        sec.header.classList.toggle("is-folded", folded);
    }
    // 参考图的三档（1–3 / 4–6 / 7–9）
    (st.rows || []).forEach((row, i) => {
        const key = `image_row${i + 1}`;
        if (typeof m[key] !== "boolean") return;
        row.body.style.display = m[key] ? "none" : "grid";
        row.header.classList.toggle("is-folded", m[key]);
    });
    setTimeout(() => {
        // 只增不减：工作流里存的尺寸就是用户最后拖出来的尺寸，重新贴合不能把它压回去
        try { st.fitPanelHeight?.(false); } catch (_) {}
    }, 30);
}

// 面板头统计 + 分组头「已启用」+ 图 1–3 小计
function updateSectionMeta(node) {
    const st = node.__mkH3M;
    if (!st?.sections) return;
    const settings = readSettings(node);

    const stat = (kind) => {
        const list = settings[`${kind}s`] || [];
        const loaded = list.filter((it) => it.path);
        return { all: list.length, loaded: loaded.length, on: loaded.filter((it) => it.enabled).length };
    };
    const i = stat("image"), a = stat("audio"), v = stat("video");
    if (st.statImage) st.statImage.textContent = String(i.loaded);
    if (st.statAudio) st.statAudio.textContent = String(a.loaded);
    if (st.statVideo) st.statVideo.textContent = String(v.loaded);

    const paintSec = (kind, s) => {
        const sec = st.sections[kind];
        if (!sec) return;
        if (!s.loaded) {
            sec.meta.textContent = "";
            sec.meta.className = "mk-h3m-secmeta";
            return;
        }
        const closed = s.loaded - s.on;
        sec.meta.textContent = closed > 0
            ? `${s.on} 个已启用 · ${closed} 个已关闭`
            : `${s.on} 个已启用`;
        sec.meta.className = "mk-h3m-secmeta" + (s.on ? " is-ok" : "");
    };
    paintSec("image", i);
    paintSec("audio", a);
    paintSec("video", v);

    // 参考图的三档各显示自己的 x/3
    (st.rows || []).forEach((row) => {
        const slice = (settings.images || []).slice(row.start, row.start + 3);
        const n = slice.filter((it) => it.path).length;
        row.meta.textContent = n ? `${n}/3` : "";
    });
}

function setupMediaLoader(node) {
    if (node.__mkH3M) return;
    installPanelStyle();

    const widget = getSettingsWidget(node);
    node.__mkH3M = {
        settings: normalizeSettings(readWidgetValue(widget)),
        widget,
        cells: { image: [], audio: [], video: [] },
        sections: { image: null, audio: null, video: null },   // 折叠头（含已载入提示）
        status: null,
        statImage: null, statAudio: null, statVideo: null,
        // 是否由「载入工作流」配置而来：置 true 后所有自动贴合都只增不减，
        // 免得切走再切回来时把用户手动拖出来的尺寸顶回去
        configured: false,
        // 还原工作流尺寸的那一小段时间：期间的 onResize 不做自动贴合，避免把尺寸顶回内容高度
        configuring: false,
        configureTimer: null,
        // 用户手动能把节点拖到的最低高度：默认 MIN_NODE_H，主动折叠分组后随内容下调
        floorH: MIN_NODE_H,
    };

    // 隐藏内部 JSON widget（存储用，不给用户看）
    const hideTargets = new Set([SETTINGS_WIDGET]);
    for (const w of node.widgets || []) {
        if (!w || !hideTargets.has(w.name)) continue;
        w.hidden = true;
        if (!w.options) w.options = {};
        w.options.hidden = true;
        w.computeSize = () => [0, -4];
    }
    try { if (Array.isArray(node.widgets)) node.widgets = node.widgets.slice(); } catch (_) {}

    const container = buildPanel(node);
    enableWheelZoomPassthrough(container);
    enableMiddleDragPan(container);
    const dom = node.addDOMWidget?.(DOM_WIDGET_NAME, "MK_H3_MEDIA", container, {
        serialize: false,
        hideOnZoom: false,
    });
    if (dom) {
        try { delete dom.computeSize; } catch (_) { dom.computeSize = undefined; }
        dom.options = dom.options || {};
        dom.options.serialize = false;
        // 面板下沿 = 节点下沿：widget 只保证绝对下限，真正的下限由 clampSize 里的 floorH 管
        dom.options.getMinHeight = () => HARD_MIN_H;
        dom.options.getHeight = () => "100%";
        dom.computeLayoutSize = () => ({ minHeight: HARD_MIN_H, maxHeight: undefined });
    }
    node.__mkH3M.dom = dom;

    // 固定最小尺寸（宽高都锁）：拖到比下限更小会被夹回来，只能往上拉。
    // floorH 是"用户能拖到多矮"的下限：默认 MIN_NODE_H，主动折叠分组后可以一起下调
    // （否则折叠完全没意义——收起来以后底部留一大片空白）。
    const clampSize = () => {
        try {
            const w = Number(node.size?.[0]);
            const h = Number(node.size?.[1]);
            if (!Number.isFinite(w) || !Number.isFinite(h)) return;
            const floorH = Number(node.__mkH3M?.floorH) || MIN_NODE_H;
            if (w < MIN_NODE_W || h < floorH) {
                node.setSize?.([Math.max(w, MIN_NODE_W), Math.max(h, floorH)]);
            }
        } catch (_) {}
    };
    node.min_width = MIN_NODE_W;
    node.minWidth = MIN_NODE_W;
    // 高度只报绝对下限；「用户能拖到多矮」由 clampSize 里的 floorH 决定（折叠后会下调）
    node.min_height = HARD_MIN_H;
    node.minHeight = HARD_MIN_H;
    node.__mkH3M.clampSize = clampSize;

    // 面板宽度交给 CSS（width:100%）跟着节点走：这里绝不能再写 dom.width。
    // 它是 CSS 像素，而节点尺寸是画布单位，两者差一个画布缩放系数（85% 时 = 1/0.85），
    // 一旦写上，前端重新布局时会按 DOM 实际宽度反推节点宽度 → 节点被放大 1/缩放倍。

    node.__mkH3M.panel = container.firstElementChild || container;

    // 面板不留滚动条：内容多高，节点就多高。
    // 宽度变化时精确贴合（可增可减）；只拖高度时只增不减，避免和用户拖拽打架。
    let fitTimer = null;
    let verifyTimer = null;
    let fitAllowShrink = true;
    let selfResizing = false;
    // overflow:hidden 时 scrollHeight 永远 ≥ clientHeight，量不出「内容比视口矮」→ 累加子元素高度。
    // 子元素用 getBoundingClientRect（会被画布缩放），除以容器自身的缩放系数换算回 CSS px，避免取整误差。
    // 折叠起来的分组（display:none）整段跳过，连它的 gap 也不算，这样折叠后高度能真正收下去。
    const measureContentHeight = () => {
        // 量的是内层 panel 的子元素（panel 自身 height:100%，量它只会得到视口高度）
        const panelEl = node.__mkH3M?.panel || container;
        const kids = panelEl.children;
        if (!kids || !kids.length) return container.scrollHeight;
        const cs = getComputedStyle(panelEl);
        const gap = parseFloat(cs.rowGap) || 0;
        const padTop = parseFloat(cs.paddingTop) || 0;
        const padBottom = parseFloat(cs.paddingBottom) || 0;
        const rectH = container.getBoundingClientRect().height;
        const scale = (rectH > 0 && container.clientHeight > 0)
            ? rectH / container.clientHeight
            : 1;
        const safeScale = (Number.isFinite(scale) && scale > 0.05) ? scale : 1;
        let h = 0;
        let visible = 0;
        for (let i = 0; i < kids.length; i++) {
            if (kids[i].style.display === "none") continue;   // 折叠掉的整组不占高度
            const kh = kids[i].getBoundingClientRect().height;
            h += kh > 0 ? kh / safeScale : kids[i].offsetHeight;
            visible += 1;
        }
        h += gap * Math.max(0, visible - 1);
        // 外层 root 的内边距也要算进来（面板下沿 = 节点下沿）
        const rootCS = getComputedStyle(container);
        const rootPad = (parseFloat(rootCS.paddingTop) || 0) + (parseFloat(rootCS.paddingBottom) || 0);
        return Math.ceil(h + padTop + padBottom + rootPad);
    };
    const fitPanelHeight = () => {
        fitTimer = null;
        try {
            const need = measureContentHeight();   // 真实内容高度（不依赖 scrollHeight）
            const cur = Number(node.size?.[1]) || 0;
            const clientH = container.clientHeight;
            // DOM 还没布局好（clientHeight=0）时不能量，否则会把节点撑爆
            if (!need || !cur || clientH <= 0) return;
            // 节点高度 ↔ 面板高度是 1:1 的：差多少补多少，不用去猜标题栏高度（猜错会越调越大）
            const delta = need - clientH;
            const shouldResize = fitAllowShrink ? Math.abs(delta) > 2 : delta > 2;
            if (shouldResize) {
                // 收缩（只发生在主动折叠时）可以低于 MIN_NODE_H，但不能低于 HARD_MIN_H；
                // 收完之后把这个高度记成新的拖拽下限，避免下次 onResize 又把它顶回 800
                const target = Math.max(HARD_MIN_H, Math.round(cur + delta));
                if (delta < -2 && target < (Number(node.__mkH3M?.floorH) || MIN_NODE_H)) {
                    node.__mkH3M.floorH = target;
                }
                // 自己改的尺寸不要再回头量一次（改完布局还没生效，会越量越大）
                selfResizing = true;
                node.setSize?.([node.size?.[0] || MIN_NODE_W, target]);
                setTimeout(() => { selfResizing = false; }, 120);
                // 复核一次：aspect-ratio 取整可能让真实内容比预算多几像素，按实测差值补齐（只补一次，不会循环）
                clearTimeout(verifyTimer);
                verifyTimer = setTimeout(() => {
                    try {
                        const over = container.scrollHeight - container.clientHeight;
                        if (over > 1) {
                            node.setSize?.([node.size?.[0], (Number(node.size?.[1]) || 0) + over]);
                        }
                    } catch (_) {}
                }, 180);
            }
        } catch (_) {}
    };
    const scheduleFit = (allowShrink = false) => {
        fitAllowShrink = allowShrink;
        clearTimeout(fitTimer);
        fitTimer = setTimeout(() => requestAnimationFrame(fitPanelHeight), 30);
    };
    // 折叠 / 展开需要「允许收缩」，否则节点会一直停在展开时的高度，底部留着空白
    node.__mkH3M.fitPanelHeight = (allowShrink = false) => scheduleFit(!!allowShrink);

    let lastWidth = Number(node.size?.[0]) || 0;
    const prevResize = node.onResize;
    node.onResize = function (...args) {
        const r = prevResize?.apply(this, args);
        if (selfResizing) return r;   // 自己触发的尺寸变化，不重新量
        const w = Number(node.size?.[0]) || 0;
        // 还在还原工作流尺寸：这时的尺寸变化是载入带来的，既不该夹下限也不该触发贴合
        if (node.__mkH3M?.configuring) {
            lastWidth = w;
            return r;
        }
        clampSize();
        const widthChanged = Math.abs(w - lastWidth) > 0.5;
        lastWidth = w;
        // 宽度变了 → 格子尺寸变了 → 高度精确贴合；否则只保证不被裁切
        scheduleFit(widthChanged);
        return r;
    };
    // 首次真正被绘制时（标签页切回来 / 后台加载的工作流）再贴合一次：
    // 之前 clientHeight 可能是 0，量不到内容高度。
    // 已经由工作流配置过尺寸的节点**只增不减**，否则用户手动拖的尺寸会被顶回去。
    if (dom) {
        let firstDrawn = false;
        dom.options.onDraw = () => {
            if (firstDrawn || container.clientHeight <= 0) return;
            firstDrawn = true;
            scheduleFit(!node.__mkH3M?.configured);
        };
    }

    // 首次布局：给个等于最小尺寸的初始大小，随后再按需长高
    clampSize();
    if (!Number.isFinite(node.size?.[1]) || node.size[1] < MIN_NODE_H
        || !Number.isFinite(node.size?.[0]) || node.size[0] < MIN_NODE_W) {
        try {
            node.setSize?.([Math.max(Number(node.size?.[0]) || 0, MIN_NODE_W),
                            Math.max(Number(node.size?.[1]) || 0, MIN_NODE_H)]);
        } catch (_) {}
    }
    renderAllSlots(node);
    lastWidth = Number(node.size?.[0]) || 0;
    setTimeout(() => { clampSize(); scheduleFit(false); }, 60);
    // 新建的节点允许向下贴合（内容比 800 矮时也不会低于最小尺寸）；
    // 从工作流载入的节点只增不减，保住用户拖出来的尺寸
    setTimeout(() => scheduleFit(!node.__mkH3M?.configured), 320);

    // 执行回传：显示实际载入数量（后端 ui.media_info）
    const prevExecuted = node.onExecuted;
    node.onExecuted = function (message) {
        const r = prevExecuted?.apply(this, arguments);
        try {
            const unp = (v) => (Array.isArray(v) ? v[0] : v);
            const info = unp(message?.media_info);
            if (info && node.__mkH3M?.status) {
                node.__mkH3M.status.textContent = String(info);
                node.__mkH3M.status.title = String(info);
                node.__mkH3M.status.style.color = "var(--mk-h3m-ok)";
            }
            const errs = unp(message?.media_errors);
            if (Array.isArray(errs) && errs.length) {
                notify(errs[0], true);
            }
        } catch (_) {}
        return r;
    };
}

// 工作流载入后 widgets_values 是异步还原的 → 重新读一次并整体重绘
// （只在配置真的变化时才重绘：避免重复渲染把正在加载的 <audio>/<video> 请求打断）
function refreshFromWidget(node) {
    if (!node.__mkH3M) return;
    node.__mkH3M.widget = getSettingsWidget(node) || node.__mkH3M.widget;
    const next = normalizeSettings(readWidgetValue(node.__mkH3M.widget));
    const prevSig = JSON.stringify(node.__mkH3M.settings || {});
    const nextSig = JSON.stringify(next);
    node.__mkH3M.settings = next;
    if (prevSig === nextSig) return;
    renderAllSlots(node);
}

app.registerExtension({
    name: "Comfyui_MKnode.H3MediaLoader",
    async setup() {
        // 注入 --mk-h3m-* 配色变量（深/浅主题各一套）+ 面板样式表，面板本身零外部依赖
        installMkTheme();
        installPanelStyle();
    },
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData?.name !== NODE_TYPE) return;

        const onCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const r = onCreated?.apply(this, arguments);
            try {
                setupMediaLoader(this);
            } catch (err) {
                console.error("[MK-素材加载] 初始化失败", err);
            }
            return r;
        };

        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (info) {
            const r = onConfigure?.apply(this, arguments);
            const self = this;
            // 有了存下来的尺寸，后续自动贴合一律只增不减（见 setupMediaLoader 里的 configured）
            try {
                if (self.__mkH3M) {
                    self.__mkH3M.configured = true;
                    self.__mkH3M.configuring = true;
                    // 工作流里可能存着"折叠过、比 800 矮"的尺寸：把下限对齐到它，别一载入就顶回 800
                    self.__mkH3M.floorH = Math.min(
                        MIN_NODE_H, Math.round(Number(self.size?.[1]) || MIN_NODE_H));
                    clearTimeout(self.__mkH3M.configureTimer);
                    self.__mkH3M.configureTimer = setTimeout(() => {
                        if (!self.__mkH3M) return;
                        self.__mkH3M.configuring = false;
                        try { self.__mkH3M.clampSize?.(); } catch (_) {}
                    }, 500);
                }
            } catch (_) {}
            [0, 120, 400].forEach((ms) => setTimeout(() => {
                try { refreshFromWidget(self); } catch (_) {}
                try { applyFoldedState(self); } catch (_) {}
            }, ms));
            return r;
        };
    },
});
