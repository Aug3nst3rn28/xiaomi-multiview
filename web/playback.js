import './player.js';
import {Recorder, download, fileName, savePhoto} from './capture.js';
import {engine} from './engine.js';
import {el, icon} from './icons.js';
import {Timeline, clipAt, day, firstAfter, midnight, now, spanName, time} from './timeline.js';

// Recordings on a camera's SD card.
//
// The main lens plays as a stream: the camera sends it at the right pace, also 4 and 16
// times as fast. A second lens has clips of its own, and cameras do not stream those
// reliably, so they are fetched as files and kept in step with the first lens.

const SPEEDS = [1, 4, 16];
const REFRESH = 91000; // new clips appear while you watch, Xiaomi's app looks as often
const DAY = 86400;

const REASONS = [
    [/no answer about the SD card/i, 'No answer about recordings', 'The camera may have no SD card, or this model keeps recordings another way.'],
    [/does not have this recording/i, 'The camera no longer has this recording', 'It writes over the oldest ones. Pick a later time.'],
    [/not supported/i, 'No recordings on this model', 'Its connection type cannot carry them.'],
    [/engine/i, 'The camera engine has stopped', 'Start it again with start.cmd.'],
    [/timeout|closed|EOF|reset|silent|failed to fetch|network/i, 'The camera ended the connection', 'It may be busy. Close Mi Home and try again.'],
];
const explain = message => {
    const found = REASONS.find(([pattern]) => pattern.test(message));
    return found ? {title: found[1], hint: found[2]} : {title: 'Could not play this recording', hint: message};
};

/** One picture: the video, the last still while another place loads, and a message over it. */
class Tile {
    constructor(label) {
        this.still = el('canvas', {class: 'still', hidden: true});
        this.cover = el('div', {class: 'cover', role: 'status'});
        this.slot = el('div', {class: 'slot'});
        this.clock = el('span', {class: 'clock', hidden: true});
        this.node = el('article', {class: 'record', 'aria-label': label || 'Recording'}, this.slot, this.still, this.cover,
            el('div', {class: 'caption'}, label ? el('span', {class: 'lens'}, label) : null, this.clock));
    }

    use(player) {
        this.slot.replaceChildren(player);
    }

    /** Keeps the last picture on screen until the next one arrives. */
    freeze(video) {
        if (!video?.videoWidth) return;
        this.still.width = video.videoWidth;
        this.still.height = video.videoHeight;
        this.still.getContext('2d').drawImage(video, 0, 0);
        this.still.hidden = false;
    }

    clear() {
        this.still.hidden = true;
        this.say();
    }

    say(title, hint, ...buttons) {
        this.message = title || '';
        this.node.classList.toggle('covered', Boolean(title));
        this.cover.replaceChildren(...title ? [
            el('p', {class: hint === undefined && !buttons.length ? 'busy' : ''}, title),
            hint ? el('p', {class: 'hint'}, hint) : '',
            buttons.length ? el('div', {class: 'row'}, ...buttons.map(([label, onclick]) => el('button', {class: 'button', onclick}, label))) : '',
        ].filter(Boolean) : []);
    }
}

/** The main lens, streamed by the camera. */
class StreamSource {
    constructor(screen, tile) {
        Object.assign(this, {screen, tile, turn: 0});
        this.player = el('camera-video');
        this.player.once = true; // trying again would start the recording over
        this.player.addEventListener('state', ev => this.changed(ev.detail.state, ev.detail.message));
        tile.use(this.player);
    }

    get video() { return this.player.video; }

    seek(at) {
        const {screen} = this;
        const clip = clipAt(screen.clips[0], at);
        this.halt();
        if (!clip) return screen.ended();
        this.tile.say('Loading');
        const turn = ++this.turn;
        // Moving along the timeline asks for one place after another, the last one counts.
        this.delay = setTimeout(async () => {
            this.name = `${screen.cam.did}-card${turn % 4}`;
            try {
                await engine.setStream(this.name, engine.cardSource(screen.cam, screen.account, clip, screen.speed));
            } catch (e) {
                if (turn === this.turn) this.changed('error', e.message);
                return;
            }
            if (turn === this.turn) this.player.start(this.name);
        }, 150);
    }

    halt() {
        this.turn++;
        clearTimeout(this.delay);
        this.tile.freeze(this.video);
        this.player.stop();
        this.clock = null;
    }

    changed(state, message) {
        const {screen, tile} = this;
        if (state === 'live') {
            tile.clear();
            this.player.muted = !screen.sound;
            this.look();
        } else if (state === 'stalled') {
            tile.say('Waiting for video');
        } else if (state === 'error') {
            this.halt();
            screen.failed(tile, message, () => screen.useFiles());
        }
    }

    /** Asks the engine which second is on screen. The player shows it a moment later. */
    async look() {
        const turn = this.turn;
        if (this.player.state !== 'live' && this.player.state !== 'stalled') return;
        const {state, position, error, ...about} = await engine.cardState(this.screen.cam, this.screen.account).catch(e => ({state: 'failed', error: e.message}));
        if (turn !== this.turn) return;
        if (state === 'playing') this.note(position, about);
        const {buffered, currentTime} = this.video;
        const behind = buffered.length ? Math.max(0, buffered.end(buffered.length - 1) - currentTime) : 0;
        if (state === 'ended' && behind < .3) {
            this.halt();
            this.screen.ended();
        } else if (state === 'failed' || state === 'closed') {
            this.changed('error', error || 'connection closed');
        } else if (position) {
            this.clock = {at: position - Math.min(behind, 5) * this.screen.speed, when: performance.now()};
        }
    }

    /** For the test report: how the camera takes the requests, and how fast it really sends. */
    note(position, about) {
        const {stream} = this.screen.notes, {speed} = this.screen, when = performance.now();
        Object.assign(stream, about, {first: this.player.stats.firstFrame});
        const {mark} = this;
        if (mark && mark.turn === this.turn) {
            const rate = (position - mark.position) / (when - mark.when) * 1000;
            if (when - mark.when > 3500) stream.rates[speed] = rate; // over a gap it says nothing
        } else this.mark = {turn: this.turn, position, when};
    }

    position() {
        if (!this.clock || this.player.state !== 'live') return null;
        return this.clock.at + Math.min(3, (performance.now() - this.clock.when) / 1000) * this.screen.speed;
    }

    setSound(on) { this.player.muted = !on; }
    stop() { this.halt(); }
}

/** Clips of one lens as files. */
class Clips {
    constructor(screen, lens) {
        Object.assign(this, {screen, lens, files: new Map()});
    }

    /** @returns {{blob?: Blob, url?: string, done: Promise, part: number, error?: string}} */
    load(start) {
        let file = this.files.get(start);
        if (file && !file.error) return file;
        const {cam, account} = this.screen;
        file = {part: 0, abort: new AbortController()};
        const {notes} = this.screen;
        file.done = (async () => {
            const began = performance.now();
            try {
                const res = await engine.cardClip(cam, account, this.lens, start, file.abort.signal);
                const size = Number(res.headers.get('X-Clip-Size'));
                const reader = res.body.getReader(), chunks = [];
                let got = 0;
                for (;;) {
                    const {done, value} = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    got += value.byteLength;
                    file.part = size ? Math.min(.99, got / size) : 0;
                    file.megabytes = got / 1e6;
                }
                file.blob = new Blob(chunks, {type: 'video/mp4'});
                file.url = URL.createObjectURL(file.blob);
                notes.files.push([got / 1e6, (performance.now() - began) / 1000]);
            } catch (e) {
                if (e.name !== 'AbortError') notes.error = e.message;
                file.error = e.message || 'closed';
                if (e.name === 'AbortError') this.files.delete(start);
            }
            return file;
        })();
        this.files.set(start, file);
        return file;
    }

    /** Lets go of everything that is not needed any more. */
    keep(...starts) {
        for (const [start, file] of this.files) {
            if (starts.includes(start) || file.saving) continue;
            this.files.delete(start);
            if (file.url) URL.revokeObjectURL(file.url);
            else file.abort.abort();
        }
    }
}

/** A lens that plays from files, by its own clock or in step with another lens. */
class FileSource {
    constructor(screen, tile, lens) {
        Object.assign(this, {screen, tile, lens});
        this.store = screen.stores[lens];
        this.video = el('video', {playsInline: true, muted: true, disablePictureInPicture: true});
        this.video.addEventListener('ended', () => this.leads && this.seek(this.start + this.seconds));
        this.video.addEventListener('error', () => this.video.src && this.fail('this browser cannot open the clip'));
        tile.use(this.video);
    }

    get clips() { return this.screen.clips[this.lens]; }

    seek(at) {
        this.leads = true;
        const clip = clipAt(this.clips, at);
        if (!clip) {
            this.halt();
            return this.screen.ended();
        }
        this.open(clip);
    }

    /** Keeps in step with the lens that leads. */
    follow(at, playing) {
        const {speed} = this.screen;
        if (!this.clips.length) return; // the message about that stays
        if (speed > 4) return this.pause('Not shown at 16 times the speed');
        const n = firstAfter(this.clips, at), clip = this.clips[n];
        if (!clip || clip[0] > at + 1) return this.pause('This lens recorded nothing here');

        if (clip[0] !== this.start) {
            // wait until the person has settled on a place
            if (this.next !== clip[0]) {
                this.next = clip[0];
                this.since = performance.now();
            }
            const goesOn = this.start && this.clips[n - 1]?.[0] === this.start;
            if (goesOn || this.store.files.has(clip[0]) || performance.now() - this.since > 500) {
                this.open({start: clip[0], seconds: clip[1], offset: Math.max(0, at - clip[0])});
            } else this.pause('Loading');
            return;
        }
        if (!this.ready) return;
        const wanted = at - this.start, off = this.video.currentTime - wanted;
        if (Math.abs(off) > 1.5 && wanted < this.video.duration) this.video.currentTime = wanted;
        this.video.playbackRate = speed;
        if (playing && this.video.paused && !this.video.ended) this.video.play().catch(() => {});
        if (!playing && !this.video.paused) this.video.pause();
        if (at - this.start > 5 && this.clips[n + 1]) this.store.load(this.clips[n + 1][0]);
    }

    async open({start, seconds, offset}) {
        const {screen, tile, store, video} = this;
        const n = firstAfter(this.clips, start), after = this.clips[n + 1]?.[0];
        if (start === this.start && this.ready) {
            video.currentTime = offset;
            this.go();
            return;
        }
        tile.freeze(video);
        video.pause();
        this.start = this.next = start;
        this.seconds = seconds;
        this.ready = false;
        store.keep(start, after);

        const file = store.load(start);
        const show = () => tile.say(file.part ? `Loading ${Math.round(file.part * 100)}%` : file.megabytes ? `Loading ${file.megabytes.toFixed(1)} MB` : 'Loading');
        if (!file.url) show();
        const showing = setInterval(show, 300);
        await file.done;
        clearInterval(showing);
        if (this.start !== start || this.stopped) return;
        if (file.error) return this.fail(file.error);

        video.src = file.url;
        video.currentTime = offset;
        video.addEventListener('loadeddata', () => {
            if (this.start !== start || this.stopped) return;
            this.ready = true;
            tile.clear();
            this.go();
            if (this.leads && after) store.load(after); // so that it goes on without a pause
        }, {once: true});
    }

    go() {
        this.video.playbackRate = this.screen.speed;
        this.video.muted = !(this.leads && this.screen.sound);
        if (this.screen.playing) this.video.play().catch(() => {});
        else this.video.pause();
    }

    fail(message) {
        this.ready = false;
        if (this.leads) return this.screen.failed(this.tile, message);
        const {title, hint} = explain(message);
        this.tile.say(title, hint, ['Try again', () => { this.start = this.next = 0; }]);
    }

    pause(message) {
        if (!this.video.paused) this.video.pause();
        if (this.tile.message !== message) message === 'Loading' ? this.tile.say(message) : this.tile.say(message, '');
        this.start = 0;
        this.ready = false;
    }

    position() {
        return this.ready && !this.video.seeking ? this.start + this.video.currentTime : null;
    }

    look() {}
    setSound(on) { this.video.muted = !on; }
    halt() {
        this.tile.freeze(this.video);
        this.video.pause();
        this.start = 0;
        this.ready = false;
    }
    stop() {
        this.stopped = true;
        this.halt();
        this.video.removeAttribute('src');
    }
}

/** The whole screen. */
export class Playback {
    constructor(cam, info, index, host) {
        Object.assign(this, {cam, info, host, account: host.account});
        this.clips = info.lenses.map(() => []);
        this.stores = info.lenses.map((_, lens) => new Clips(this, lens));
        this.mode = this.dual ? 'both' : 0;
        this.at = 0;
        this.speed = 1;
        this.playing = true;
        this.sound = false;
        this.notes = {stream: {rates: {}}, files: [], error: ''};
        this.build();
        this.load();
    }

    get dual() { return this.info.lenses.length > 1; }
    get title() { return this.cam.name; }

    build() {
        const tool = (name, label, onclick) => el('button', {class: 'tool', title: label, 'aria-label': label, onclick}, icon(name));
        const choice = (label, options, onpick) => {
            const group = el('div', {class: 'choice', role: 'group', 'aria-label': label}, ...options.map(([value, text, title]) => {
                const button = el('button', {onclick: () => onpick(value), title}, text);
                button.dataset.value = value;
                return button;
            }));
            group.pick = value => { for (const b of group.children) b.setAttribute('aria-pressed', b.dataset.value === String(value)); };
            return group;
        };

        this.tiles = this.info.lenses.map(lens => new Tile(lens.label));
        this.stage = el('div', {class: 'stage'}, ...this.tiles.map(t => t.node));

        this.lensChoice = this.dual && choice('Lenses', [['both', 'Both'], ...this.info.lenses.map((lens, i) => [i, lens.label])], mode => this.setMode(mode));
        this.speeds = choice('Speed', SPEEDS.map(s => [s, `×${s}`, s === 1 ? 'Normal speed' : `${s} times as fast, without sound`]), speed => this.setSpeed(speed));

        this.playButton = tool('pause', 'Pause (Space)', () => this.toggle());
        this.soundButton = tool('mute', 'Turn sound on (M)', () => this.setSound(!this.sound));
        this.recordButton = tool('record', 'Record (R)', () => this.record());
        this.saveButton = tool('save', 'Save this clip as the camera stored it', () => this.saveClip());
        this.dayButton = el('button', {class: 'button day', 'aria-haspopup': 'dialog', title: 'Pick a day', onclick: () => this.openCalendar()});
        this.clock = el('strong', {class: 'time', role: 'timer', 'aria-live': 'off'}, '--:--:--');
        this.span = el('span', {class: 'span'});

        this.timeline = new Timeline({onseek: at => this.seek(at), onspan: span => this.span.textContent = spanName(span)});
        this.calendar = el('div', {class: 'calendar', popover: 'auto', role: 'dialog', 'aria-label': 'Pick a day'});

        this.node = el('section', {id: 'playback', 'aria-label': `Recordings of ${this.cam.name}`, tabindex: '-1'},
            el('header', {},
                el('button', {class: 'button back', title: 'Back to the live views (Esc)', onclick: () => this.host.closePlayback()}, icon('left'), 'Live'),
                el('h2', {}, this.cam.name),
                this.lensChoice),
            this.stage,
            el('div', {class: 'transport'},
                el('div', {class: 'when'}, this.dayButton, this.clock, this.calendar),
                el('div', {class: 'moves'},
                    tool('previous', 'Previous movement', () => this.toEvent(-1)), this.playButton,
                    tool('next', 'Next movement', () => this.toEvent(1)), this.speeds),
                el('div', {class: 'extras'}, this.soundButton,
                    tool('photo', 'Save a photo (S)', () => this.photo()), this.recordButton, this.saveButton),
                el('div', {class: 'zoom'},
                    tool('zoomout', 'Show a longer time', () => this.timeline.zoom(1)), this.span,
                    tool('zoomin', 'Show a shorter time', () => this.timeline.zoom(-1)))),
            this.timeline.node);
        // After a click with the mouse, Space must pause again and not press that button once more.
        this.node.addEventListener('click', ev => ev.detail && ev.target.closest('button') && !ev.target.closest('.calendar') &&
            this.node.isConnected && !this.calendar.matches(':popover-open') && this.node.focus({preventScroll: true}));

        this.recorder = new Recorder({node: this.tiles[0].node, button: this.recordButton, clock: this.tiles[0].clock, toast: this.host.toast.bind(this.host)});
        this.speeds.pick(1);
        this.timeline.host.onspan(this.timeline.span);
        this.showMode();
    }

    // --- the list of clips ---

    async load() {
        this.controls(false);
        this.tiles.forEach(tile => tile.say('Opening the SD card'));
        try {
            this.setClips(0, await engine.card(this.cam, this.account, 0));
        } catch (e) {
            if (this.closed) return;
            this.notes.error = e.message;
            if (e.status === 401) return this.host.signInEnded();
            const {title, hint} = explain(e.message);
            this.tiles.forEach((tile, i) => tile.say(title, i ? '' : hint, ...i ? [] : [['Try again', () => this.load()]]));
            return;
        }
        if (this.closed) return;
        if (!this.clips[0].length) {
            this.tiles.forEach(tile => tile.say('The SD card is empty', ''));
            return;
        }

        this.controls(true);
        const [start, seconds] = this.clips[0].at(-1);
        const at = Math.max(this.clips[0][0][0], start + seconds - 300);
        this.timeline.show(at - 2.4 * 3600, 3 * 3600);
        this.useSources();
        this.seek(at);
        this.ticking = setInterval(() => this.tick(), 250);
        this.looking = setInterval(() => this.leader?.look(), 1000);
        this.refreshing = setInterval(() => this.refresh(), REFRESH);
        if (this.dual) this.loadSecond();
    }

    async loadSecond() {
        this.tiles[1].say('Looking for the recordings of this lens');
        try {
            this.setClips(1, await engine.card(this.cam, this.account, 1));
            this.secondError = '';
        } catch (e) {
            this.secondError = e.message;
        }
        if (this.closed) return;
        this.showSecond();
        if (this.mode === 1 && this.clips[1].length) this.seek(this.at);
    }

    showSecond() {
        if (!this.dual || this.clips[1].length) return;
        if (this.secondError) {
            const {title, hint} = explain(this.secondError);
            this.tiles[1].say(/SD card/.test(this.secondError) ? 'No recordings found for this lens' : title,
                /SD card/.test(this.secondError) ? 'The camera gave no answer about a second list.' : hint, ['Try again', () => this.loadSecond()]);
        }
    }

    setClips(lens, {clips, channel, protocol}) {
        this.clips[lens] = clips;
        this.found ||= {};
        this.found[lens] = {channel, protocol};
        this.timeline.setRows(this.info.lenses.map(({label}, i) => ({name: label, clips: this.clips[i]})));
    }

    async refresh() {
        for (const lens of this.clips.keys()) {
            if (this.closed || !this.clips[lens].length) continue;
            await engine.card(this.cam, this.account, lens).then(res => res.clips.length && this.setClips(lens, res)).catch(() => {});
        }
    }

    // --- which lens plays how ---

    useSources() {
        this.leader?.stop();
        this.follower?.stop();
        this.follower = null;
        const lens = this.mode === 1 ? 1 : 0;
        this.leader = lens || this.asFiles ? new FileSource(this, this.tiles[lens], lens) : new StreamSource(this, this.tiles[0]);
        if (this.mode === 'both') this.follower = new FileSource(this, this.tiles[1], 1);
        this.recordButton.disabled = this.leader instanceof FileSource;
        this.showSecond();
    }

    /** For a camera that does not stream its recordings. */
    useFiles() {
        this.asFiles = true;
        if (this.speed > 4) this.showSpeed(4);
        this.useSources();
        this.seek(this.at);
    }

    setMode(mode) {
        if (mode === this.mode) return;
        this.recorder.stop();
        this.mode = mode;
        this.showMode();
        if (!this.leader) return;
        if (mode === 1 && this.speed > 4) this.showSpeed(4);
        this.useSources();
        this.seek(this.at);
    }

    showMode() {
        this.lensChoice && this.lensChoice.pick(this.mode);
        this.tiles.forEach((tile, i) => tile.node.hidden = this.mode !== 'both' && this.mode !== i);
        this.stage.classList.toggle('pair', this.mode === 'both');
    }

    controls(on) {
        for (const button of this.node.querySelectorAll('.transport button')) button.disabled = !on;
    }

    // --- moving in time ---

    seek(at) {
        if (!this.leader) return;
        this.recorder.stop();
        const clips = this.clips[this.mode === 1 ? 1 : 0];
        if (!clips.length) return this.showSecond();
        const clip = clipAt(clips, at);
        this.at = clip ? Math.max(at, clip.start) : clips.at(-1)[0] + clips.at(-1)[1];
        this.setPlaying(true);
        this.leader.seek(this.at);
        this.tick();
    }

    toggle() {
        if (!this.leader) return;
        if (!this.playing) return this.seek(this.at); // the camera cannot wait, so it starts again here
        this.recorder.stop();
        this.setPlaying(false);
        if (this.leader instanceof FileSource) this.leader.video.pause();
        else this.leader.halt();
        if (!this.leader.tile.still.hidden) this.leader.tile.say();
    }

    setPlaying(playing) {
        this.playing = playing;
        const label = playing ? 'Pause (Space)' : 'Play (Space)';
        this.playButton.replaceChildren(icon(playing ? 'pause' : 'play'));
        this.playButton.title = label;
        this.playButton.setAttribute('aria-label', label);
    }

    setSpeed(speed) {
        if (speed === this.speed) return;
        if (speed > 4 && this.leader instanceof FileSource) return this.host.toast('Clips that come as files play at most 4 times as fast');
        this.showSpeed(speed);
        if (!this.leader || !this.playing) return;
        if (this.leader instanceof FileSource) this.leader.go();
        else this.seek(this.at);
    }

    showSpeed(speed) {
        this.speed = speed;
        this.speeds.pick(speed);
        this.soundButton.disabled = speed > 1;
    }

    toEvent(direction) {
        const clips = this.clips[this.mode === 1 ? 1 : 0];
        let n = firstAfter(clips, this.at);
        // an event often lasts several clips: go to the first one of the next group
        const event = i => clips[i]?.[2];
        const begins = i => event(i) && !(event(i - 1) && clips[i][0] - clips[i - 1][0] - clips[i - 1][1] < 5);
        if (direction < 0 && clips[n] && begins(n) && this.at - clips[n][0] > 5) return this.seek(clips[n][0]);
        for (n += direction; n >= 0 && n < clips.length; n += direction) if (begins(n)) return this.seek(clips[n][0]);
        this.host.toast(direction > 0 ? 'No later movement on the card' : 'No earlier movement on the card');
    }

    tick() {
        const at = this.playing ? this.leader.position() : null;
        if (at) this.at = at;
        this.timeline.setAt(this.at);
        this.clock.textContent = time(this.at);
        this.dayButton.textContent = day(this.at);
        this.follower?.follow(this.at, this.playing && at !== null);
    }

    ended() {
        this.setPlaying(false);
        const tile = this.leader.tile;
        tile.say('This is the newest recording', 'The camera adds a new clip about every minute.',
            ['Live views', () => this.host.closePlayback()], ['Look for new clips', async () => { await this.refresh(); this.seek(this.at); }]);
    }

    failed(tile, message, instead) {
        this.notes.error = message;
        this.setPlaying(false);
        if (/sign-in has ended/.test(message)) return this.host.signInEnded();
        const {title, hint} = explain(message);
        const buttons = [['Try again', () => this.seek(this.at)]];
        // Asking for a clip as a file is another request, and it can work where streaming does not.
        if (instead) buttons.push(['Load it as a file', instead]);
        tile.say(title, hint, ...buttons);
    }

    // --- sound, photo, recording, clips ---

    setSound(on) {
        this.sound = on;
        this.leader?.setSound(on);
        const label = on ? 'Turn sound off (M)' : 'Turn sound on (M)';
        this.soundButton.replaceChildren(icon(on ? 'sound' : 'mute'));
        this.soundButton.title = label;
        this.soundButton.setAttribute('aria-label', label);
        this.soundButton.setAttribute('aria-pressed', on);
    }

    name(lens, at, extension) {
        const label = this.info.lenses[lens].label;
        return fileName(label ? `${this.cam.name}, ${label}` : this.cam.name, new Date(at * 1000), extension);
    }

    async photo() {
        const toast = text => this.host.toast(text);
        const sources = [this.leader, this.follower].filter(s => s?.video?.videoWidth && (s === this.leader || s.ready));
        if (!sources.length) return toast('There is no picture to save yet');
        for (const source of sources) await savePhoto(source.video, this.name(source.lens || 0, this.at, 'png'), toast);
        if (sources.length > 1) toast('Photos of both lenses saved to Downloads');
    }

    record() {
        if (this.recorder.running) this.recorder.stop();
        else if (this.playing && this.leader?.position()) this.recorder.start(this.leader.name, this.name(0, this.at, 'mp4'));
        else this.host.toast('Recording needs a picture that plays');
    }

    async saveClip() {
        const lenses = this.mode === 'both' ? [0, 1] : [this.mode];
        this.saveButton.disabled = true;
        const saved = [];
        for (const lens of lenses) {
            const n = firstAfter(this.clips[lens], this.at), clip = this.clips[lens][n];
            if (!clip || clip[0] > this.at + 1) continue;
            const file = this.stores[lens].load(clip[0]);
            file.saving = true;
            const showing = setInterval(() => this.host.toast(`Saving the clip from ${time(clip[0], false)}: ${file.part ? Math.round(file.part * 100) + '%' : (file.megabytes || 0).toFixed(1) + ' MB'}`), 500);
            await file.done;
            clearInterval(showing);
            file.saving = false;
            if (file.error) {
                this.host.toast(`Could not save the clip: ${explain(file.error).title}`);
                continue;
            }
            const name = this.name(lens, clip[0], 'mp4');
            download(file.blob, name);
            saved.push(name);
        }
        this.saveButton.disabled = false;
        if (saved.length) this.host.toast(`Saved to Downloads: ${saved.join(' and ')}`);
        else if (!this.closed) this.host.toast('There is no clip at this time');
    }

    // --- days ---

    openCalendar(month = midnight(this.at)) {
        const days = new Map(); // midnight -> has movement
        for (const [start, , event] of this.clips[this.mode === 1 ? 1 : 0]) {
            const key = midnight(start);
            days.set(key, days.get(key) || Boolean(event));
        }
        const shown = new Date(month * 1000);
        const first = new Date(shown.getFullYear(), shown.getMonth(), 1);
        const last = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate();
        const has = (y, m) => [...days.keys()].some(at => { const d = new Date(at * 1000); return d.getFullYear() === y && d.getMonth() === m; });
        const turn = (offset, name, label) => {
            const other = new Date(first.getFullYear(), first.getMonth() + offset, 1);
            return el('button', {class: 'tool', 'aria-label': label, disabled: !has(other.getFullYear(), other.getMonth()), onclick: () => this.openCalendar(other / 1000)}, icon(name));
        };
        const today = midnight(now()), current = midnight(this.at);

        this.calendar.replaceChildren(
            el('header', {}, turn(-1, 'left', 'Month before'),
                el('strong', {}, first.toLocaleDateString('en-GB', {month: 'long', year: 'numeric'})), turn(1, 'right', 'Month after')),
            el('div', {class: 'days'},
                ...['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(name => el('span', {}, name)),
                ...Array.from({length: last}, (_, i) => {
                    const date = new Date(first.getFullYear(), first.getMonth(), i + 1), at = date / 1000;
                    const button = el('button', {
                        disabled: !days.has(at),
                        class: [days.get(at) ? 'movement' : '', at === today ? 'today' : ''].join(' ').trim(),
                        'aria-label': `${day(at)}${!days.has(at) ? ', nothing recorded' : days.get(at) ? ', with movement' : ''}`,
                        onclick: () => this.toDay(at),
                    }, String(i + 1));
                    if (at === current) button.setAttribute('aria-current', 'date');
                    if (!i) button.style.gridColumnStart = (first.getDay() + 6) % 7 + 1;
                    return button;
                })),
            el('p', {class: 'hint'}, 'A dot marks days with movement.'));
        if (!this.calendar.matches(':popover-open')) this.calendar.showPopover();
        const button = this.dayButton.getBoundingClientRect();
        this.calendar.style.left = `${Math.max(8, Math.min(button.left, innerWidth - this.calendar.offsetWidth - 8))}px`;
        this.calendar.style.top = `${Math.max(8, button.top - this.calendar.offsetHeight - 8)}px`;
        (this.calendar.querySelector('[aria-current]') || this.calendar.querySelector('.days button:enabled'))?.focus();
    }

    toDay(at) {
        this.calendar.hidePopover();
        const clips = this.clips[this.mode === 1 ? 1 : 0];
        this.timeline.show(at, DAY);
        this.seek(clips[clips.findIndex(c => midnight(c[0]) === at)][0]);
    }

    // --- the rest ---

    /** Lines for the test report, nothing if there is nothing to tell. */
    facts() {
        const {stream, files, error} = this.notes, lines = [];
        this.clips.forEach((clips, i) => {
            const about = this.found?.[i];
            if (!about) return this.secondError && i && lines.push(`lens 2     ${this.secondError}`);
            const days = clips.length ? (clips.at(-1)[0] - clips[0][0]) / DAY : 0;
            const moved = clips.filter(c => c[2]).length, lengths = clips.map(c => c[1]);
            let line = `lens ${i + 1}     ${clips.length} clips on channel ${about.channel}, ${days.toFixed(1)} days, ${moved} with movement, ${Math.min(...lengths.slice(-500))} to ${Math.max(...lengths.slice(-500))} s long`;
            if (i) {
                const starts = new Set(this.clips[0].map(c => c[0]));
                line += `, ${clips.filter(c => starts.has(c[0])).length} start with lens 1`;
            }
            lines.push(line);
        });
        if (stream.request) {
            const rates = Object.entries(stream.rates).map(([speed, rate]) => `×${speed} ran at ${rate.toFixed(1)}`);
            lines.push(`stream     ${this.found[0].protocol}, request ${stream.request}, clock ${stream.clock ? 'in the pictures' : 'counted'}, first picture ${(stream.first / 1000).toFixed(1)} s${rates.length ? ', ' + rates.join(', ') : ''}`);
        }
        if (files.length) {
            const [size, seconds] = files.reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
            lines.push(`files      ${files.length} loaded, ${size.toFixed(1)} MB in ${seconds.toFixed(1)} s`);
        }
        if (error) lines.push(`last error ${error}`);
        return lines.length ? lines : null;
    }

    onKey(ev) {
        if (ev.key === 'Escape') {
            this.host.closePlayback();
            return true;
        }
        if (ev.key === ' ' && ev.target.closest('button')) return false; // Space presses the button
        const action = {
            ' ': () => this.toggle(), arrowleft: () => this.seek(this.at - 10), arrowright: () => this.seek(this.at + 10),
            m: () => this.speed === 1 && this.setSound(!this.sound), s: () => this.photo(), r: () => this.record(),
            '+': () => this.timeline.zoom(-1), '-': () => this.timeline.zoom(1),
        }[ev.key.toLowerCase()];
        if (action && this.leader) action();
        return Boolean(action);
    }

    async close() {
        this.closed = true;
        for (const timer of [this.ticking, this.looking, this.refreshing]) clearInterval(timer);
        this.recorder.stop();
        this.leader?.stop();
        this.follower?.stop();
        this.stores.forEach(store => store.keep());
        this.node.remove();
        await engine.closeCard(this.cam, this.account).catch(() => {});
    }
}
