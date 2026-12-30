import { $, esc } from '../core/dom';
import { icon, ib, tools } from '../kit/ui';
import { onLongPress } from '../kit/long-press';
import { DEFAULT_TOOLBARS, TOOL_IDS } from '../data/schema';
import type { ActionHandler, Ctx, PageModule } from '../core/context';

// 页面布局编辑（2.8 从 prototype.js 拆出）：工具栏槽位的渲染与选择、增删、重置、完成。

// 槽位动作的 where 参数只有 top/bottom 两个值；其他值视为无效动作忽略。
function isSide(where: string | undefined): where is 'top' | 'bottom' {
  return where === 'top' || where === 'bottom';
}

export function createLayoutPage(ctx: Ctx): PageModule {
  const state = ctx.state;

  function layoutSettings() {
    state.layoutScroll = $(".editor-scroll")?.scrollTop || 0;
    state.layout = true;
    ctx.closeSheet();
    ctx.render();
  }

  function layoutToolbar(where: 'top' | 'bottom') {
    return `<div class="layout-slots" aria-label="${where === "top" ? "上方" : "下方"}工具栏">${state.toolbars[where].map((id, index) => `<div class="layout-slot">${ib(id ? tools[id][0] : "circle-plus", id ? `更换${tools[id][1]}` : `添加${where === "top" ? "上方" : "下方"}第${index + 1}个工具`, `slot:${where}:${index}`)}${id ? `<button class="slot-remove" aria-label="移除${tools[id][1]}" title="移除${tools[id][1]}" data-action="remove-tool:${where}:${index}">${icon("circle-minus")}</button>` : ""}</div>`).join("")}${ib("plus", "增加工具位置", `add-slot:${where}`)}</div>`;
  }

  function renderLayout() {
    const chapter = ctx.chapter();
    ctx.app.innerHTML = `<main class="app-shell editor layout-editor"><header class="layout-header">${ib("chevron-left", "完成布局", "finish-layout")}<span>页面布局</span><button class="text-action" data-action="reset-layout">重置</button><button class="text-action" data-action="finish-layout">完成</button></header><div class="layout-top">${layoutToolbar("top")}</div><section class="layout-blank" aria-label="版面预览"><h2>${esc(chapter?.name)}</h2><p>${esc(chapter?.body.slice(0, 500))}</p></section><div class="layout-bottom">${layoutToolbar("bottom")}</div></main>`;
    const stopLongPress = onLongPress(ctx.app, '.layout-slots .icon', button => {
      const label = button.getAttribute('aria-label');
      if (!label) return;
      const [kind, where, index] = button.dataset.action!.split(':');
      const tool = isSide(where) && state.toolbars[where][Number(index)];
      ctx.tips.show(kind === 'add-slot' ? 'add-slot' : tool ? `slot-${tool}` : 'empty-slot', label);
    });
    ctx.onDispose(stopLongPress);
    if (state.activeSlot) {
      const { where, index } = state.activeSlot;
      ctx.app.querySelector(`[data-action="slot:${where}:${index}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
  }

  function slotPicker(where: 'top' | 'bottom', index: number) {
    state.activeSlot = { where, index };
    const current = state.toolbars[where][index];
    ctx.openSheet(
      "选择工具",
      `<div class="tool-grid">${Object.entries(tools)
        .map(
          ([id, [i, n]]) =>
            `<button class="tool-item ${current === id ? "chosen-tool" : ""}" data-action="choose-tool:${id}" aria-pressed="${current === id}"><span class="tool-bubble">${icon(i)}</span><span>${n}</span></button>`,
        )
        .join("")}</div>`,
      { className: "tool-picker" },
    );
  }

  const actions: Record<string, ActionHandler> = {
    layout: layoutSettings,
    'reset-layout'() {
      ctx.openSheet('重置布局', `<p class="consequence">自定义工具栏将被默认布局替换。</p>
        <div class="sheet-actions">
          <button class="text-action" data-action="sheet-back">取消</button>
          <button class="primary" data-action="confirm-layout-reset">恢复默认</button>
        </div>`);
    },
    'confirm-layout-reset'() {
      state.toolbars = structuredClone(DEFAULT_TOOLBARS);
      delete state.activeSlot;
      ctx.closeSheet();
      ctx.render();
    },
    'finish-layout'() {
      state.layout = false;
      delete state.activeSlot;
      ctx.closeSheet();
      ctx.render();
      $(".editor-scroll").scrollTop = state.layoutScroll ?? 0;
    },
    slot(arg, arg2) {
      if (!isSide(arg) || arg2 === undefined) return;
      slotPicker(arg, Number(arg2));
    },
    'remove-tool'(arg, arg2) {
      if (!isSide(arg) || arg2 === undefined) return;
      state.toolbars[arg][Number(arg2)] = null;
      ctx.render();
    },
    'add-slot'(arg) {
      if (!isSide(arg)) return;
      state.toolbars[arg].push(null);
      ctx.render();
      slotPicker(arg, state.toolbars[arg].length - 1);
    },
    'choose-tool'(arg) {
      const active = state.activeSlot;
      const id = TOOL_IDS.find(tool => tool === arg);
      // choose-tool 只由 slotPicker 打开的面板触发，activeSlot 必已设置。
      if (!active || id === undefined) return;
      const { where, index } = active;
      for (const side of ['top', 'bottom'] as const)
        state.toolbars[side] = state.toolbars[side].map(tool =>
          tool === id ? null : tool,
        );
      state.toolbars[where][index] = id;
      ctx.closeSheet();
      ctx.render();
    },
  };

  return { actions, render: renderLayout };
}
