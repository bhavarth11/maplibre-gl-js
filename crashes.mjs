// Prints why each browser process crashed, from the reports macOS keeps.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const folder = path.join(os.homedir(), 'Library/Logs/DiagnosticReports');
for (const name of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
    if (!name.endsWith('.ips')) continue;
    const text = fs.readFileSync(path.join(folder, name), 'utf8');
    try {
        const report = JSON.parse(text.slice(text.indexOf('\n')));
        const thread = report.threads?.[report.faultingThread];
        const frames = (thread?.frames ?? []).slice(0, 14).map((frame) => `${report.usedImages?.[frame.imageIndex]?.name}:${frame.symbol ?? frame.imageOffset}`);
        console.log(`CRASH ${name} | ${JSON.stringify(report.exception)} | ${JSON.stringify(report.termination)} | ${JSON.stringify(report.asi)} | ${frames.join(' < ')}`.slice(0, 2500));
    } catch (error) {
        console.log(`CRASH ${name} unreadable: ${error.message}`);
    }
}
