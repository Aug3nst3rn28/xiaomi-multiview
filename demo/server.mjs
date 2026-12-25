// Demo mode: the real engine and the real interface with a pretend Xiaomi account.
// Nothing here talks to Xiaomi or to a camera. Needs Node.js, no packages.
//
//   node demo/server.mjs [--port 1985] [--engine path] [--media dir] [--codec h265] [--sign-in]

import {spawn} from 'node:child_process';
import {createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import http from 'node:http';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const {values: args} = parseArgs({options: {
    port: {type: 'string', default: '1985'},
    engine: {type: 'string', default: path.join(root, 'engine', process.platform === 'win32' ? 'multiview-engine.exe' : 'multiview-engine')},
    media: {type: 'string', default: path.join(root, 'demo', 'media')},
    codec: {type: 'string', default: 'h265'},
    'sign-in': {type: 'boolean', default: false},
}});
const port = Number(args.port), enginePort = port + 1;
const here = `http://127.0.0.1:${port}`;

// --- pretend account ---

const cameras = [
    {did: '101', name: 'Living room', model: 'chuangmi.camera.039a04', ip: '192.168.0.11', online: true, shared: false, home: 'Home', room: 'Living room', local: false},
    {did: '102', name: 'Front gate', model: 'chuangmi.camera.072ae2', ip: '192.168.0.12', online: true, shared: false, home: 'Home', room: 'Outside', local: false},
    {did: '103', name: 'Study', model: 'chuangmi.camera.046c04', ip: '192.168.0.13', online: true, shared: false, home: 'Home', room: 'Study', local: true},
    {did: '104', name: 'Kampung house', model: 'chuangmi.camera.077ac1', ip: '192.168.31.20', online: false, shared: true, home: 'Kampung', room: 'Porch', local: false},
];
const routes = {'101': 'cs2+p2p', '102': 'cs2+relay'}; // how the engine would say it reached them
const feeds = {'101': ['living'], '102': ['gate-ptz', 'gate-fixed'], '103': ['living']};
const props = {'101': {'2.1': true}, '102': {'2.1': true, '23.1': true, '23.2': true}, '103': {'2.1': false}};
let signedIn = !args['sign-in'], step = 0;

const read = req => new Promise(done => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => done(body));
});

async function xiaomi(req, res, url) {
    const q = url.searchParams;
    const json = (data, status = 200) => {
        res.writeHead(status, {'Content-Type': 'application/json'});
        res.end(JSON.stringify(data));
    };
    const fail = (status, text) => { res.writeHead(status); res.end(text); };

    switch (url.pathname) {
        case '/api/xiaomi': {
            if (req.method === 'GET') return json(signedIn ? ['demo'] : []);
            const form = new URLSearchParams(await read(req));
            if (form.get('qr') === 'start') return json({id: 'demo', seconds: 300, url: `${here}/pretend-xiaomi`, image: 'data:image/svg+xml,' + encodeURIComponent(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><text x="45" y="13" text-anchor="middle" font-size="9">Demo mode:</text><text x="45" y="24" text-anchor="middle" font-size="9">use the button</text></svg>')});
            if (form.get('qr')) {
                for (let i = 0; i < 40 && !signedIn; i++) await new Promise(done => setTimeout(done, 500));
                return json({state: signedIn ? 'done' : 'waiting'});
            }
            if (form.get('password') === 'extra') return fail(500, 'xiaomi: unsupported verify flag: 0');
            if (form.get('password') === 'wrong') return fail(500, 'xiaomi: {"code":70016,"desc":"login failed"}');
            if (step++ === 0) return json({captcha: readFileSync(path.join(root, 'demo', 'captcha.jpg')).toString('base64')}, 401);
            if (step === 2) return json({verify_phone: '+60******12'}, 401);
            signedIn = true;
            return json(null);
        }
        case '/api/xiaomi/logout':
            signedIn = false;
            step = 0;
            return json(null);
        case '/api/xiaomi/cameras':
            return json({cameras: q.get('region') === 'sg' ? cameras : []});
        case '/api/xiaomi/prop': {
            const own = props[q.get('did')];
            if (!own) return fail(500, 'xiaomi: device offline');
            if (req.method === 'POST') {
                own[q.get('prop')] = JSON.parse(q.get('value'));
                return json({[q.get('prop')]: own[q.get('prop')]});
            }
            return json(Object.fromEntries(q.getAll('prop').filter(p => p in own).map(p => [p, own[p]])));
        }
        case '/api/xiaomi/motor':
            console.log(`motor: ${q.get('src')} ${['', 'left', 'right', 'up', 'down'][q.get('operation')]}`);
            return fail(200, '');
        case '/api/xiaomi/lenses':
            await new Promise(done => setTimeout(done, 1500));
            return json({protocol: 'cs2+tcp', seconds: 6, streams: [
                {tag: '0x000E', codec: 'H265', packets: 120, bytes: 1800000, keyframes: 3, width: 2304, height: 1296},
                {tag: '0x014E', codec: 'H265', packets: 118, bytes: 1500000, keyframes: 3, width: 2304, height: 1296},
            ]});
        case '/api/xiaomi/card': {
            await new Promise(done => setTimeout(done, 700));
            const did = q.get('did'), second = q.get('lens') === '2';
            if (!feeds[did] || second && !feeds[did][1]) return fail(404, 'miss: no answer about the SD card');
            return json({protocol: 'cs2+p2p', channel: second ? 10 : 0, clips: card(second)});
        }
        case '/api/xiaomi/card/state':
            return json(plays[q.get('did')]?.() || {state: 'live', clock: false, request: 0});
        case '/api/xiaomi/card/clip': {
            const second = q.get('lens') === '2', name = feeds[q.get('did')]?.[second ? 1 : 0];
            if (!name) return fail(404, 'miss: the camera does not have this recording');
            const data = readFileSync(path.join(args.media, `${name}.${args.codec}.mp4`));
            res.writeHead(200, {'Content-Type': 'video/mp4', 'X-Clip-Size': data.length});
            for (let i = 0; i < data.length && !res.destroyed; i += 64000) {
                res.write(data.subarray(i, i + 64000));
                await new Promise(done => setTimeout(done, 60)); // about 1 MB a second
            }
            return res.end();
        }
        case '/api/xiaomi/card/close':
            delete plays[q.get('did')];
            return json(null);
    }
    fail(404, 'not found');
}

// --- pretend SD card: two days of clips up to now, each lens with its own ---

const CLIP = 16; // seconds, the length of the files in demo/media
const today = Math.floor(Date.now() / 1000);

function card(second) {
    const clips = [];
    let at = today - 2 * 86400 + (second ? 7 : 0);
    for (let i = 0; at + CLIP < Date.now() / 1000; i++) {
        if (i % 2600 === 2599) at += 3600; // the camera was off for an hour
        clips.push([at, CLIP, i % 173 < 6 || i % 509 < 14 ? 1 : 0]);
        at += CLIP;
    }
    return clips;
}

const plays = {}; // did -> function that tells the state

/** A recording: the clip of that lens at 1, 4 or 16 times the speed, and the clock that goes with it. */
function playCard(res, did, start, offset, speed) {
    const list = frames(feeds[did][0]), clips = card(false);
    let clip = Math.max(0, clips.findIndex(c => c[0] === start)), frame = offset * FPS, ended = false;
    res.writeHead(200, {'Content-Type': 'application/octet-stream'});
    const state = () => ({state: ended ? 'ended' : 'playing', position: clips[clip][0] + Math.floor(frame / FPS), speed, clock: true, request: 1});
    plays[did] = state;

    // Fast forward leaves out pictures, so it goes from keyframe to keyframe.
    const keys = list.map((f, i) => isKey(f) ? i : -1).filter(i => i >= 0), gop = keys[1] || list.length;
    frame -= frame % gop;
    const step = speed === 1 ? 1 : gop, began = performance.now();
    let sent = 0;
    const timer = setInterval(() => {
        const due = (performance.now() - began) / 1000 * FPS * speed;
        while (sent <= due && !ended) {
            res.write(list[frame % list.length]);
            sent += step;
            frame += step;
            if (frame >= CLIP * FPS) {
                frame = 0;
                if (clip + 1 < clips.length) clip++;
                else ended = true;
            }
        }
    }, 15);
    res.on('close', () => {
        clearInterval(timer);
        if (plays[did] === state) delete plays[did];
    });
}

// --- pretend cameras: a clip, frame by frame at its own pace, forever ---

const FPS = 15;
const clips = {};

function frames(name) {
    if (clips[name]) return clips[name];
    const data = readFileSync(path.join(args.media, `${name}.${args.codec}`));
    const isPicture = args.codec === 'h264' ? b => [1, 5].includes(b & 0x1f) : b => ((b >> 1) & 0x3f) < 32;
    const list = [];
    let start = 0, hasPicture = false;
    for (let i = data.indexOf('\0\0\x01', 0, 'latin1'); i >= 0; i = data.indexOf('\0\0\x01', i + 3, 'latin1')) {
        const unit = i > 0 && data[i - 1] === 0 ? i - 1 : i;
        if (hasPicture) { // every clip has one slice per picture
            list.push(data.subarray(start, unit));
            start = unit;
        }
        hasPicture = isPicture(data[i + 3]);
    }
    list.push(data.subarray(start));
    return clips[name] = list;
}

const isKey = data => {
    const at = data.indexOf('\0\0\x01', 0, 'latin1') + 3;
    return args.codec === 'h264' ? (data[at] & 0x1f) === 7 : ((data[at] >> 1) & 0x3f) === 32;
};

function feed(req, res, name, did) {
    if (!name || props[did]?.['2.1'] === false) {
        // what a camera without power and a sleeping camera look like to the engine
        const reason = name ? 'i/o timeout' : "cs2: camera is offline: it is not connected to Xiaomi's servers";
        setTimeout(() => { res.writeHead(504, reason); res.end(); }, 1500);
        return;
    }
    const list = frames(name);
    res.writeHead(200, {'Content-Type': 'application/octet-stream'});
    const started = performance.now();
    let sent = 0;
    const timer = setInterval(() => {
        const due = (performance.now() - started) / 1000 * FPS;
        while (sent <= due) res.write(list[sent++ % list.length]);
    }, 15);
    res.on('close', () => clearInterval(timer));
}

// --- everything else is the real engine ---

const dir = mkdtempSync(path.join(tmpdir(), 'multiview-demo-'));
writeFileSync(path.join(dir, 'config.yaml'), `
app: {modules: [api, ws, http, mp4, mpeg]}
api: {listen: "127.0.0.1:${enginePort}"}
`);
if (!existsSync(args.engine)) {
    console.error(`Engine not found: ${args.engine}`);
    process.exit(1);
}
const engine = spawn(args.engine, ['-config', path.join(dir, 'config.yaml')], {stdio: ['ignore', 'ignore', 'inherit']});
engine.on('exit', code => { console.error(`Engine stopped (${code})`); process.exit(1); });

let cleaned = false;
function cleanUp() {
    if (cleaned) return;
    cleaned = true;
    engine.removeAllListeners('exit');
    engine.kill();
    try { rmSync(dir, {recursive: true, force: true}); } catch { /* the temp folder is not important */ }
}
process.on('exit', cleanUp);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => process.exit(0));

const toEngine = (req, target) => ({
    host: '127.0.0.1', port: enginePort, method: req.method, path: target,
    headers: {...req.headers, host: `127.0.0.1:${enginePort}`, origin: `http://127.0.0.1:${enginePort}`},
});

const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css'};

const server = http.createServer((req, res) => {
    const url = new URL(req.url, here);

    if (url.pathname === '/pretend-xiaomi') {
        signedIn = true;
        res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
        return res.end('<h1>Demo mode</h1><p>This stands in for Xiaomi\'s sign-in page. You are signed in, go back to Multiview.</p>');
    }
    if (url.pathname.startsWith('/api/xiaomi')) return xiaomi(req, res, url);
    if (url.pathname.startsWith('/feed/')) {
        const [, , did, lens] = url.pathname.split('/');
        const q = url.searchParams;
        if (lens === 'card') return playCard(res, did, Number(q.get('start')), Number(q.get('offset')), Number(q.get('speed')));
        return feed(req, res, feeds[did]?.[lens], did);
    }
    if (/^\/api(\/|$)/.test(url.pathname)) {
        const src = url.searchParams.get('src');
        if (req.method === 'PATCH' && src?.startsWith('xiaomi-card:')) {
            const q = new URL(src.replace('xiaomi-card:', 'http:')).searchParams;
            url.searchParams.set('src', `${here}/feed/${q.get('did')}/card?${q}`);
        }
        if (req.method === 'PATCH' && src?.startsWith('xiaomi:')) {
            const q = new URL(src.replace('xiaomi:', 'http:')).searchParams;
            url.searchParams.set('src', `${here}/feed/${q.get('did')}/${q.get('channel') ? 1 : 0}`);
        }
        const route = req.method === 'GET' && url.pathname === '/api/streams' && routes[src?.split('-')[0]];
        const proxied = http.request(toEngine(req, url.pathname + url.search), async answer => {
            if (route) {
                const text = (await read(answer)).replace(/"protocol": ?"[^"]*"/, `"protocol":"${route}"`);
                res.writeHead(answer.statusCode, {'Content-Type': 'application/json'});
                return res.end(text);
            }
            res.writeHead(answer.statusCode, answer.headers);
            answer.pipe(res);
        });
        proxied.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
        res.on('close', () => proxied.destroy());
        req.pipe(proxied);
        return;
    }

    const file = path.join(root, 'web', path.normalize(url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(path.join(root, 'web')) || !existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, {'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store'});
    createReadStream(file).pipe(res);
});

server.on('upgrade', (req, socket, head) => {
    const proxied = http.request(toEngine(req, req.url));
    proxied.on('upgrade', (answer, other, otherHead) => {
        const headers = Object.entries(answer.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n');
        socket.write(`HTTP/1.1 101 Switching Protocols\r\n${headers}\r\n\r\n`);
        other.write(head);
        socket.write(otherHead);
        socket.pipe(other).pipe(socket);
        socket.on('error', () => other.destroy());
        other.on('error', () => socket.destroy());
    });
    proxied.on('error', () => socket.destroy());
    proxied.end();
});

server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Is demo mode already running?` : e.message);
    process.exit(1);
});
server.listen(port, '127.0.0.1', () => console.log(`Demo mode is running at ${here}\nClose this window to stop it.`));
