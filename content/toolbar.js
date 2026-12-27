/** The small floating toolbar on analyzed pages. It reports clicks and holds no logic. */
globalThis.AppliesToMe ??= {};

globalThis.AppliesToMe.Toolbar = class Toolbar {
  static VIEWS = [
    ['personalized', 'For me', 'Show personalized view'],
    ['all', 'All', 'Show all requirements'],
    ['original', 'Original', 'Restore original webpage'],
  ];

  /** @param {{onView: Function, onFade: Function, onBreakdown: Function, onClose: Function}} handlers */
  constructor(shadow, handlers) {
    this.bar = document.createElement('div');
    this.bar.className = 'toolbar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Applies To Me');

    const views = document.createElement('div');
    views.className = 'segments';
    this.viewButtons = Toolbar.VIEWS.map(([view, text, title]) => {
      const button = this.button(text, title, () => handlers.onView(view));
      button.dataset.view = view;
      views.append(button);
      return button;
    });

    this.fadeButton = this.button('Fade', 'Fade requirements that don’t apply to you', () => handlers.onFade());
    this.fadeButton.classList.add('fade-toggle');
    const breakdown = this.button('Breakdown', 'Open eligibility breakdown', () => handlers.onBreakdown());
    const close = this.button('×', 'Close toolbar and restore original webpage', () => handlers.onClose());
    close.classList.add('close');

    this.bar.append(views, this.fadeButton, breakdown, close);
    shadow.append(this.bar);
  }

  button(text, title, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.title = title;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', onClick);
    return button;
  }

  update({ view, fade }) {
    for (const button of this.viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    this.fadeButton.setAttribute('aria-pressed', String(fade));
    this.fadeButton.disabled = view !== 'personalized';
  }

  set hidden(value) {
    this.bar.hidden = value;
  }
};
