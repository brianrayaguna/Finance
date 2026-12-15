import type { WindowClass } from '../../app/breakpoints';
import type { Glyph } from '../../lib/glyphs';
import type { MenuItem } from '../ui/Popover';

export interface PageAction {
  label: string;
  icon: Glyph;
  onSelect?: () => void;
  menu?: MenuItem[];
  disabled?: boolean;
  busy?: boolean;
}

export const INLINE_SECONDARY_MAX = 2;

export function splitPageActions(actions: PageAction[], windowClass: WindowClass): { inline: PageAction[]; overflow: PageAction[] } {
  return windowClass === 'compact'
    ? { inline: [], overflow: actions }
    : { inline: actions.slice(0, INLINE_SECONDARY_MAX), overflow: actions.slice(INLINE_SECONDARY_MAX) };
}

export function actionMenuItem(a: PageAction): MenuItem {
  const disabled = a.disabled || a.busy || undefined;
  return a.menu
    ? { label: a.label, icon: a.icon, submenu: a.menu, disabled }
    : { label: a.label, icon: a.icon, onSelect: a.onSelect, disabled };
}
