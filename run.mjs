// Serves the self-checking page, opens it in a browser and waits for its report.
// Usage: node run.mjs "<label>" chrome|firefox [browser arguments...]   (through the browser's own test driver)
//        node run.mjs "<label>" open "<command, with URL in place of the address>"
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

const [label, how, ...rest] = process.argv.slice(2);
const root = path.resolve('page');
const minutes = Number(process.env.MINUTES ?? 5);
const types = {'.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css'};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const progress = [];
let deliver;
const reported = new Promise((resolve) => { deliver = resolve; });
const server = http.createServer(async (request, response) => {
    const name = request.url.split('?')[0];
    if (request.method === 'POST') {
        let body = '';
        for await (const chunk of request) body += chunk;
        response.end('ok');
        if (name === '/report') return deliver(JSON.parse(body));
        progress.push(body);
        return console.log(body);
    }
    const file = path.join(root, name === '/' ? 'index.html' : name);
    if (!file.startsWith(root) || !fs.existsSync(file)) return response.writeHead(404).end();
    response.writeHead(200, {'content-type': types[path.extname(file)] ?? 'text/plain'});
    response.end(fs.readFileSync(file));
});
await new Promise((resolve) => server.listen(0, resolve));
const url = `http://localhost:${server.address().port}/${process.env.QUERY ?? ''}`;

async function openWithDriver() {
    const port = 9600 + Math.floor(Math.random() * 300);
    const folder = how === 'chrome' ? process.env.CHROMEWEBDRIVER : process.env.GECKOWEBDRIVER;
    const driver = spawn(path.join(folder, how === 'chrome' ? 'chromedriver' : 'geckodriver'), how === 'chrome' ? [`--port=${port}`] : ['--port', port], {stdio: 'ignore'});
    const call = async (method, address, body) => {
        const reply = await fetch(`http://127.0.0.1:${port}${address}`, {method, headers: {'content-type': 'application/json'}, body: body && JSON.stringify(body)});
        const {value} = await reply.json();
        if (value?.error) throw new Error(`${value.error}: ${value.message}`);
        return value;
    };
    for (let i = 0; i < 40 && !await call('GET', '/status').then((status) => status.ready, () => false); i++) await sleep(500);
    const binary = process.env.BROWSER_BINARY;
    const options = how === 'chrome' ?
        {'goog:chromeOptions': {args: rest, ...(binary && {binary})}} :
        {'moz:firefoxOptions': {args: rest, prefs: {'webgl.force-enabled': true}, ...(binary && {binary})}};
    const session = await call('POST', '/session', {capabilities: {alwaysMatch: options}});
    console.log('opened', session.capabilities.browserName, session.capabilities.browserVersion);
    await call('POST', `/session/${session.sessionId}/url`, {url});
    return async () => { await call('DELETE', `/session/${session.sessionId}`).catch(() => {}); driver.kill(); };
}

let close = () => {}, problem;
try {
    if (how === 'open') spawn(rest[0].replace('URL', url), {shell: true, stdio: 'inherit'});
    else close = await openWithDriver();
} catch (error) {
    problem = `could not open the browser: ${error.message.slice(0, 500)}`;
}
const report = problem ? null : await Promise.race([reported, sleep(minutes * 60 * 1000)]);
await Promise.race([close(), sleep(5000)]);

const verdict = !report ? `NO REPORT: ${problem ?? `nothing within ${minutes} minutes`}` :
    report.noWebGL ? 'NOT TESTED: this machine cannot draw WebGL 2' :
        `${report.ok ? 'ALL PASS' : 'FAILED'} in ${report.seconds} s`;
const lines = [`VERDICT ${label}: ${verdict}`, ...(report ?
    [`graphics: ${report.env.graphics}`, `browser: ${report.env.browser}`, `medium precision bits: ${report.env.fragmentMediumpBits}`,
        ...report.results.map(({name, ok, detail}) => `${ok ? 'pass' : 'FAIL'} ${name} ${JSON.stringify(detail)}`)] :
    progress.slice(-14))];
console.log(lines.join('\n'));
console.log(`::${report?.ok ? 'notice' : 'error'} title=${label}::${lines.join('%0A')}`);
process.exit(report?.ok ? 0 : 1);
