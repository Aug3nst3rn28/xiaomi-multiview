import {VideoRTC} from './vendor/video-rtc.js';

/**
 * go2rtc's player plus what a camera wall needs: a readable state, errors that
 * lead to a retry, and numbers for the test report.
 *
 * Fires `state` with detail {state: 'connecting'|'live'|'stalled'|'error', message}.
 */
class CameraVideo extends VideoRTC {
    constructor() {
        super();
        this.mode = 'mse';
        this.media = 'video,audio';
        this.background = true; // hidden tiles keep playing, stop() ends the session
        this.visibilityCheck = false;
        this.RECONNECT_TIMEOUT = 3000;

        this.state = '';
        this.stats = {bytes: 0, connects: 0, firstFrame: 0, errors: 0, lastError: ''};
        this.failures = 0;
        this.lastData = 0;
        this.kbps = 0;
        this.stopped = true;
        this.once = false; // no second try after an error or a closed connection
    }

    start(name) {
        this.stopped = false;
        this.failures = 0;
        this.src = '/api/ws?src=' + encodeURIComponent(name);
        this.watch ||= setInterval(() => this.check(), 1000);
    }

    stop() {
        this.stopped = true;
        clearInterval(this.watch);
        this.watch = 0;
        clearTimeout(this.reconnectTID);
        this.reconnectTID = 0;
        this.wsURL = '';
        if (this.video) this.ondisconnect();
        this.kbps = 0;
        this.state = '';
    }

    set muted(value) {
        if (this.video) this.video.muted = value;
    }

    setState(state, message = '') {
        if (this.state === state && !message) return;
        this.state = state;
        this.dispatchEvent(new CustomEvent('state', {detail: {state, message}}));
    }

    oninit() {
        super.oninit();
        this.video.controls = false;
        this.video.muted = true;
        this.video.disablePictureInPicture = true;
        this.video.addEventListener('loadeddata', () => {
            this.stats.firstFrame ||= Math.round(performance.now() - this.openedAt);
            this.failures = 0;
            this.setState('live');
        });
        this.video.addEventListener('resize', () => this.dispatchEvent(new CustomEvent('size')));
    }

    onconnect() {
        const started = !this.stopped && super.onconnect();
        if (started) {
            this.openedAt = performance.now();
            this.lastData = 0;
            if (this.state !== 'error') this.setState('connecting');
        }
        return started;
    }

    onopen() {
        const modes = super.onopen();
        this.stats.connects++;

        const ws = this.ws;
        ws.addEventListener('message', ev => {
            if (typeof ev.data === 'string') return;
            this.stats.bytes += ev.data.byteLength;
            this.lastData = performance.now();
            if (this.state === 'stalled') this.setState('live');
        });
        this.onmessage.wall = msg => {
            if (msg.type === 'error' && this.ws === ws) this.fail(msg.value);
        };
        return modes;
    }

    onclose() {
        if (this.once && !this.stopped) {
            // Whoever set `once` decides what to do next.
            const failed = this.state === 'error';
            this.stop();
            if (!failed) this.setState('error', 'connection closed');
            return false;
        }
        const opened = this.wsState === WebSocket.OPEN;
        const retrying = super.onclose();
        if (retrying && this.state !== 'error') {
            // a socket that never opened means there is no engine to talk to
            this.setState(opened ? 'connecting' : 'error', opened ? '' : 'engine stopped');
        }
        return retrying;
    }

    // The engine reports an error and keeps the socket open, so the retry is ours.
    // Each try asks Xiaomi's cloud for new keys: wait longer every time.
    fail(message) {
        this.stats.errors++;
        this.stats.lastError = message;
        this.failures++;
        this.RECONNECT_TIMEOUT = Math.min(3000 * 2 ** (this.failures - 1), 60000);
        this.setState('error', message);
        if (this.ws) this.ws.close();
    }

    check() {
        const bytes = this.stats.bytes;
        this.kbps = Math.round((this.kbps * 2 + (bytes - (this.seenBytes || 0)) * 8 / 1000) / 3);
        this.seenBytes = bytes;

        if (!this.lastData || this.state === 'error') return;
        const silence = performance.now() - this.lastData;
        if (silence > 30000 && this.ws) {
            this.lastData = 0;
            this.ws.close(); // start over
        } else if (silence > 5000 && this.state === 'live') {
            this.setState('stalled');
        }
    }
}

customElements.define('camera-video', CameraVideo);

export const canPlayH265 = () =>
    'MediaSource' in window && MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L153.B0"');
