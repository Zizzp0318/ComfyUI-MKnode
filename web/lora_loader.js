// Comfyui_MKnode —— MK-Lora加载器 前端补丁（web/lora_loader.js）
//
// 只做一件事：节点高度跟着 widget 数量长。
//
// 为什么要它：这个节点原本只有「LoRA + 模型强度」两个 widget，工作流里存下来的节点高度
// 也是按两个算的。新增「启用」开关后，老工作流的节点高度不够，第三个 widget 会画到节点
// 下沿外面。这里在创建 / 载入后按内容把高度补足 —— **只增不减**，不会动用户手动拉大的尺寸。
//
// Nodes 2.0 的节点高度由 Vue 排版决定，这里不插手。

import { app } from "../../scripts/app.js";

const NODE_TYPE = "MK_LoraLoaderModelOnly";

function isVueRenderer(node) {
    try {
        if (node && node.id != null &&
            document.querySelector(`.lg-node[data-node-id="${node.id}"]`)) return true;
    } catch (_) { /* 选择器异常就退回读设置 */ }
    try {
        const v = app?.ui?.settings?.getSettingValue?.("Comfy.VueNodes.Enabled");
        return v === true || v === "true";
    } catch (_) {
        return false;
    }
}

// 按 widget 累加算出需要的高度（和 canvas 排布规则一致：起始内边距 + 每个 高度+4）
function needHeight(node) {
    const ws = node.widgets || [];
    if (!ws.length) return 0;
    const startY = node.widgets_start_y == null ? 2 : node.widgets_start_y;
    let y = startY;
    let visible = 0;
    for (const w of ws) {
        if (w.hidden === true) continue;
        y += w.height + 4;
        visible += 1;
    }
    return visible ? Math.round(y - 4 + startY) : 0;
}

function fitHeight(node) {
    if (!node || node.collapsed) return;
    if (isVueRenderer(node)) return;
    try {
        const need = needHeight(node);
        if (!need) return;
        if ((node.size?.[1] || 0) < need - 1) {
            node.setSize?.([node.size?.[0], need]);
        }
    } catch (_) { /* 算不出来就保持原样 */ }
}

app.registerExtension({
    name: "Comfyui_MKnode.LoraLoaderFit",

    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== NODE_TYPE) return;

        const origCreated = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            origCreated?.apply(this, arguments);
            this.__mkLoraFit = () => fitHeight(this);
            // 创建时 widget 刚加完，布局要等一拍
            setTimeout(() => fitHeight(this), 0);
        };

        const origConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function () {
            origConfigure?.apply(this, arguments);
            this.__mkLoraFit = () => fitHeight(this);
            // 载入工作流：widget 值恢复完再补高度
            setTimeout(() => fitHeight(this), 0);
        };
    },
});
