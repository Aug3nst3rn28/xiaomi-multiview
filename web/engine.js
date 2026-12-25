// Every call to the camera engine goes through here.

export class EngineError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

async function call(path, query, options = {}) {
    const url = (path ? 'api/' + path : 'api') + (query ? '?' + new URLSearchParams(query) : '');
    let res;
    try {
        res = await fetch(url, {cache: 'no-store', ...options});
    } catch (e) {
        if (e.name === 'AbortError') throw e;
        throw new EngineError(0, 'The camera engine is not running. Start Multiview again, then reload this page.');
    }
    if (!res.ok) {
        const text = (await res.text()).trim();
        throw new EngineError(res.status, text || res.statusText);
    }
    return res;
}

const json = async (...args) => (await call(...args)).json();

const cardQuery = (cam, account, lens) => ({
    id: account, region: cam.region, did: cam.did, model: cam.model, ip: cam.ip || '', ...(lens ? {lens: lens + 1} : {}),
});

export const engine = {
    info: () => json(''),
    accounts: async () => await json('xiaomi') || [],

    /**
     * One step of signing in. Returns null when signed in, or what Xiaomi asks for next.
     * @param {Object} fields {username, password} or {captcha} or {verify}
     */
    async signIn(fields) {
        try {
            await call('xiaomi', null, {method: 'POST', body: new URLSearchParams(fields)});
            return null;
        } catch (e) {
            if (e.status !== 401) throw e;
            const next = JSON.parse(e.message);
            if (next.captcha) return {step: 'captcha', image: 'data:image/jpeg;base64,' + next.captcha};
            return {step: 'verify', target: next.verify_phone || next.verify_email};
        }
    },
    /** Signing in on Xiaomi's own page: {id, image, url, seconds}. */
    startQR: () => json('xiaomi', null, {method: 'POST', body: new URLSearchParams({qr: 'start'})}),
    /** Answers when the person has confirmed, or after 20 seconds. False: still waiting. */
    waitQR: async (id, signal) =>
        (await json('xiaomi', null, {method: 'POST', body: new URLSearchParams({qr: id}), signal})).state === 'done',
    signOut: id => call('xiaomi/logout', {id}, {method: 'POST'}),

    cameras: (id, region) => json('xiaomi/cameras', {id, region}),

    async props(cam, account, names) {
        const query = new URLSearchParams({id: account, region: cam.region, did: cam.did});
        for (const name of names) query.append('prop', name);
        return json('xiaomi/prop', query);
    },
    setProp: (cam, account, prop, value) =>
        call('xiaomi/prop', {id: account, region: cam.region, did: cam.did, prop, value}, {method: 'POST'}),

    lenses: (cam, account) =>
        json('xiaomi/lenses', {id: account, region: cam.region, did: cam.did, model: cam.model, ip: cam.ip || ''}),

    // --- recordings on the SD card ---

    /** {channel, clips: [[start, seconds, event], ...]} of one lens. */
    card: (cam, account, lens) => json('xiaomi/card', cardQuery(cam, account, lens)),
    cardState: (cam, account) => json('xiaomi/card/state', {id: account, did: cam.did}),
    cardClip: (cam, account, lens, start, signal) => call('xiaomi/card/clip', {...cardQuery(cam, account, lens), start}, {signal}),
    closeCard: (cam, account) => call('xiaomi/card/close', {id: account, did: cam.did}, {method: 'POST'}),
    /** A stream that plays from one moment on. */
    cardSource: (cam, account, clip, speed) => `xiaomi-card://${account}:${cam.region}@${cam.ip || '0.0.0.0'}?` +
        new URLSearchParams({did: cam.did, model: cam.model, start: clip.start, offset: clip.offset, speed}),

    setStream: (name, src) => call('streams', {name, src}, {method: 'PATCH'}),
    stream: name => json('streams', {src: name}),
    /** {close: 'ask' | 'background' | 'quit', theme: 'dark' | 'light' | 'system'}: choices the app keeps. */
    appChoices: () => json('multiview'),
    setAppChoice: choice => call('multiview', choice, {method: 'POST'}),

    motor: (src, operation) => call('xiaomi/motor', {src, operation}, {method: 'POST'}),
    // With a duration (seconds) the engine never sends a browser it does not know to HLS instead.
    recording: (src, signal) => call('stream.mp4', {src, mp4: 'all', duration: 86400}, {signal}),
};
