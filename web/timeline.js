import {el} from './icons.js';

const MIN = 60, HOUR = 3600, DAY = 86400;
const SPANS = [2 * MIN, 10 * MIN, 30 * MIN, HOUR, 3 * HOUR, 6 * HOUR, DAY, 3 * DAY, 7 * DAY, 14 * DAY, 31 * DAY];
const STEPS = [10, 30, MIN, 2 * MIN, 5 * MIN, 10 * MIN, 30 * MIN, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY];

const two = n => String(n).padStart(2, '0');
export const now = () => Date.now() / 1000;
export const midnight = at => new Date(at * 1000).setHours(0, 0, 0, 0) / 1000;
export const time = (at, seconds = true) => {
    const d = new Date(at * 1000);
    return `${two(d.getHours())}:${two(d.getMinutes())}${seconds ? ':' + two(d.getSeconds()) : ''}`;
};
export const day = at => new Date(at * 1000).toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});

/** The first clip that ends after a moment. Clips are [start, seconds, event], oldest first. */
export function firstAfter(clips, at) {
    let low = 0, high = clips.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (clips[middle][0] + clips[middle][1] > at) high = middle;
        else low = middle + 1;
    }
    return low;
}

/** The clip to play for a moment: the one that covers it, or else the next one. */
export function clipAt(clips, at) {
    const clip = clips[firstAfter(clips, at)];
    return clip ? {start: clip[0], seconds: clip[1], offset: Math.max(0, Math.floor(at - clip[0]))} : null;
}

/**
 * What the card holds, along a line of time. Click to go there, drag to move along,
 * wheel or pinch to zoom.
 */
export class Timeline {
    /** @param {{onseek: (at: number) => void, onspan: (span: number) => void}} host */
    constructor(host) {
        this.host = host;
        this.rows = [];
        this.at = now();
        this.span = 3 * HOUR;
        this.from = this.at - this.span * .8;
        this.pointers = new Map();
        this.moved = 0;

        this.canvas = el('canvas', {
            tabindex: '0', role: 'slider', 'aria-label': 'Time', 'aria-orientation': 'horizontal',
            onpointerdown: ev => this.down(ev), onpointermove: ev => this.move(ev),
            onpointerup: ev => this.up(ev), onpointercancel: ev => this.up(ev, true),
            onpointerleave: () => { this.hover = null; this.draw(); },
            onkeydown: ev => this.key(ev),
        });
        this.canvas.addEventListener('wheel', ev => this.wheel(ev), {passive: false});
        this.node = el('div', {class: 'timeline'}, this.canvas);
        new ResizeObserver(() => this.draw()).observe(this.node);
    }

    get first() { return Math.min(...this.rows.filter(r => r.clips.length).map(r => r.clips[0][0]), now() - HOUR); }

    setRows(rows) {
        this.rows = rows;
        this.draw();
    }

    /** Moves the playhead. The line follows it, unless the person has just moved the line. */
    setAt(at) {
        this.at = at;
        const place = (at - this.from) / this.span;
        if (Date.now() - this.moved > 8000 && !this.pointers.size && (place < .02 || place > .97)) this.from = at - this.span * .15;
        this.canvas.setAttribute('aria-valuenow', Math.round(at));
        this.canvas.setAttribute('aria-valuetext', `${day(at)} ${time(at)}`);
        this.draw();
    }

    show(from, span) {
        this.span = span;
        this.from = from;
        this.limit();
        this.moved = 0;
        this.draw();
        this.host.onspan(this.span);
    }

    zoom(direction, around = this.at) {
        const at = SPANS.findIndex(s => s >= this.span * .99);
        this.scale(SPANS[Math.max(0, Math.min(SPANS.length - 1, (at < 0 ? SPANS.length - 1 : at) + direction))], around);
    }

    scale(span, around) {
        span = Math.max(SPANS[0], Math.min(SPANS.at(-1), span));
        const inside = around >= this.from && around <= this.from + this.span;
        const place = inside ? (around - this.from) / this.span : .5;
        this.from = around - span * place;
        this.span = span;
        this.limit();
        this.moved = Date.now();
        this.draw();
        this.host.onspan(span);
    }

    limit() {
        const last = now() + this.span * .1;
        this.from = Math.min(Math.max(this.from, this.first - this.span * .1), last - this.span * .5);
    }

    // --- pointer and keys ---

    timeAt(ev) {
        const box = this.canvas.getBoundingClientRect();
        return this.from + (ev.clientX - box.left) / box.width * this.span;
    }

    down(ev) {
        if (ev.button) return;
        this.canvas.setPointerCapture(ev.pointerId);
        this.pointers.set(ev.pointerId, {x: ev.clientX});
        this.grab = {x: ev.clientX, from: this.from, dragged: this.pointers.size > 1};
        this.pinch = null;
    }

    move(ev) {
        const pointer = this.pointers.get(ev.pointerId);
        this.hover = ev.pointerType === 'mouse' ? this.timeAt(ev) : null;
        if (pointer) {
            pointer.x = ev.clientX;
            const width = this.canvas.clientWidth;
            if (this.pointers.size === 2) {
                const [a, b] = [...this.pointers.values()];
                const apart = Math.max(20, Math.abs(a.x - b.x));
                const middle = ((a.x + b.x) / 2 - this.canvas.getBoundingClientRect().left) / width;
                this.pinch ||= {apart, span: this.span, at: this.from + middle * this.span};
                this.scale(this.pinch.span * this.pinch.apart / apart, this.pinch.at);
                this.from = this.pinch.at - middle * this.span;
                this.grab.dragged = true;
            } else {
                if (Math.abs(ev.clientX - this.grab.x) > 4) this.grab.dragged = true;
                if (this.grab.dragged && !this.pinch) {
                    this.from = this.grab.from - (ev.clientX - this.grab.x) / width * this.span;
                    this.limit();
                    this.moved = Date.now();
                    this.hover = null;
                }
            }
        }
        this.canvas.classList.toggle('dragging', Boolean(pointer && this.grab.dragged));
        this.draw();
    }

    up(ev, cancelled) {
        if (!this.pointers.delete(ev.pointerId)) return;
        this.canvas.classList.remove('dragging');
        if (!cancelled && !this.grab.dragged) this.host.onseek(this.timeAt(ev));
        if (this.pointers.size) this.grab = {x: [...this.pointers.values()][0].x, from: this.from, dragged: true};
    }

    wheel(ev) {
        ev.preventDefault();
        const sideways = ev.shiftKey ? ev.deltaY : ev.deltaX;
        if (Math.abs(sideways) > Math.abs(ev.shiftKey ? 0 : ev.deltaY)) {
            this.from += sideways / this.canvas.clientWidth * this.span;
            this.limit();
            this.moved = Date.now();
            this.draw();
        } else {
            this.scale(this.span * Math.exp(Math.max(-120, Math.min(120, ev.deltaY)) / 400), this.timeAt(ev));
        }
    }

    key(ev) {
        const step = {ArrowLeft: -10, ArrowRight: 10, PageUp: -10 * MIN, PageDown: 10 * MIN}[ev.key];
        if (step) this.host.onseek(this.at + step);
        else if (ev.key === '+' || ev.key === '=') this.zoom(-1);
        else if (ev.key === '-') this.zoom(1);
        else return;
        ev.preventDefault();
        ev.stopPropagation();
    }

    // --- drawing ---

    draw() {
        if (!this.pending) this.pending = requestAnimationFrame(() => { this.pending = 0; this.paint(); });
    }

    paint() {
        const {canvas, from, span} = this;
        const width = canvas.clientWidth, height = canvas.clientHeight, ratio = devicePixelRatio || 1;
        if (!width) return;
        if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
        }
        const c = canvas.getContext('2d');
        c.setTransform(ratio, 0, 0, ratio, 0, 0);
        c.clearRect(0, 0, width, height);

        const style = getComputedStyle(canvas);
        const color = name => style.getPropertyValue(name).trim();
        const x = at => (at - from) / span * width;
        const labels = 22, rows = Math.max(1, this.rows.length), gap = 4;
        const row = (height - labels - gap * (rows - 1)) / rows;

        // times
        const step = STEPS.find(s => s / span * width >= (s >= DAY ? 84 : 58)) || STEPS.at(-1);
        c.font = `12px ${style.fontFamily}`;
        c.textBaseline = 'middle';
        c.textAlign = 'center';
        const ticks = [];
        for (let start = midnight(from); start < from + span; start = midnight(start + 26 * HOUR)) { // days differ in length where clocks change
            if (step >= DAY) {
                if (Math.round(start / DAY) % (step / DAY) === 0) ticks.push([start, day(start)]);
                continue;
            }
            for (let at = start; at < start + DAY; at += step) {
                if (at >= from && at <= from + span) ticks.push([at, at === start ? day(at) : time(at, step < MIN)]);
            }
        }

        this.rows.forEach(({clips}, i) => {
            const top = labels + i * (row + gap);
            c.fillStyle = color('--tile');
            c.beginPath();
            c.roundRect(0, top, width, row, 3);
            c.fill();

            // clips follow each other closely: one bar for all that touch, or a full card would be thousands
            c.save();
            c.clip();
            const paint = (only, fill, least) => {
                c.fillStyle = fill;
                let left = null, right = 0;
                for (let n = firstAfter(clips, from); n < clips.length && clips[n][0] < from + span; n++) {
                    if (only && !clips[n][2]) continue;
                    const a = x(clips[n][0]), b = Math.max(a + least, x(clips[n][0] + clips[n][1]));
                    if (left !== null && a <= right + .8) right = Math.max(right, b);
                    else {
                        if (left !== null) c.fillRect(left, top, right - left, row);
                        [left, right] = [a, b];
                    }
                }
                if (left !== null) c.fillRect(left, top, right - left, row);
            };
            paint(false, color('--line'), .8);
            paint(true, color('--amber'), 1.5);
            c.restore();
        });

        c.textAlign = 'left';
        this.rows.forEach(({name}, i) => {
            if (!name || row < 14) return;
            const top = labels + i * (row + gap) + row / 2;
            c.fillStyle = color('--tile');
            c.globalAlpha = .75;
            c.fillRect(0, top - row / 2, c.measureText(name).width + 14, row);
            c.globalAlpha = 1;
            c.fillStyle = color('--ink-2');
            c.fillText(name, 7, top + .5);
        });
        c.textAlign = 'center';

        const flags = [this.at, this.hover].filter(Boolean).map(x);
        c.fillStyle = color('--ink-2');
        for (const [at, label] of ticks) {
            const place = x(at);
            c.fillRect(Math.round(place), labels - 5, 1, 5);
            const half = c.measureText(label).width / 2;
            if (place - half > 0 && place + half < width && !flags.some(f => Math.abs(f - place) < half + 32)) c.fillText(label, place, 8);
        }

        const flag = (at, fill, text) => {
            const place = x(at), label = text ? time(at) : '';
            if (place < 0 || place > width) return;
            c.fillStyle = fill;
            c.fillRect(Math.round(place) - 1, text ? 14 : labels - 6, 2, height);
            if (!label) return;
            const wide = c.measureText(label).width + 12, left = Math.max(0, Math.min(width - wide, place - wide / 2));
            c.beginPath();
            c.roundRect(left, 0, wide, 17, 3);
            c.fill();
            c.fillStyle = color('--bar');
            c.fillText(label, left + wide / 2, 9);
        };
        if (this.hover) flag(this.hover, color('--ink-2'), true);
        flag(this.at, color('--ink'), !this.hover || Math.abs(x(this.hover) - x(this.at)) > 80);
    }
}

export const spanName = span => span < HOUR ? `${Math.round(span / MIN)} min` : span < DAY * .98 ? `${Math.round(span / HOUR * 10) / 10} h` : `${Math.round(span / DAY * 10) / 10} days`.replace(/^1 days/, '1 day');
