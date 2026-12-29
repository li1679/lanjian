import type { Prefs, ReadPrefs } from '../data/schema';
import { contrastRatio } from '../kit/contrast';
import type { IconName } from '../kit/icons';
import type { SheetOptions } from './sheets';
import { presets } from '../kit/palette';
export { presets };

type Context = {
  state: { prefs: Prefs; readPrefs: ReadPrefs; settingTab: string };
  openSheet: (title: string, body: string, options?: SheetOptions) => void;
  icon: (name: IconName) => string;
};

const paperColors = [...presets.map(preset => preset.paper), '#e4ede4', '#f1f1f4', '#dee4e9', '#d0d5d9', '#282d31', '#242827', '#101114'];
const inkColors = [...presets.map(preset => preset.color), '#27313d', '#2f3b36', '#194353', '#373345', '#101218', '#5d6970', '#ffffff'];

export function presetButtons(kind: 'theme' | 'read', paper: string, color: string) {
  return `<div class="steps theme-presets" role="group" aria-label="配色预设">${presets.map((preset, index) => {
    const selected = preset.paper === paper && preset.color === color;
    return `<button class="${selected ? 'selected' : ''}" aria-pressed="${selected}" data-action="${kind}-preset:${index}" title="${preset.name}" aria-label="${preset.name}" style="--sample-paper:${preset.paper};--sample-ink:${preset.color}"><i aria-hidden="true">笺</i></button>`;
  }).join('')}</div>`;
}

const tabs = ['版面', '字体', '主题', '排版规则'];

export function createSettings({ state, openSheet, icon }: Context) {
  // 阅读排版独立保存；阅读面板的纸色、字色仍使用全局主题。
  function preferenceTarget(key: string) {
    const reading = key.startsWith('read');
    const field = reading ? key.slice(4) : key;
    const target = reading && field !== 'paper' && field !== 'color' ? state.readPrefs : state.prefs;
    return { target, field };
  }

  function preferenceValue(key: string) {
    const { target, field } = preferenceTarget(key);
    return (target as unknown as Record<string, unknown>)[field];
  }

  function setPreference(key: string, value: string | number | boolean): void {
    const { target, field } = preferenceTarget(key);
    Object.assign(target, { [field]: value });
  }

  // 控件模板
  const switchRow = (label: string, key: keyof Prefs) => `<label class="row"><span>${label}</span><input class="switch" type="checkbox" data-pref="${key}" ${state.prefs[key] ? 'checked' : ''}></label>`;
  const readSwitchRow = (label: string, key: keyof ReadPrefs) => `<label class="row"><span>${label}</span><input class="switch" type="checkbox" data-read-switch="${key}" ${state.readPrefs[key] ? 'checked' : ''}></label>`;
  const steps = (label: string, key: string, values: (string | number)[], current: string | number) => `<div class="setting-label">${label}</div><div class="steps" role="group" aria-label="${label}">${values.map(value => `<button aria-pressed="${String(value) === String(current)}" class="${String(value) === String(current) ? 'selected' : ''}" data-action="pref:${key}:${value}">${value}</button>`).join('')}</div>`;
  const swatches = (label: string, key: string, colors: string[], current: string) => `<div class="setting-label">${label}</div><div class="swatches" role="group" aria-label="${label}">${colors.map(color => `<button class="swatch ${current === color ? 'selected' : ''}" aria-pressed="${current === color}" style="--swatch:${color}" aria-label="${label} ${color}" title="${color}" data-action="pref:${key}:${color}"></button>`).join('')}<label class="swatch custom" title="自定义颜色">${icon('plus')}<input aria-label="自定义${label}" type="color" value="${current}" data-color="${key}"></label></div>`;
  const warning = (kind: 'theme' | 'read', paper: string, color: string) => {
    const ratio = contrastRatio(color, paper);
    return `<p class="contrast-warning" data-contrast="${kind}" role="status" ${ratio >= 4.5 ? 'hidden' : ''}>字色和纸色的对比度偏低（${ratio.toFixed(1)}:1）</p>`;
  };

  // 面板组装
  function settings(tab = state.settingTab) {
    if (!tabs.includes(tab)) tab = '版面';
    state.settingTab = tab;
    const p = state.prefs;
    let body = '';
    switch (tab) {
      case '版面':
        body = `<button class="row" data-action="layout"><span>页面布局</span>${icon('chevron-right')}</button><button class="row" data-action="grid"><span>网格线</span><span class="row-value">${p.grid ? '已开启' : '已关闭'}</span>${icon('chevron-right')}</button>`
          + steps('左右边距', 'margin', [16, 20, 24, 28, 32], p.margin)
          + steps('底部留白', 'bottom', [24, 40, 80, 120, 160], p.bottom);
        break;
      case '字体':
        body = switchRow('字体加粗', 'bold')
          + `<label class="row"><span>字体</span><select id="font-family"><option ${p.fontFamily === '系统默认' ? 'selected' : ''}>系统默认</option><option ${p.fontFamily === '宋体' ? 'selected' : ''}>宋体</option><option ${p.fontFamily === '黑体' ? 'selected' : ''}>黑体</option></select></label>`
          + steps('字体大小', 'font', [14, 16, 18, 20, 22, 24, 26, 28], p.font)
          + steps('行间距', 'line', [1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.2], p.line);
        break;
      case '主题':
        body = presetButtons('theme', p.paper, p.color)
          + swatches('字体颜色', 'color', inkColors, p.color)
          + swatches('纸张颜色', 'paper', paperColors, p.paper)
          + warning('theme', p.paper, p.color);
        break;
      case '排版规则':
        body = switchRow('段落缩进', 'indent')
          + switchRow('去除多余空格', 'spaces')
          + steps('段落间距', 'paragraph', ['不限', 0, 1, 2, 3], p.paragraph);
        break;
    }
    openSheet('', body, {
      className: 'settings-sheet', label: '显示设置',
      header: `<div class="sheet-tabs" role="tablist" aria-label="设置分类">${tabs.map(value => `<button role="tab" aria-selected="${value === tab}" class="${value === tab ? 'active' : ''}" data-action="settings:${value}">${value}</button>`).join('')}</div>`,
    });
  }

  function gridSettings() {
    const p = state.prefs;
    const body = switchRow('显示网格线', 'grid')
      + switchRow('贴近文字', 'near')
      + switchRow('加粗', 'thick')
      + `<div class="setting-label">线条类型</div><div class="line-types" role="group" aria-label="线条类型">${['实线', '长虚线', '短虚线', '点线'].map((value, index) => `<button class="line-choice ${p.lineType === value ? 'selected' : ''}" aria-pressed="${p.lineType === value}" data-action="line:${value}" style="--sample:${['solid', 'dashed', 'dashed', 'dotted'][index]}"><i></i><i></i><i></i><span>${value}</span></button>`).join('')}</div>`
      + swatches('线条颜色', 'lineColor', ['#dadde0', '#989b9d', '#b7bfc3', '#73797d', '#343a40'], p.lineColor);
    openSheet('网格线', body, { className: 'settings-sheet' });
  }

  function readerSettings() {
    const p = state.readPrefs;
    const theme = state.prefs;
    const body = readSwitchRow('点击翻页', 'tapPaging')
      + readSwitchRow('屏幕常亮', 'keepAwake')
      + readSwitchRow('沉浸阅读', 'immersive')
      + readSwitchRow('亮度跟随系统', 'brightnessAuto')
      + presetButtons('read', theme.paper, theme.color)
      + `<div class="setting-label">亮度</div><input aria-label="阅读亮度" data-reader-pref="brightness" type="range" min="5" max="100" value="${p.brightness}" ${p.brightnessAuto ? 'disabled' : ''}>`
      + steps('阅读字体', 'readfontFamily', ['系统默认', '宋体', '黑体'], p.fontFamily)
      + steps('段落整理', 'readtidy', ['关', '紧凑', '宽松'], p.tidy)
      + steps('字体大小', 'readfont', [16, 18, 20, 22, 24, 26], p.font)
      + steps('行间距', 'readline', [1.4, 1.6, 1.8, 2, 2.2], p.line)
      + steps('左右边距', 'readmargin', [16, 20, 24, 28, 32], p.margin)
      + steps('底部留白', 'readbottom', [24, 40, 80, 120, 160], p.bottom)
      + swatches('背景颜色', 'readpaper', paperColors, theme.paper)
      + swatches('字体颜色', 'readcolor', inkColors, theme.color)
      + warning('read', theme.paper, theme.color);
    openSheet('阅读设置', body, { className: 'settings-sheet reader-settings-sheet' });
  }

  // 原地更新控件，避免重建面板丢失滚动位置。
  function syncPreferenceControls(changedKey?: string) {
    const keyPrefix = changedKey ? CSS.escape(changedKey) + ':' : '';
    document.querySelectorAll<HTMLButtonElement>(`#sheet [data-action^="pref:${keyPrefix}"]`).forEach(button => {
      const [, key, value] = button.dataset.action!.split(':');
      const selected = String(preferenceValue(key)) === value;
      if (button.getAttribute('aria-pressed') === String(selected)) return;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    if (changedKey && !/color|paper/i.test(changedKey)) return;
    document.querySelectorAll<HTMLInputElement>('#sheet [data-color]').forEach(input => {
      const value = preferenceValue(input.dataset.color!);
      if (typeof value === 'string') input.value = value;
    });
    document.querySelectorAll<HTMLButtonElement>('[data-action^="theme-preset:"], [data-action^="read-preset:"]').forEach(button => {
      const current = state.prefs;
      const preset = presets[Number(button.dataset.action!.split(':')[1])];
      const selected = preset?.paper === current.paper && preset.color === current.color;
      if (button.getAttribute('aria-pressed') === String(selected)) return;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    const ratio = contrastRatio(state.prefs.color, state.prefs.paper);
    document.querySelectorAll<HTMLElement>('#sheet [data-contrast]').forEach(element => {
      element.hidden = ratio >= 4.5;
      element.textContent = `字色和纸色的对比度偏低（${ratio.toFixed(1)}:1）`;
    });
  }

  return { settings, gridSettings, readerSettings, setPreference, syncPreferenceControls };
}
