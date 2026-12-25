// 20x20 stroke icons, drawn for this app.
const PATHS = {
    sound: '<path d="M3 8v4h3l4 3V5L6 8H3Z"/><path d="M13 7.5a3.5 3.5 0 0 1 0 5M15.3 5.2a6.8 6.8 0 0 1 0 9.6"/>',
    mute: '<path d="M3 8v4h3l4 3V5L6 8H3Z"/><path d="m13 8 4 4m0-4-4 4"/>',
    photo: '<path d="M3 6.5h3l1.3-2h5.4l1.3 2h3v9H3v-9Z"/><circle cx="10" cy="10.8" r="2.7"/>',
    record: '<circle cx="10" cy="10" r="6.5"/><circle cx="10" cy="10" r="2.6" fill="currentColor" stroke="none"/>',
    stop: '<circle cx="10" cy="10" r="6.5"/><path d="M8 8h4v4H8z" fill="currentColor" stroke="none"/>',
    expand: '<path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4"/>',
    shrink: '<path d="M7 3v4H3M17 7h-4V3M13 17v-4h4M3 13h4v4"/>',
    up: '<path d="m5 12.5 5-5 5 5"/>',
    down: '<path d="m5 7.5 5 5 5-5"/>',
    left: '<path d="m12.5 5-5 5 5 5"/>',
    right: '<path d="m7.5 5 5 5-5 5"/>',
    history: '<path d="M3.6 7.5A7 7 0 1 1 3 10.4"/><path d="M3 4v3.8h3.8M10 6.3V10l2.6 1.7"/>',
    play: '<path d="M6.5 4.5v11l9-5.5-9-5.5Z" fill="currentColor"/>',
    pause: '<path d="M7 5v10M13 5v10" stroke-width="2.4"/>',
    previous: '<path d="M14.5 5v10L7 10l7.5-5Z" fill="currentColor"/><path d="M5.2 5v10"/>',
    next: '<path d="M5.5 5v10L13 10 5.5 5Z" fill="currentColor"/><path d="M14.8 5v10"/>',
    save: '<path d="M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 13v3.5h12V13"/>',
    zoomin: '<path d="M10 5v10M5 10h10"/>',
    zoomout: '<path d="M5 10h10"/>',
    close: '<path d="m5 5 10 10M15 5 5 15"/>',
};

export function icon(name) {
    const span = document.createElement('span');
    span.className = 'icon';
    span.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true">${PATHS[name]}</svg>`;
    return span;
}

/** el('button', {class: 'x', onclick}, child, 'text') */
export function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (value === undefined || value === false) continue;
        if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
        else if (key in node && key !== 'list' && typeof value !== 'string') node[key] = value;
        else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.filter(c => c !== null && c !== undefined && c !== false));
    return node;
}
