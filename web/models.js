// What each model needs that the cloud does not tell us.
//
// hd / sd   stream quality number. "HD" is 2 on most cameras and 3 on some.
// lenses    dual cameras only: channel is what the camera calls the lens.
// motor     can pan and tilt.
// power     MIoT property (siid.piid) that is false while the camera sleeps.
//
// Sources: go2rtc DEVICES.md, lubos-hnanicek/xiaomi-camera-viewer, home.miot-spec.com.
// `checked: true` means the numbers were confirmed on that exact model.

const single = [{channel: '', label: '', motor: true}];
const fixed = [{channel: '', label: '', motor: false}];
const dual = [
    {channel: '', label: 'PTZ lens', motor: true},
    {channel: '2', label: 'Fixed lens', motor: false},
];
const c300dual = [
    {channel: '', label: 'PTZ lens', motor: true, power: '23.2'},
    {channel: '2', label: 'Fixed lens', motor: false, power: '23.1'},
];

const MODELS = {
    // the two cameras this project started with
    'chuangmi.camera.039a04': {name: 'C400', hd: '2', lenses: single, checked: true},
    'chuangmi.camera.072ae2': {name: 'C300 Dual', hd: '3', lenses: c300dual, checked: true},

    // other dual-lens models
    'chuangmi.camera.72ac1': {name: 'C300 Dual (CN)', hd: '3', lenses: c300dual, checked: true},
    'chuangmi.camera.075ae1': {name: 'CW100 Dual', hd: '3', lenses: dual},
    'chuangmi.camera.068ac1': {name: 'Outdoor Q2 Dual', hd: '3', lenses: dual},
    'isa.camera.hlmax': {name: 'CW500 Dual', hd: '3', lenses: dual},
    'isa.camera.500dh': {name: 'CW500 Dual', hd: '3', lenses: dual, checked: true},
    'isa.camera.cw501d': {name: 'Outdoor 4 Dual', hd: '3', lenses: dual, checked: true},
    'xiaomi.camera.082ac1': {name: 'Smart Camera 4 Dual', hd: '3', lenses: dual},
    'mxiang.camera.c500os': {name: 'C500 Dual', hd: '3', lenses: dual},
    'mxiang.camera.c500ch': {name: 'C500 Dual (CN)', hd: '3', lenses: dual},

    // single-lens models that differ from the defaults
    'chuangmi.camera.046c04': {name: 'C200', hd: '3', lenses: single, checked: true},
    'xiaomi.camera.c01a01': {name: 'C300', hd: '3', lenses: single, checked: true},
    'chuangmi.camera.077ac1': {name: 'C100', hd: '3', lenses: fixed, checked: true},
    'chuangmi.camera.079ae2': {name: 'C701', hd: '3', lenses: single, checked: true},
    'xiaomi.camera.069a03': {name: 'Smart Camera 3 3K', hd: '3', lenses: single, checked: true},
    'isa.camera.hlc9a': {name: 'AW200', hd: '3', lenses: fixed, checked: true},
    'mxiang.camera.mod11': {name: 'AW300', hd: '3', lenses: fixed, checked: true},
    'isa.camera.hlc7': {name: 'Mi Camera 2K', hd: '2', lenses: fixed, checked: true},
};

/**
 * @param {string} model
 * @param {{dual?: boolean, motor?: boolean}} [override] what the person set for this camera
 */
export function describe(model, override = {}) {
    const known = MODELS[model];
    let lenses = known ? known.lenses : fixed;

    if (override.dual === true && lenses.length === 1) lenses = dual;
    if (override.dual === false && lenses.length > 1) lenses = [{...lenses[0], label: ''}];
    if (override.motor !== undefined) lenses = lenses.map((lens, i) => i ? lens : {...lens, motor: override.motor});

    return {
        name: known ? known.name : model,
        known: Boolean(known),
        checked: Boolean(known && known.checked),
        hd: known ? known.hd : '2',
        sd: '1',
        power: '2.1',
        lenses,
    };
}
