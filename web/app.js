import './theme.js';
import {engine} from './engine.js';
import {canPlayH265} from './player.js';
import {describe} from './models.js';
import {el, icon} from './icons.js';
import {REGIONS, regionSelect, signIn} from './signin.js';
import {Playback} from './playback.js';
import {openReport} from './report.js';
import {View} from './view.js';

const $ = id => document.getElementById(id);
const wall = $('wall'), panel = $('panel'), toastBox = $('toast'), notice = $('notice');

const RATIO = 16 / 9;
const GAP = 6;
const SIZES = [1, 4, 6, 9];

const app = {
    account: '',
    cameras: [],
    views: [],
    probes: new Map(), recordings: new Map(), // for the test report, by model
    layout: 'auto', room: '', page: 0,
    selected: null, focused: null, audible: null,

    // small choices live in this browser only
    load: key => localStorage.getItem('multiview:' + key),
    save: (key, value) => localStorage.setItem('multiview:' + key, value),

    // --- called by the tiles ---

    select(view) {
        if (this.selected === view) return;
        this.selected?.node.classList.remove('selected');
        this.selected = view;
        view?.node.classList.add('selected');
    },
    setSound(view) {
        const next = this.audible === view ? null : view; // one camera at a time
        this.audible?.showSound(false);
        this.audible = next;
        next?.showSound(true);
    },
    focus(view) {
        this.focused = this.focused === view ? null : view;
        rearrange();
        view.node.focus({preventScroll: true});
    },
    wokeUp(cam) {
        this.views.filter(v => v.cam === cam).forEach(v => v.restart());
    },
    changed() {
        const live = this.views.filter(v => v.state === 'live').length;
        $('count').textContent = this.views.length ? `${live} of ${this.views.length} views live` : '';
    },
    // Recordings take over the wall. The live views of that camera make place for them,
    // all others keep running.
    openPlayback(view) {
        if (this.playback) return;
        if (this.audible) this.setSound(this.audible);
        this.views.filter(v => v.cam.did === view.cam.did).forEach(v => v.pause());
        this.playback = new Playback(view.cam, view.info, view.index, this);
        this.views.forEach(v => v.node.inert = true);
        document.body.classList.add('playing-back');
        wall.append(this.playback.node);
        this.playback.node.focus({preventScroll: true});
        this.cameFrom = view;
    },
    async closePlayback() {
        const {playback} = this;
        if (!playback) return;
        this.playback = null;
        document.body.classList.remove('playing-back');
        if (playback.facts()) this.recordings.set(playback.cam.model, playback.facts());
        const closed = playback.close();
        this.views.forEach(v => v.node.inert = false);
        if (this.views.includes(this.cameFrom)) this.cameFrom.node.focus({preventScroll: true});
        await closed; // the camera has few places for viewers
        if (!this.playback) this.views.filter(v => v.state === 'paused').forEach(v => v.start());
    },
    // The login is saved and renews itself. Only when Xiaomi refuses it does a person have to act.
    async signInEnded() {
        if (this.askingSignIn) return;
        this.askingSignIn = true;
        panel.close();
        this.closePlayback();
        this.cameras = [];
        rebuild();
        await askSignIn('Xiaomi has ended your sign-in, for example after a password change. Sign in once more to go on.');
        this.askingSignIn = false;
        await loadCameras();
    },
    toast(text) {
        toastBox.textContent = text;
        toastBox.hidden = false;
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => toastBox.hidden = true, 5000);
    },

    openPanel(title, ...content) {
        panel.replaceChildren(
            el('header', {}, el('h2', {}, title),
                el('button', {class: 'tool', title: 'Close', 'aria-label': 'Close', onclick: () => panel.close()}, icon('close'))),
            ...content.filter(Boolean));
        if (!panel.open) panel.show();
    },
};

// --- the wall ---

function visibleViews() {
    const {room} = app;
    if (!room) return app.views;
    if (room === '*shared') return app.views.filter(v => v.cam.shared);
    return app.views.filter(v => (v.cam.room || '') === room.slice(1));
}

// The grid that gives the biggest pictures in this space. A wide window gets more
// columns, a tall one more rows.
function bestGrid(count, width, height) {
    let best = [1, 1], most = 0;
    for (let columns = 1; columns <= count; columns++) {
        const rows = Math.ceil(count / columns);
        const size = Math.min(width / columns, height / rows * RATIO);
        if (size > most) [most, best] = [size, [columns, rows]];
    }
    return best;
}

/** Puts views in centred rows inside a box. The two lenses of one camera touch when they are neighbours. */
function place(views, [columns, rows], box) {
    const width = Math.floor(Math.min(
        (box.width - GAP * (columns + 1)) / columns,
        (box.height - GAP * (rows + 1)) / rows * RATIO));
    const height = Math.round(width / RATIO);
    const used = Math.ceil(views.length / columns);
    const top = box.top + (box.height - used * height - (used - 1) * GAP) / 2;

    return views.map((view, at) => {
        const row = Math.floor(at / columns), column = at % columns;
        const inRow = Math.min(columns, views.length - row * columns);
        const left = box.left + (box.width - inRow * width - (inRow - 1) * GAP) / 2;
        const mate = offset => views[at + offset]?.cam === view.cam;
        return {
            view, width, height,
            left: left + column * (width + GAP),
            top: top + row * (height + GAP),
            joins: {
                right: columns > 1 && column < inRow - 1 && mate(1), left: columns > 1 && column > 0 && mate(-1),
                below: columns === 1 && mate(1), above: columns === 1 && mate(-1),
            },
        };
    });
}

/**
 * One big view. The space it cannot use, below it in a tall window and beside it in
 * a wide one, shows the other views small, if they are still big enough to be useful.
 */
function placeFocused(view, others, width, height) {
    const all = {left: 0, top: 0, width, height};
    const alone = () => place([view], [1, 1], all);
    if (!others.length) return alone();

    const [big] = alone();
    const tall = height - big.height > width - big.width;
    // small ones: at least two side by side, or they would look as important as the big one
    const space = tall ? {width, height: height - big.height - GAP} : {width: width - big.width - GAP, height};
    let grid = bestGrid(others.length, space.width, space.height);
    if (tall && grid[0] === 1) grid = [2, Math.ceil(others.length / 2)];
    const small = place(others, grid, {left: 0, top: 0, ...space});
    if (small[0].width < 180) return alone();

    const rows = Math.ceil(others.length / grid[0]);
    const used = tall ? rows * (small[0].height + GAP) : grid[0] * (small[0].width + GAP);
    const start = tall ? (height - big.height - used) / 2 : (width - big.width - used) / 2;
    const at = tall ? {left: 0, top: start + big.height + GAP, width, height: used} : {left: start + big.width + GAP, top: 0, width: used, height};
    const strip = place(others, grid, tall ? {...at, top: at.top - GAP, height: used + GAP} : {...at, left: at.left - GAP, width: used + GAP});
    return [{...big, ...(tall ? {top: start} : {left: start})}, ...strip];
}

function arrange() {
    let shown = visibleViews();
    if (app.focused && !shown.includes(app.focused)) app.focused = null;

    const width = wall.clientWidth, height = wall.clientHeight;
    let pages = 1, places;

    if (app.focused) {
        places = placeFocused(app.focused, shown.filter(v => v !== app.focused), width, height);
    } else {
        let size = shown.length;
        if (app.layout !== 'auto') {
            size = app.layout;
            pages = Math.max(1, Math.ceil(shown.length / size));
            app.page = Math.min(app.page, pages - 1);
            shown = shown.slice(app.page * size, (app.page + 1) * size);
        }
        places = place(shown, bestGrid(size, width, height), {left: 0, top: 0, width, height});
    }

    const placed = new Map(places.map(p => [p.view, p]));
    for (const view of app.views) {
        const p = placed.get(view);
        view.node.hidden = !p;
        if (!p) continue;

        const {joins} = p, half = GAP / 2;
        view.node.style.cssText =
            `left:${Math.round(p.left - (joins.left ? half : 0))}px;top:${Math.round(p.top - (joins.above ? half : 0))}px;` +
            `width:${p.width + (joins.left ? half : 0) + (joins.right ? half : 0)}px;` +
            `height:${p.height + (joins.above ? half : 0) + (joins.below ? half : 0)}px`;
        for (const side of ['left', 'right', 'above', 'below']) view.node.classList.toggle('joins-' + side, joins[side]);
        view.node.classList.toggle('small', p.width < 420);
        view.node.classList.toggle('focused', view === app.focused);
        const label = view === app.focused ? 'Back to all views (Esc)' : 'Enlarge (F)';
        view.focusButton.replaceChildren(icon(view === app.focused ? 'shrink' : 'expand'));
        view.focusButton.title = label;
        view.focusButton.setAttribute('aria-label', label);
    }

    $('pages').hidden = pages < 2;
    $('page').textContent = `${app.page + 1} / ${pages}`;
    $('empty').hidden = !app.views.length || places.length > 0;
    for (const button of $('layouts').children) button.setAttribute('aria-pressed', button.dataset.layout === String(app.layout));
}

/** The same after a deliberate change: views glide to their new place. */
function rearrange() {
    wall.classList.add('gliding');
    clearTimeout(app.glide);
    app.glide = setTimeout(() => wall.classList.remove('gliding'), 300);
    arrange();
}

function buildRooms() {
    const rooms = [...new Set(app.cameras.map(c => c.room || ''))].sort();
    const options = [el('option', {value: ''}, 'All rooms')];
    if (rooms.length > 1) options.push(...rooms.map(name => el('option', {value: '=' + name}, name || 'No room')));
    if (app.cameras.some(c => c.shared)) options.push(el('option', {value: '*shared'}, 'Shared with me'));
    $('room').replaceChildren(...options);
    $('room').value = app.room;
    if ($('room').selectedIndex < 0) $('room').value = app.room = '';
    $('room').hidden = options.length < 2;
}

function overrides() {
    return JSON.parse(app.load('overrides') || '{}');
}

function setOverride(did, change) {
    const all = overrides();
    all[did] = {...all[did], ...change};
    app.save('overrides', JSON.stringify(all));
    rebuild();
}

// Applies the camera list and the settings. A view that stays on the wall keeps its
// connection: opening a camera again takes seconds and costs one of its viewer slots.
function rebuild() {
    // Pairs first, so that in an even grid both lenses land next to each other.
    const custom = overrides();
    const described = app.cameras.map(cam => ({cam, info: describe(cam.model, custom[cam.did])}));
    described.sort((a, b) => b.info.lenses.length - a.info.lenses.length || Number(b.cam.online) - Number(a.cam.online));

    const old = new Map(app.views.map(v => [v.key, v]));
    const added = [];
    app.views = described.flatMap(({cam, info}) => info.lenses.map((lens, i) => {
        const key = `${cam.did}:${i}`;
        const view = old.get(key);
        if (view) {
            old.delete(key);
            view.update(cam, info, lens);
            return view;
        }
        const fresh = new View(cam, info, lens, i, app.account, app);
        added.push(fresh);
        return fresh;
    }));

    for (const view of old.values()) {
        if (app.audible === view) app.setSound(view);
        if (app.selected === view) app.selected = null;
        if (app.focused === view) app.focused = null;
        view.stop();
        view.node.remove();
    }
    added.forEach(v => { v.node.inert = Boolean(app.playback); wall.append(v.node); }); // the others stay in place, moving them would restart the video

    buildRooms();
    rearrange();
    added.forEach(v => v.start());
    app.changed();
}

// --- finding cameras ---

const saveRegions = regions => app.save('regions', regions.join());
const savedRegions = () => (app.load('regions') || '').split(',').filter(Boolean);

/** An account can have cameras in more than one region, and each has its own list. */
async function findCameras(regions) {
    const found = new Map(), warnings = [];
    await Promise.all(regions.map(async region => {
        try {
            const res = await engine.cameras(app.account, region);
            for (const cam of res.cameras) if (!found.has(cam.did)) found.set(cam.did, {...cam, region});
            if (region === app.region) warnings.push(...res.warnings || []);
        } catch (e) {
            if (region === app.region || !e.status) throw e; // elsewhere no account is normal
        }
    }));
    return {cameras: [...found.values()], warnings};
}

async function loadCameras(everywhere) {
    showMessage('Looking for your cameras');
    const known = savedRegions();
    const regions = everywhere || !known.length ? REGIONS.map(([id]) => id) : [...new Set([app.region, ...known])];

    let result;
    try {
        result = await findCameras(regions);
    } catch (e) {
        if (e.status === 401) return app.signInEnded();
        showMessage('Could not get the camera list', e.message, ['Try again', () => loadCameras(everywhere)], ['Settings', openSettings]);
        return;
    }

    app.cameras = result.cameras;
    saveRegions([...new Set(result.cameras.map(c => c.region))]);
    app.warnings = result.warnings;

    if (!app.cameras.length) {
        rebuild(); // closes the views of cameras that are gone
        showMessage('No cameras in this account', 'Check that this is the account you use in Mi Home, and that the region is the same.',
            ['Look again', () => loadCameras(true)], ['Settings', openSettings]);
        return;
    }
    showMessage();
    rebuild();
    app.views.filter(v => v.state === 'error').forEach(v => v.restart()); // looking again is also trying again
}

// --- settings ---

function openSettings() {
    const custom = overrides();
    const toggle = (checked, label, onchange) =>
        el('label', {class: 'check'}, el('input', {type: 'checkbox', checked, onchange: ev => onchange(ev.target.checked)}), label);

    app.openPanel('Settings',
        app.cameras.length ? el('h3', {}, 'Cameras') : null,
        ...app.cameras.map(cam => {
            const info = describe(cam.model, custom[cam.did]);
            return el('section', {class: 'camera'},
                el('strong', {}, cam.name),
                el('span', {class: 'hint'}, [info.name, cam.room, cam.shared ? 'shared with you' : '', cam.online ? '' : 'offline'].filter(Boolean).join(', ')),
                toggle(info.lenses.length > 1, 'Has two lenses', dual => setOverride(cam.did, {dual})),
                toggle(info.lenses[0].motor, 'Can pan and tilt', motor => setOverride(cam.did, {motor})));
        }),
        el('h3', {}, 'Window'),
        el('label', {}, 'Theme', themeSelect()),
        app.closing ? el('label', {}, 'When you close the window', closeSelect()) : null,
        app.warnings?.length ? el('p', {class: 'hint'}, `Not everything loaded: ${app.warnings.join('; ')}`) : null,
        el('h3', {}, 'Account'),
        el('p', {class: 'hint'}, 'You stay signed in on this PC until you choose Sign out.'),
        el('label', {}, 'Region set in Mi Home', regionSelect(app.region, region => {
            app.region = region;
            app.save('region', region);
            loadCameras();
        })),
        el('div', {class: 'row'},
            el('button', {class: 'button', onclick: () => { panel.close(); loadCameras(true); }}, 'Look for cameras in every region'),
            el('button', {
                class: 'button',
                onclick: async () => {
                    await engine.signOut(app.account).catch(e => app.toast(e.message));
                    app.save('regions', '');
                    location.reload();
                },
            }, 'Sign out')));
}

/** A list of [value, label] to choose from. */
function choose(value, options, onchange) {
    const select = el('select', {onchange: () => onchange(select.value, select)},
        ...options.map(([id, label]) => el('option', {value: id}, label)));
    select.value = value;
    return select;
}

const themeSelect = () => choose(theme.choice, [['dark', 'Dark'], ['light', 'Light'], ['system', 'Same as Windows']], async value => {
    theme.choice = value;
    if (app.closing) await engine.setAppChoice({theme: value}).catch(e => app.toast(e.message));
});

const closeSelect = () => choose(app.closing,
    [['ask', 'Ask what to do'], ['background', 'Keep running in the background'], ['quit', 'Quit Multiview']],
    async (value, select) => {
        try {
            await engine.setAppChoice({close: value});
            app.closing = value;
        } catch (e) {
            select.value = app.closing;
            app.toast(e.message);
        }
    });

// --- the app around this page ---

/** The app sees by this connection that a window is open. Nothing else is sent, except "quit". */
function holdWindow() {
    const url = new URL('api/multiview/window', location.href);
    url.protocol = url.protocol.replace('http', 'ws');
    const socket = new WebSocket(url);
    socket.onopen = () => app.ended && location.reload(); // it started again
    socket.onmessage = ev => {
        if (ev.data !== 'quit') return;
        app.ended = true;
        notice.textContent = 'Multiview has quit. You can close this window.'; // a browser may refuse to do it
        notice.hidden = false;
        window.close();
    };
    socket.onclose = () => setTimeout(holdWindow, 2000); // the app may start again
}

async function joinApp() {
    try {
        const choices = await engine.appChoices();
        app.closing = choices.close;
        if (choices.theme && choices.theme !== theme.choice) theme.choice = choices.theme;
    } catch {
        return; // a plain engine: no app that could stay in the background
    }
    holdWindow();
}

// --- messages instead of the wall ---

function showMessage(title, text, ...actions) {
    const box = $('message');
    box.hidden = !title;
    if (!title) return box.replaceChildren();
    box.replaceChildren(el('div', {},
        el('h1', {}, title), text ? el('p', {}, text) : null,
        el('div', {class: 'row'}, ...actions.map(([label, onclick], i) => el('button', {class: i ? 'button' : 'button main', onclick}, label)))));
}

// --- start ---

$('layouts').append(...['auto', ...SIZES].map(layout => {
    const button = el('button', {
        onclick: () => {
            app.layout = layout;
            app.focused = null;
            app.page = 0;
            app.save('layout', layout);
            rearrange();
        },
    }, layout === 'auto' ? 'Auto' : String(layout));
    button.dataset.layout = layout;
    button.title = layout === 'auto' ? 'Fit every view' : layout === 1 ? 'One view at a time' : `Up to ${layout} views`;
    return button;
}));
$('room').addEventListener('change', ev => { app.room = ev.target.value; app.page = 0; app.focused = null; rearrange(); });
$('previous').append(icon('left'));
$('next').append(icon('right'));
$('previous').addEventListener('click', () => { app.page = Math.max(0, app.page - 1); arrange(); });
$('next').addEventListener('click', () => { app.page++; arrange(); });
$('settings').addEventListener('click', openSettings);
$('report').addEventListener('click', () => openReport(app));
$('fullscreen').addEventListener('click', () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());

document.addEventListener('keydown', ev => {
    if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.target.closest('input, select, form, dialog')) return;
    if (app.playback) {
        if (!ev.target.closest('[popover]') && app.playback.onKey(ev)) ev.preventDefault();
    } else if (ev.key === 'Escape' && app.focused) {
        app.focus(app.focused);
        ev.preventDefault();
    } else if (app.selected && !app.selected.node.hidden && app.selected.onKey(ev)) {
        ev.preventDefault();
    }
});
panel.addEventListener('keydown', ev => ev.key === 'Escape' && panel.close());
addEventListener('themechange', () => app.playback?.timeline?.draw()); // a canvas does not follow by itself
new ResizeObserver(arrange).observe(wall);

async function start() {
    joinApp();
    app.region = app.load('region') || 'sg';
    const layout = app.load('layout');
    if (SIZES.includes(Number(layout))) app.layout = Number(layout);

    if (!canPlayH265()) {
        notice.replaceChildren(el('strong', {}, 'This browser cannot play H.265, the format these cameras send. '),
            'Open this page in Chrome with "Use graphics acceleration" turned on.');
        notice.hidden = false;
    }

    let accounts;
    try {
        accounts = await engine.accounts();
    } catch (e) {
        showMessage('The camera engine is not running', e.message, ['Try again', () => location.reload()]);
        return;
    }

    if (accounts.length) app.account = accounts[0];
    else await askSignIn();
    await loadCameras();
}

async function askSignIn(note) {
    const before = app.account;
    document.body.classList.add('signing-in');
    $('message').hidden = false;
    await signIn($('message'), app.region, region => { app.region = region; app.save('region', region); }, note);
    document.body.classList.remove('signing-in');

    const accounts = await engine.accounts();
    app.account = accounts.find(id => id !== before) || accounts[0];
    if (before && before !== app.account) await engine.signOut(before).catch(() => {}); // its login no longer works
}

window.multiview = app; // for debugging in the console
start();
