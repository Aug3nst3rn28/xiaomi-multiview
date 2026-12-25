import {engine} from './engine.js';
import {canPlayH265} from './player.js';
import {el} from './icons.js';

/** Facts about each view. No names, IDs, addresses or account in here, so it is safe to share. */
export async function collect(views, probes, recordings) {
    const info = await engine.info().catch(() => ({}));
    const chrome = navigator.userAgent.match(/(Edg|Chrome)\/(\d+)/);
    const lines = [
        `engine   ${info.version || 'not running'}`,
        `browser  ${chrome ? (chrome[1] === 'Edg' ? 'Edge ' : 'Chrome ') + chrome[2] : 'other'}, H.265 ${canPlayH265() ? 'yes' : 'NO'}`,
        `views    ${views.filter(v => v.state === 'live').length} of ${views.length} live`,
    ];

    for (const view of views) {
        const {stats, video, kbps} = view.player;
        const live = view.state === 'live';
        let link = '', shared = false;
        if (live) {
            const producer = (await engine.stream(view.streamName).catch(() => ({}))).producers?.[0];
            const codecs = (producer?.medias || []).filter(m => m.includes('recvonly')).map(m => m.split(', ').pop());
            shared = /one connection/.test(producer?.user_agent);
            link = [producer?.protocol, ...codecs].filter(Boolean).join(' ');
        }
        lines.push('',
            `${view.cam.model} lens ${view.index + 1}${view.lens.label ? ` (${view.lens.label})` : ''}`,
            `  state      ${view.state}${view.cam.shared ? ', shared camera' : ''}${view.cam.local === false ? ', camera on another network' : ''}`);
        if (live) {
            const q = video.getVideoPlaybackQuality();
            lines.push(
                `  picture    ${video.videoWidth}x${video.videoHeight} on ${view.quality.toUpperCase()}, ${kbps} kbit/s, ${q.droppedVideoFrames} of ${q.totalVideoFrames} frames dropped`,
                `  link       ${link || 'unknown'}${view.info.lenses.length > 1 ? shared ? ', one connection for both lenses' : ', a connection of its own' : ''}`,
                `  first pic  ${(stats.firstFrame / 1000).toFixed(1)} s, connected ${stats.connects} time(s)`);
            if (view.cam.local && view.route) lines.push('  note       this camera is on your network but went over the internet: allow Multiview in Windows Firewall');
        }
        if (stats.lastError) lines.push(`  last error ${scrub(stats.lastError)}`);
    }

    for (const [model, probe] of probes) {
        lines.push('', `both lenses in one session, ${model}`);
        if (probe.error) lines.push(`  ended with ${scrub(probe.error)}`);
        for (const s of probe.streams || []) {
            lines.push(`  tag ${s.tag}  ${s.codec} ${s.width || '?'}x${s.height || '?'}, ${s.packets} packets, ${s.keyframes} keyframes`);
        }
        if (probe.streams && !probe.streams.length) lines.push('  no video arrived');
    }

    for (const [model, facts] of recordings) lines.push('', `recordings, ${model}`, ...facts.map(line => '  ' + scrub(line)));

    return lines.join('\n');
}

// Engine errors can quote addresses and account IDs.
const scrub = text => text
    .replace(/xiaomi:\/\/\S+/g, 'xiaomi://…')
    .replace(/\d{1,3}(\.\d{1,3}){3}(:\d+)?/g, 'x.x.x.x')
    .replace(/\d{7,}/g, '…');

export async function openReport(app) {
    const text = el('pre', {tabindex: '0'}, 'Collecting');
    const refresh = async () => {
        const recordings = new Map(app.recordings);
        if (app.playback?.facts()) recordings.set(app.playback.cam.model, app.playback.facts());
        text.textContent = await collect(app.views, app.probes, recordings);
    };

    const duals = [...new Map(app.views.filter(v => v.index).map(v => [v.cam.did, v.cam])).values()];
    const probeButton = duals.length ? el('button', {
        class: 'button',
        onclick: async () => {
            probeButton.disabled = true;
            for (const cam of duals) {
                probeButton.textContent = `Testing ${cam.name}`;
                const paused = app.views.filter(v => v.cam === cam);
                paused.forEach(v => v.stop());
                await new Promise(done => setTimeout(done, 1500)); // let the camera free its viewer slots
                app.probes.set(cam.model, await engine.lenses(cam, app.account).catch(e => ({error: e.message})));
                paused.forEach(v => v.start());
            }
            probeButton.disabled = false;
            probeButton.textContent = 'Test both lenses in one session';
            refresh();
        },
    }, 'Test both lenses in one session') : null;

    const copy = el('button', {
        class: 'button main',
        onclick: async () => {
            await navigator.clipboard.writeText(text.textContent);
            copy.textContent = 'Copied';
            setTimeout(() => copy.textContent = 'Copy report', 1500);
        },
    }, 'Copy report');

    app.openPanel('Test report',
        el('p', {}, 'What works on this PC, camera by camera. Recordings are in it after you have opened them once. It leaves out names, IDs, addresses and your account, so it is safe to paste into a chat.'),
        text,
        probeButton && el('p', {class: 'hint'}, 'The lens test closes that camera\'s views for a few seconds. It shows whether one connection can carry both lenses.'),
        el('div', {class: 'row'}, copy, el('button', {class: 'button', onclick: refresh}, 'Refresh'), probeButton));
    await refresh();
}
