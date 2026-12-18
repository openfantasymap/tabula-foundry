// The Bastion window: one OpenBastion holding of the party in full (its facilities with their
// state, orders and hirelings, its stores and turns, a crew's tracks, the floor plans of a
// one-building bastion, the last report), with the GM's and the players' actions. An
// ApplicationV2 (Foundry 12 and 13), rendered from what the writer publishes in the world's view,
// so every client shows it alike.
import { MODULE } from './settings.js';

export const BASTION_TEMPLATE = `modules/${MODULE}/templates/bastion.hbs`;
let win = null;

/** Opens (or brings forward) the Bastion window on holding `id`; `app` gives the context and actions. */
export function openBastion(app, id = null) {
  if (!win) {
    const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
    class BastionWindow extends HandlebarsApplicationMixin(ApplicationV2) {
      static DEFAULT_OPTIONS = {
        id: 'tabula-bastion',
        classes: ['tabula-bastion-window'],
        window: { title: 'TABULA.Bastion.Title', icon: 'fa-solid fa-chess-rook', resizable: true },
        position: { width: 680, height: 760 },
      };

      static PARTS = { main: { template: BASTION_TEMPLATE, scrollable: [''] } };

      async _prepareContext() { return app.bastionContext(this.holding); }

      _onRender(context, options) {
        super._onRender?.(context, options);
        app.bind(this.element);
        this.element.querySelectorAll('[data-tabula-pick]').forEach((b) => b.addEventListener('click', (ev) => { ev.preventDefault(); this.holding = b.dataset.tabulaPick; this.render(); }));
      }

      _onClose(options) { super._onClose?.(options); win = null; }
    }
    win = new BastionWindow();
  }
  if (id) win.holding = id;
  win.render({ force: true });
  try { win.bringToFront?.() ?? win.bringToTop?.(); } catch { /* fine */ }
  return win;
}

/** Renders the window again when the table changes (if it is open). */
export function rerenderBastion() {
  try { if (win?.rendered) win.render(); } catch (e) { console.warn('tabula: bastion window', e); }
}
