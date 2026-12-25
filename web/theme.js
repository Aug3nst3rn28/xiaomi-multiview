// Dark or light. Runs before the page is drawn, so that it never starts in the wrong colours.
// The colours are in app.css. The app keeps the choice too, for the windows it draws itself.
// index.html loads it first, app.js makes sure that it is there.
window.theme || (() => {
    const KEY = 'multiview:theme', BAR = {dark: '#2b2e33', light: '#f4f5f6'};
    const system = matchMedia('(prefers-color-scheme: light)');
    const saved = () => {
        const choice = localStorage.getItem(KEY);
        return ['dark', 'light', 'system'].includes(choice) ? choice : 'dark';
    };

    function apply() {
        const choice = saved();
        const theme = choice === 'system' ? (system.matches ? 'light' : 'dark') : choice;
        document.documentElement.dataset.theme = theme;
        document.querySelector('meta[name=theme-color]')?.setAttribute('content', BAR[theme]); // Chrome's title bar
        dispatchEvent(new Event('themechange'));
    }

    system.addEventListener('change', apply);
    addEventListener('storage', ev => ev.key === KEY && apply()); // changed in another window
    window.theme = {
        get choice() { return saved(); },
        set choice(value) { localStorage.setItem(KEY, value); apply(); },
    };
    apply();
})();
