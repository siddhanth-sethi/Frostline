// Picks light or dark before the page is drawn, so nothing flashes. The security policy allows
// no inline script, which is why this is a file of its own, loaded in the head.
(function () {
  var KEY = 'frostline-theme';
  var systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  var known = function (value) {
    return value === 'light' || value === 'dark' ? value : 'system';
  };
  var choice = 'system';
  try {
    choice = known(window.localStorage.getItem(KEY));
  } catch (e) {
    // No storage: follow the system.
  }

  function apply() {
    var shown = choice === 'system' ? (systemDark.matches ? 'dark' : 'light') : choice;
    document.documentElement.setAttribute('data-theme', shown);
    window.dispatchEvent(new Event(KEY));
  }

  window.frostlineTheme = {
    choice: function () {
      return choice;
    },
    choose: function (next) {
      choice = known(next);
      try {
        window.localStorage.setItem(KEY, choice);
      } catch (e) {
        // The choice still holds until the tab is closed.
      }
      apply();
    },
  };
  systemDark.addEventListener('change', apply);
  // Another tab changed it.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY && e.key !== null) return;
    choice = known(e.newValue);
    apply();
  });
  apply();
})();
