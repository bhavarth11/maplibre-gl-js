// Serves the self-checking page, opens it with the given command and waits for its report.
// Usage: node run.mjs "<label>" "<command, with URL in place of the address>"
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';

const [label, command] = process.argv.slice(2);
const root = path.resolve('page');
const minutes = 4;
const types = {'.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css'};

const progress = [];
const report = await new Promise((resolve) => {
    const server = http.createServer(async (request, response) => {
        const name = request.url.split('?')[0];
        if (request.method === 'POST' && name === '/report') {
            let body = '';
            for await (const chunk of request) body += chunk;
            response.end('ok');
            return resolve(JSON.parse(body));
        }
        if (request.method === 'POST' && name === '/progress') {
            let body = '';
            for await (const chunk of request) body += chunk;
            progress.push(body);
            console.log(body);
            return response.end('ok');
        }
        const file = path.join(root, name === '/' ? 'index.html' : name);
        if (!file.startsWith(root) || !fs.existsSync(file)) return response.writeHead(404).end();
        if (!progress.length) console.log('served', name);
        response.writeHead(200, {'content-type': types[path.extname(file)] ?? 'text/plain'});
        response.end(fs.readFileSync(file));
    });
    server.listen(0, () => {
        const url = `http://localhost:${server.address().port}/`;
        spawn(command.replace('URL', url), {shell: true, stdio: 'inherit'}).on('error', (error) => console.log(error.message));
    });
    setTimeout(() => resolve(null), minutes * 60 * 1000);
});

const lines = report ?
    [`${report.ok ? 'ALL PASS' : 'FAILED'} in ${report.seconds} s`, `graphics: ${report.env.graphics}`, `browser: ${report.env.browser}`, `medium precision bits: ${report.env.fragmentMediumpBits}`,
        ...report.results.map(({name, ok, detail}) => `${ok ? 'pass' : 'FAIL'} ${name} ${JSON.stringify(detail)}`)] :
    [`NO REPORT within ${minutes} minutes`, ...progress.slice(-14)];
console.log(lines.join('\n'));
console.log(`::${report?.ok ? 'notice' : 'error'} title=${label}::${lines.join('%0A')}`);
process.exit(report?.ok ? 0 : 1);
