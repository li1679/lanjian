import { $ } from '../core/dom';
import type { ActionHandler, Ctx, PageModule } from '../core/context';
import { applyTheme } from '../features/appearance';
import { LanjianNative, isNative } from '../features/native/native';
import { icon, type IconName } from '../kit/icons';
import { presetButtons } from '../ui/settings';
import { mountHome } from './shelf';

const row = (action: string, image: IconName, label: string) =>
  `<button class="row" data-action="${action}"><span class="row-label">${icon(image)}${label}</span>${icon('chevron-right')}</button>`;
const motionModes = [['auto', '灵动'], ['quiet', '简约'], ['off', '关闭']] as const;
const brand = `<img src="/brand/lanjian.svg" alt="" width="62" height="62"><h2>澜笺 ${__APP_VERSION__}</h2>`;

export function createMePage(ctx: Ctx): PageModule {
  const state = ctx.state;

  function render() {
    const prefs = state.prefs;
    const motion = prefs.motion ?? 'auto';
    const glass = prefs.glass ?? 'auto';
    mountHome(ctx, 'preferences', `
      <header class="topbar"><h1>设置</h1></header>
      <section class="page-body profile">
        <h2 class="setting-label">主题</h2>
        <div class="profile-group">
          ${presetButtons('theme', prefs.paper, prefs.color)}
          <div class="row">
            <span class="row-label">${icon('waves')}动效</span>
            <div class="steps motion-steps" role="group" aria-label="动态效果">
              ${motionModes.map(([key, title]) => `<button aria-pressed="${key === motion}" aria-label="${key === 'off' ? '关闭动态效果' : title + '效果'}" data-action="motion:${key}">${title}</button>`).join('')}
            </div>
          </div>
          <button class="row" data-action="glass" role="switch" aria-checked="${glass !== 'solid'}">
            <span class="row-label">${icon('layers')}透明效果</span><i class="switch" aria-hidden="true"></i>
          </button>
        </div>

        <div class="profile-group">
          ${row('backup', 'archive', '备份与恢复')}
          ${row('cache', 'eraser', '清理缓存')}
          ${row('about', 'info', '关于澜笺')}
        </div>
      </section>`);
  }

  const actions: Record<string, ActionHandler> = {
    motion(value) {
      const mode = motionModes.find(([key]) => key === value);
      if (!mode) return;
      state.prefs.motion = mode[0];
      applyTheme(state.prefs);
      for (const button of ctx.app.querySelectorAll<HTMLButtonElement>('.motion-steps button'))
        button.setAttribute('aria-pressed', String(button.dataset.action === 'motion:' + value));
    },
    glass() {
      state.prefs.glass = state.prefs.glass === 'solid' ? 'auto' : 'solid';
      applyTheme(state.prefs);
      $('[data-action="glass"]').setAttribute('aria-checked', String(state.prefs.glass !== 'solid'));
    },
    cache() {
      ctx.openSheet('清理缓存', `${ctx.tips.inline('cache-note', '仅删除临时文件，保留书籍和备份。')}<button class="primary" data-action="clear-cache">清理缓存</button><p id="cache-result" role="status"></p>`);
    },
    async 'clear-cache'() {
      const button = $<HTMLButtonElement>('[data-action="clear-cache"]');
      const status = $('#cache-result');
      button.disabled = true;
      try {
        if (isNative) await LanjianNative.clearCache();
        else for (const key of await caches.keys()) await caches.delete(key);
        status.textContent = '缓存已清理';
      } catch (error) { status.textContent = '清理失败：' + String(error); }
      finally { button.disabled = false; }
    },
    about() {
      ctx.openSheet('关于', `<div class="about">${brand}${ctx.tips.inline('local-storage', '仅本机存储')}</div>`);
    },
  };

  return { actions, render };
}
