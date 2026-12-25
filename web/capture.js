import {engine} from './engine.js';
import {el, icon} from './icons.js';

/** "2026-12-25 14-03-22", fit for a file name. */
export function stamp(date = new Date()) {
    const two = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
}

export const fileName = (title, date, extension) => `${title.replace(/[\\/:*?"<>|,]/g, '')} ${stamp(date)}.${extension}`;

export function download(blob, name) {
    const url = URL.createObjectURL(blob);
    el('a', {href: url, download: name}).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function savePhoto(video, name, toast) {
    if (!video?.videoWidth) return toast('There is no picture to save yet');
    const canvas = el('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
    download(blob, name);
    toast(`Photo saved to Downloads: ${name}`);
}

/** Records one stream to an MP4. The engine copies the camera's own video, nothing is re-encoded. */
export class Recorder {
    /** @param {{node: Element, button: Element, clock: Element, toast: (text: string) => void}} tile */
    constructor(tile) {
        this.tile = tile;
        this.running = null;
        this.show(false);
    }

    async start(streamName, name) {
        const {toast} = this.tile;
        let file = null;
        if ('showSaveFilePicker' in window) {
            try {
                const handle = await showSaveFilePicker({
                    suggestedName: name, startIn: 'videos',
                    types: [{description: 'MP4 video', accept: {'video/mp4': ['.mp4']}}],
                });
                file = await handle.createWritable();
            } catch (e) {
                if (e.name === 'AbortError') return; // closed the dialog
            }
        }

        const run = this.running = {abort: new AbortController(), started: Date.now()};
        this.show(true);

        const chunks = [];
        let size = 0, problem = '';
        try {
            const res = await engine.recording(streamName, run.abort.signal);
            const reader = res.body.getReader();
            for (;;) {
                const {done, value} = await reader.read();
                if (done) break;
                size += value.byteLength;
                if (file) await file.write(value);
                else chunks.push(value);
            }
            problem = 'the camera stopped sending video';
        } catch (e) {
            if (e.name !== 'AbortError') problem = e.message;
        }

        if (file) await file.close();
        else if (size) download(new Blob(chunks, {type: 'video/mp4'}), name);
        if (this.running === run) {
            this.running = null;
            this.show(false);
        }
        toast(problem ? `Recording ended: ${problem}` : `Recording saved: ${name}`);
    }

    stop() {
        this.running?.abort.abort();
    }

    show(on) {
        const {node, button, clock} = this.tile;
        node.classList.toggle('recording', on);
        const label = on ? 'Stop recording (R)' : 'Record (R)';
        button.replaceChildren(icon(on ? 'stop' : 'record'));
        button.title = label;
        button.setAttribute('aria-label', label);
        clock.hidden = !on;
        clearInterval(this.ticking);
        if (!on) return;
        const {started} = this.running;
        const tick = () => {
            const s = Math.floor((Date.now() - started) / 1000);
            clock.textContent = `REC ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        };
        tick();
        this.ticking = setInterval(tick, 1000);
    }
}
