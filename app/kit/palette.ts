export const presets = [
  { name: '素白', paper: '#fafbfc', color: '#191c20' },
  { name: '纯白', paper: '#ffffff', color: '#24282c' },
  { name: '银灰', paper: '#e9ebee', color: '#1b1f24' },
  { name: '青瓷', paper: '#e4eceb', color: '#202b2c' },
  { name: '夜墨', paper: '#15171a', color: '#e2e4e7' },
] as const;

export const day = { paper: presets[0].paper, color: presets[0].color };
export const night = { paper: presets[4].paper, color: presets[4].color };

// Update stock themes when an existing installation opens the new design.
// A user-edited pair, even one changed channel, stays as authored.
const legacy = ['#f3f7fc#172842', '#ffffff#27313d', '#e7edfb#263256', '#e4ede4#2f3b36', '#101a2a#dde8f6'];
export function refreshPalette(prefs: { paper: string; color: string }) {
  const preset = presets[legacy.indexOf(prefs.paper + prefs.color)];
  if (preset) { prefs.paper = preset.paper; prefs.color = preset.color; }
}
