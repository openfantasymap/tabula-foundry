// The Table tab in Foundry's sidebar: the connection, the party and its seats, the calendar,
// holdings, pending requests, handouts and the history. One template and one context for both
// Foundry versions; the tab itself is a v13 AbstractSidebarTab or a v12 SidebarTab.
import { MODULE, get } from './settings.js';
import { L } from './i18n.js';
import { rerenderBastion } from './window.js';

export const TEMPLATE = `modules/${MODULE}/templates/table.hbs`;
const ICON = 'fa-solid fa-people-group';
const v13 = () => Number(game.release?.generation ?? 12) >= 13;

/** Registers the tab (in `init`): `app` gives the context and handles the actions. */
export function registerTab(app) {
  if (Number((game.release?.generation) ?? String(game.version || '12').split('.')[0]) >= 13 && foundry.applications?.sidebar?.Sidebar) {
    const { Sidebar, AbstractSidebarTab } = foundry.applications.sidebar;
    const { HandlebarsApplicationMixin } = foundry.applications.api;
    class TableTab extends HandlebarsApplicationMixin(AbstractSidebarTab) {
      static tabName = 'tabula';
      static DEFAULT_OPTIONS = { classes: ['tabula-sidebar'], window: { title: 'TABULA.TabTitle' } };
      static PARTS = { main: { template: TEMPLATE, scrollable: [''] } };
      async _prepareContext(options) { return { ...(await super._prepareContext(options)), ...app.context() }; }
      _onRender(context, options) { super._onRender?.(context, options); app.bind(this.element); }
    }
    const tabs = {};
    for (const [k, v] of Object.entries(Sidebar.TABS)) {
      if (k === 'settings') tabs.tabula = { tooltip: 'TABULA.TabTitle', icon: ICON };
      tabs[k] = v;
    }
    if (!tabs.tabula) tabs.tabula = { tooltip: 'TABULA.TabTitle', icon: ICON };
    Sidebar.TABS = tabs;
    CONFIG.ui.tabula = TableTab;
    return;
  }
  // Foundry 12: the sidebar's tabs come from Sidebar#getData; the tab replaces its <template>.
  // Foundry 12's classes are global bindings of its scripts, not properties of globalThis.
  // eslint-disable-next-line no-undef
  const S = Sidebar;
  // eslint-disable-next-line no-undef
  const Tab = SidebarTab;
  const getData = S.prototype.getData;
  S.prototype.getData = function tabulaGetData(options) {
    const data = getData.call(this, options);
    const tabs = {};
    for (const [k, v] of Object.entries(data.tabs)) {
      if (k === 'settings') tabs.tabula = { tooltip: 'TABULA.TabTitle', icon: ICON };
      tabs[k] = v;
    }
    if (!tabs.tabula) tabs.tabula = { tooltip: 'TABULA.TabTitle', icon: ICON };
    return { ...data, tabs };
  };
  class TableTabV12 extends Tab {
    static get defaultOptions() {
      return foundry.utils.mergeObject(super.defaultOptions, { id: 'tabula', template: TEMPLATE, title: game.i18n.localize('TABULA.TabTitle'), classes: ['tab', 'sidebar-tab', 'tabula-sidebar'] });
    }
    async getData(options = {}) { return { ...(await super.getData(options)), ...app.context() }; }
    activateListeners(html) { super.activateListeners(html); app.bind(html[0] || html); }
  }
  CONFIG.ui.tabula = TableTabV12;
}

let soon = null;
/** Renders the tab again (soon: many changes come together). */
export function rerender() {
  clearTimeout(soon);
  soon = setTimeout(() => {
    try { if (ui.tabula?.rendered) ui.tabula.render(v13() ? {} : false); } catch (e) { console.warn('tabula: render', e); }
    rerenderBastion();
  }, 100);
}

/** Seconds until the next attempt, for "offline, retrying…". */
export const retryIn = (status) => (status?.retryAt ? Math.max(0, Math.round((status.retryAt - Date.now()) / 1000)) : null);
export { ICON, L as words, get as setting };
