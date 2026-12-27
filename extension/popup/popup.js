(async function () {
  'use strict';
  const api = globalThis.browser ?? globalThis.chrome;
  const form = document.getElementById('settings');
  const status = document.getElementById('status');

  function show(settings) {
    for (const [name, value] of Object.entries(settings)) {
      const el = form.elements[name];
      if (!el) continue;
      if (el.type === 'checkbox') el.checked = Boolean(value);
      else el.value = String(value);
    }
  }

  // Some settings do nothing while another is off; disable them rather than let
  // someone flip a switch with no effect.
  function updateDependents() {
    const on = {
      sorting: form.elements.sortMode.value !== 'off',
      styling: form.elements.styling.checked,
    };
    for (const row of form.querySelectorAll('[data-needs]')) {
      row.querySelector('input, select').disabled = !on[row.dataset.needs];
    }
  }

  document.getElementById('version').textContent = api.runtime.getManifest().version;

  show(globalThis.PERCH_DEFAULTS);
  try {
    show(await api.storage.local.get(null));
  } catch {
    status.textContent = 'Couldn’t read your settings. These are the defaults.';
  }
  updateDependents();
  form.dataset.ready = '';

  form.addEventListener('change', async (event) => {
    const el = event.target;
    updateDependents();
    try {
      await api.storage.local.set({ [el.name]: el.type === 'checkbox' ? el.checked : el.value });
    } catch {
      status.textContent = 'Couldn’t save that change. Try again.';
    }
  });
})();
