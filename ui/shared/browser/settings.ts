import { pluginId, useState } from '../stash';

export const browserPrefix = pluginId + '.browser.';
function getBrowserSetting(key: string) {
  try {
    return localStorage.getItem(browserPrefix + key);
  } catch {
    return null;
  }
}

export function useBrowserSetting(key: string, fallback: string, options?: string[]) {
  const [value, set] = useState(() => {
    const saved = getBrowserSetting(key);
    return saved && (!options || options.includes(saved)) ? saved : fallback;
  });
  return [
    value,
    (next: string) => {
      set(next);
      try {
        localStorage.setItem(browserPrefix + key, next);
      } catch {}
    },
  ] as const;
}

export function sidebarCollapsed() {
  try {
    const saved = getBrowserSetting('collapsed') ?? localStorage.getItem('tm-sidebar-collapsed');
    if (saved === 'true' || saved === 'false') return saved === 'true';
  } catch {}
  return window.innerWidth < 900;
}

export function foldedFolders(): Set<string> {
  try {
    const ids = JSON.parse(getBrowserSetting('folded') ?? localStorage.getItem('tm-sidebar-folders') ?? '[]');
    if (Array.isArray(ids))
      return new Set(ids.filter((id) => typeof id === 'string' && /^[a-f0-9-]{32,36}$/.test(id)));
  } catch {}
  return new Set();
}
