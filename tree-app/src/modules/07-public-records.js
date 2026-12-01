  // ---------------------------------------------------------------------------
  // 7. Record search services
  // ---------------------------------------------------------------------------
  // The provider integrations themselves live in public-records.js. The person
  // record no longer opens its own search dialog: every service they search is
  // also listed in the Research Centre source library (data/research-sources.js),
  // which recommends them by country and record type and builds the search
  // links, so one screen now owns external record search.
  //
  // What remains here are the shared helpers the rest of the app reads.
  function countryFlagForPlace(place) {
    const normalized = ` ${String(place || '').toLocaleLowerCase().replace(/\u00df/g, 'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const match = countryFlagAliases.find(([alias]) => normalized.includes(` ${alias} `));
    if (!match) return null;
    const [, code, country, file = `${code.toLocaleLowerCase()}.svg`] = match;
    return { code: code.toLocaleLowerCase(), country, file };
  }

  function initials(name) {
    return (name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
  }

  function sortedPeople(ids) {
    return [...new Set(ids)].map((id) => state.people.get(id)).filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  function makeButton(text, className = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = text;
    return button;
  }

  // A toast is a child of <body>, but a dialog opened with showModal() is painted
  // in the browser's top layer, above every element in the document whatever its
  // z-index. A message raised from inside a modal was therefore behind the
  // dialog and unreadable when the dialog closed. While a modal is open the toast
  // is moved into that dialog, so it shares the dialog's top-layer context, and
  // put back on <body> afterwards.
  function toastHost() {
    const open = [...document.querySelectorAll('dialog')].filter((dialog) => dialog.open && dialog.matches(':modal'));
    return open.length ? open[open.length - 1] : document.body;
  }

  function showToast(message) {
    const toast = elements.toast;
    if (!toast) return;
    const host = toastHost();
    if (toast.parentElement !== host) host.append(toast);
    toast.textContent = message;
    toast.classList.add('visible');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove('visible');
      // Return it to the document once it has faded, so a dialog that is removed
      // later never takes the toast with it.
      if (toast.parentElement !== document.body) document.body.append(toast);
    }, 4200);
  }

