import {engine} from './engine.js';
import {el} from './icons.js';

export const REGIONS = [
    ['sg', 'Singapore and Southeast Asia'],
    ['cn', 'Mainland China'],
    ['de', 'Europe'],
    ['i2', 'India'],
    ['ru', 'Russia'],
    ['us', 'United States'],
];

export function regionSelect(value, onchange) {
    const select = el('select', {id: 'region', onchange: ev => onchange(ev.target.value)},
        ...REGIONS.map(([id, name]) => el('option', {value: id}, name)));
    select.value = value;
    return select;
}

/**
 * Shows the sign-in steps in `root`. Resolves when the account is signed in.
 *
 * Xiaomi's own page comes first: it can show every check Xiaomi asks for, and the
 * password never reaches this app. The password form is the second choice.
 */
export function signIn(root, region, setRegion, note) {
    return new Promise(resolve => {
        const field = (label, props) => el('label', {}, label, el('input', {required: true, ...props}));

        let waiting = new AbortController();

        const regionField = () => el('label', {}, 'Region set in Mi Home', regionSelect(region, value => {
            region = value; // keeps the choice when the form changes
            setRegion(value);
        }));

        const showXiaomi = async note => {
            waiting.abort();
            const {signal} = waiting = new AbortController();
            const box = (...content) => root.replaceChildren(el('div', {class: 'signin'},
                el('h1', {}, 'Sign in to see your cameras'), ...content.filter(Boolean),
                regionField(),
                el('button', {class: 'button', onclick: showPassword}, 'Use a password instead')));
            const again = text => box(el('p', {class: 'problem', role: 'alert'}, text),
                el('button', {class: 'button main', onclick: () => showXiaomi()}, 'Get a new sign-in link'));

            box(el('p', {}, 'Asking Xiaomi for a sign-in link'));
            try {
                const code = await engine.startQR();
                if (signal.aborted) return;
                box(note && el('p', {class: 'problem', role: 'alert'}, note),
                    el('p', {}, 'Sign in on Xiaomi\'s own page. This window continues by itself when you are done.'),
                    el('a', {class: 'button main', href: code.url, target: '_blank', rel: 'noopener noreferrer'}, 'Open Xiaomi\'s sign-in page'),
                    el('p', {class: 'scan'}, 'Or scan this with your phone:'),
                    el('img', {class: 'qr', src: code.image, alt: 'Code that opens Xiaomi\'s sign-in page'}));
                while (!await engine.waitQR(code.id, signal));
                resolve();
            } catch (e) {
                if (signal.aborted) return;
                again(e.status === 410 ? 'This sign-in link has expired.' : readable(e.message));
            }
        };

        const show = (title, intro, fields, action, submit) => {
            const problem = el('p', {class: 'problem', role: 'alert'});
            const button = el('button', {class: 'button main'}, action);
            const form = el('form', {
                class: 'signin',
                onsubmit: async ev => {
                    ev.preventDefault();
                    problem.textContent = '';
                    button.disabled = true;
                    button.textContent = 'Checking with Xiaomi';
                    try {
                        next(await engine.signIn(submit(new FormData(form))));
                    } catch (e) {
                        if (/unsupported verify flag/i.test(e.message)) {
                            return showXiaomi('Xiaomi wants an extra check for this account, and only its own page can show it.');
                        }
                        problem.textContent = readable(e.message);
                        button.disabled = false;
                        button.textContent = action;
                    }
                },
            }, el('h1', {}, title), el('p', {}, intro), ...fields, problem, button);
            root.replaceChildren(form);
            form.querySelector('input').focus();
        };

        const next = step => {
            if (!step) return resolve();
            if (step.step === 'captcha') {
                show('Type the characters', 'Xiaomi wants to be sure a person is signing in.', [
                    el('img', {src: step.image, alt: 'Characters to type'}),
                    field('Characters', {name: 'captcha', autocomplete: 'off'}),
                ], 'Continue', data => ({captcha: data.get('captcha')}));
            } else {
                show('Enter the code', `Xiaomi sent a code to ${step.target}.`, [
                    field('Code', {name: 'verify', inputmode: 'numeric', autocomplete: 'one-time-code'}),
                ], 'Continue', data => ({verify: data.get('verify')}));
            }
        };

        const showPassword = () => {
            waiting.abort();
            show('Sign in with a password',
                'Use the Xiaomi account from your Mi Home app. The password goes from this PC to Xiaomi and is not saved.', [
                    field('Email, phone or Xiaomi ID', {name: 'username', autocomplete: 'username'}),
                    field('Password', {name: 'password', type: 'password', autocomplete: 'current-password'}),
                    regionField(),
                ], 'Sign in', data => ({username: data.get('username'), password: data.get('password')}));
            root.querySelector('form').append(
                el('button', {class: 'button', type: 'button', onclick: () => showXiaomi()}, 'Use Xiaomi\'s page instead'));
        };

        showXiaomi(note);
    });
}

function readable(message) {
    if (/70016|password/i.test(message)) return 'Xiaomi did not accept this account and password.';
    return message.replace(/^xiaomi: /, 'Xiaomi answered: ').slice(0, 300);
}
