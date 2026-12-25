import './player.js';
import {Recorder, fileName, savePhoto} from './capture.js';
import {engine} from './engine.js';
import {el, icon} from './icons.js';

const STEP = 350; // ms between motor steps while a button is held
const LEFT = 1, RIGHT = 2, UP = 3, DOWN = 4;
const DIRECTIONS = {ArrowLeft: LEFT, ArrowRight: RIGHT, ArrowUp: UP, ArrowDown: DOWN};

// What went wrong, in words a person can act on. First match wins.
const REASONS = [
    [/engine/i, 'The camera engine has stopped', 'Start it again with start.cmd. This view comes back by itself.'],
    [/do not know this camera/i, 'Xiaomi could not find this camera', 'Open Settings and look for cameras in every region.'],
    [/no answer from Xiaomi|find Xiaomi's servers/i, 'Cannot reach Xiaomi',
        'Check the internet connection. Some campus and office networks block camera traffic. A phone hotspot shows whether that is the reason.'],
    [/direct path/i, 'No way through to the camera',
        'It is online, but the networks in between blocked every route. Try again, or try a phone hotspot.'],
    [/offline/i, 'Camera is offline', 'Check its power and Wi-Fi.'],
    [/not supported|unsupported/i, 'This model is not supported yet', 'Its connection type is not one the engine can open.'],
    [/codecs not matched/i, 'This browser cannot play H.265 video', 'Open this page in Chrome with graphics acceleration turned on.'],
    [/timeout|unreachable|no route|refused|can't send/i, 'No answer from the camera', 'It may be busy or restarting. Try again in a moment.'],
    [/EOF|closed|reset|no video|no audio/i, 'The camera ended the connection',
        'It may have too many viewers. Close Mi Home or the old viewer.'],
    [/sign-in has ended/i, 'Signed out by Xiaomi', 'Sign in again to go on.'],
];

// How the picture gets here, if not over the local network. A relay is the slower way.
const ROUTES = {'cs2+p2p': 'internet', 'cs2+relay': 'internet, relay'};

export function explain(message) {
    const found = REASONS.find(([pattern]) => pattern.test(message));
    return found ? {title: found[1], hint: found[2]} : {title: 'Could not start this view', hint: message};
}

/** One tile: one lens of one camera. */
export class View {
    constructor(cam, info, lens, index, account, host) {
        Object.assign(this, {cam, info, lens, index, account, host});
        this.key = cam.did + ':' + index;
        this.quality = host.load('quality:' + this.key) || 'hd';
        this.build();
    }

    get title() {
        return this.lens.label ? `${this.cam.name}, ${this.lens.label}` : this.cam.name;
    }

    get streamName() {
        return `${this.cam.did}-${this.index + 1}-${this.quality}`;
    }

    get source() {
        const query = new URLSearchParams({did: this.cam.did, model: this.cam.model});
        if (this.lens.channel) query.set('channel', this.lens.channel);
        if (this.info.lenses.length > 1) query.set('lenses', '2'); // both over one connection
        query.set('subtype', this.quality === 'sd' ? this.info.sd : this.info.hd);
        return `xiaomi://${this.account}:${this.cam.region}@${this.cam.ip || '0.0.0.0'}?${query}`;
    }

    build() {
        const tool = (name, label, onclick) => el('button', {class: 'tool', title: label, 'aria-label': label, onclick}, icon(name));

        this.player = el('camera-video');
        this.player.addEventListener('state', ev => this.show(ev.detail.state, ev.detail.message));
        this.player.addEventListener('size', () => this.facts());

        this.cover = el('div', {class: 'cover', role: 'status'});
        this.size = el('span', {class: 'size'});
        this.clock = el('span', {class: 'clock', hidden: true});

        this.soundButton = tool('mute', 'Turn sound on (M)', () => this.host.setSound(this));
        this.recordButton = tool('record', 'Record (R)', () => this.toggleRecording());
        this.focusButton = tool('expand', 'Enlarge (F)', () => this.host.focus(this));
        this.qualityButton = el('button', {class: 'tool text', onclick: () => this.setQuality(this.quality === 'hd' ? 'sd' : 'hd')});

        this.name = el('strong');
        this.lensName = el('span', {class: 'lens'});

        this.node = el('article', {
            class: 'view', tabindex: '0',
            onfocusin: () => this.host.select(this),
            ondblclick: ev => ev.target.closest('button') || this.host.focus(this),
        },
        this.player, this.cover,
        el('div', {class: 'caption'},
            this.name, this.lensName, this.size, this.clock),
        el('div', {class: 'tools'},
            this.soundButton,
            tool('photo', 'Save a photo (S)', () => this.savePhoto()),
            this.recordButton,
            tool('history', 'Recordings on the SD card (P)', () => this.host.openPlayback(this)),
            this.qualityButton, this.focusButton));

        this.recorder = new Recorder({node: this.node, button: this.recordButton, clock: this.clock, toast: this.host.toast.bind(this.host)});
        this.showNames();
        this.showQuality();
    }

    /** Everything that can change without touching the video. */
    showNames() {
        this.name.textContent = this.cam.name;
        this.lensName.textContent = this.lens.label;
        this.lensName.hidden = !this.lens.label;
        this.node.setAttribute('aria-label', this.title);
        if (this.lens.motor && !this.pad) {
            this.node.append(this.pad = this.buildPad());
        } else if (!this.lens.motor && this.pad) {
            this.release();
            this.pad.remove();
            this.pad = null;
        }
    }

    /**
     * Takes new settings. The picture keeps running unless the camera has to be asked
     * for something else. A new address or a second lens is no reason: they count next time.
     */
    update(cam, info, lens) {
        const wanted = () => [this.cam.region, this.cam.model, this.lens.channel, this.info.hd, this.info.sd].join();
        const before = wanted();
        Object.assign(this, {cam, info, lens});
        this.showNames();
        if (wanted() !== before) this.restart();
    }

    // --- playing ---

    async start() {
        this.show('connecting');
        try {
            await engine.setStream(this.streamName, this.source);
        } catch (e) {
            this.show('error', e.message);
            return;
        }
        this.player.start(this.streamName);
    }

    stop() {
        clearTimeout(this.again);
        this.recorder.stop();
        this.release();
        this.player.stop();
    }

    /** Leaves the camera to another connection until start(). */
    pause() {
        this.stop();
        this.show('paused');
    }

    async restart() {
        this.player.stop();
        await this.start();
    }

    setQuality(quality) {
        this.quality = quality;
        this.host.save('quality:' + this.key, quality);
        this.recorder.stop(); // the recording belongs to the old stream
        this.showQuality();
        this.restart();
    }

    showQuality() {
        const label = this.quality === 'hd' ? 'Switch to standard quality' : 'Switch to high quality';
        this.qualityButton.textContent = this.quality.toUpperCase();
        this.qualityButton.title = label;
        this.qualityButton.setAttribute('aria-label', `${this.quality.toUpperCase()}. ${label}`);
    }

    show(state, message = '') {
        if (state === 'error' && /stream not found/i.test(message)) {
            // The engine was restarted and has forgotten this view.
            state = 'connecting';
            message = '';
            this.player.stop();
            clearTimeout(this.again);
            this.again = setTimeout(() => this.start(), 500);
        }
        this.state = state;
        this.message = message;
        this.node.dataset.state = state;

        const cover = [];
        if (state === 'connecting') cover.push(el('p', {class: 'busy'}, 'Connecting'));
        if (state === 'stalled') {
            cover.push(el('p', {class: 'busy'}, 'Waiting for video'));
            if (this.route && this.quality === 'hd') cover.push(el('p', {class: 'hint'}, 'If this happens often, switch this view to SD.'));
        }
        if (state === 'asleep') {
            cover.push(el('p', {}, this.lens.label ? `${this.lens.label} is asleep` : 'Camera is asleep'),
                el('button', {class: 'button', onclick: () => this.wake()}, 'Wake'));
        }
        if (state === 'error' && /sign-in has ended/.test(message)) this.host.signInEnded();
        if (state === 'error') {
            let {title, hint} = explain(message);
            if (this.cam.local === false && /timeout/i.test(message) && !/cs2/.test(message)) {
                title = 'Camera is on another network';
                hint = 'This older model can only be opened from its own network.';
            }
            cover.push(el('p', {}, title), el('p', {class: 'hint'}, hint),
                el('button', {class: 'button', onclick: () => this.restart()}, 'Try again'));
            this.checkSleep();
        }
        this.cover.replaceChildren(...cover);
        if (state === 'live') this.findRoute();
        this.facts();
        this.host.changed();
    }

    facts() {
        const {videoWidth: w, videoHeight: h} = this.player.video || {};
        this.size.textContent = this.state === 'live' && w ? [`${w}×${h}`, this.route].filter(Boolean).join(', ') : '';
    }

    async findRoute() {
        const {producers = []} = await engine.stream(this.streamName).catch(() => ({}));
        this.protocol = producers[0]?.protocol || '';
        this.route = ROUTES[this.protocol] || '';
        this.facts();
    }

    // A sleeping camera looks like a broken one, so ask before blaming the network.
    async checkSleep() {
        const names = [this.info.power, this.lens.power].filter(Boolean);
        try {
            const props = await engine.props(this.cam, this.account, names);
            this.asleep = names.filter(name => props[name] === false);
        } catch {
            return; // the first error stays on screen
        }
        if (this.asleep.length && this.state === 'error') {
            this.player.stop();
            this.show('asleep');
        }
    }

    async wake() {
        this.show('connecting');
        try {
            for (const prop of this.asleep) await engine.setProp(this.cam, this.account, prop, true);
        } catch (e) {
            this.show('error', e.message);
            return;
        }
        setTimeout(() => this.host.wokeUp(this.cam), 3000); // the lens needs a moment
    }

    // --- pan and tilt ---

    buildPad() {
        const button = (name, direction, label) => el('button', {
            class: name, title: label, 'aria-label': label,
            onpointerdown: ev => {
                ev.currentTarget.setPointerCapture(ev.pointerId);
                this.press(direction);
            },
            onpointerup: () => this.release(),
            onpointercancel: () => this.release(),
            onlostpointercapture: () => this.release(),
            onclick: ev => ev.detail === 0 && this.step(direction), // Enter or Space
        }, icon(name));
        return el('div', {class: 'pad', role: 'group', 'aria-label': 'Move the camera'},
            button('up', UP, 'Tilt up'), button('left', LEFT, 'Pan left'),
            button('right', RIGHT, 'Pan right'), button('down', DOWN, 'Tilt down'));
    }

    press(direction) {
        this.release();
        this.step(direction);
        this.moving = setInterval(() => this.step(direction), STEP);
    }

    release() {
        clearInterval(this.moving);
        this.moving = 0;
    }

    async step(direction) {
        // a held key repeats 30 times a second, the motor cannot
        const now = performance.now();
        if (this.state !== 'live' || this.stepping || now - (this.lastStep || 0) < STEP - 50) return;
        this.stepping = true;
        this.lastStep = now;
        try {
            await engine.motor(this.streamName, direction);
        } catch (e) {
            this.release();
            this.host.toast(`Could not move ${this.cam.name}: ${e.message}`);
        } finally {
            this.stepping = false;
        }
    }

    // --- sound, photo, recording ---

    showSound(on) {
        this.player.muted = !on;
        this.node.classList.toggle('audible', on);
        const label = on ? 'Turn sound off (M)' : 'Turn sound on (M)';
        this.soundButton.replaceChildren(icon(on ? 'sound' : 'mute'));
        this.soundButton.title = label;
        this.soundButton.setAttribute('aria-label', label);
        this.soundButton.setAttribute('aria-pressed', on);
    }

    savePhoto() {
        savePhoto(this.state === 'live' ? this.player.video : null, fileName(this.title, new Date(), 'png'), this.host.toast.bind(this.host));
    }

    toggleRecording() {
        if (this.recorder.running) this.recorder.stop();
        else if (this.state !== 'live') this.host.toast('Recording needs a live picture');
        else this.recorder.start(this.streamName, fileName(this.title, new Date(), 'mp4'));
    }

    onKey(ev) {
        const direction = DIRECTIONS[ev.key];
        if (direction && this.lens.motor) {
            this.step(direction);
            return true;
        }
        const action = {
            m: () => this.host.setSound(this), s: () => this.savePhoto(),
            r: () => this.toggleRecording(), f: () => this.host.focus(this), p: () => this.host.openPlayback(this),
        }[ev.key.toLowerCase()];
        if (action) action();
        return Boolean(action);
    }
}
