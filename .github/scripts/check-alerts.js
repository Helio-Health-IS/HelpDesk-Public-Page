// Runs before every deploy (see .github/workflows/static.yml).
// If alerts.json is broken, the deploy stops and the live site keeps its last good version.
// Uses the same rules as the live page and alerts-editor.html (validate() in alerts.js).
'use strict';

const fs = require('fs');
const path = require('path');
const alerts = require(path.join(__dirname, '..', '..', 'alerts.js'));

const file = path.join(__dirname, '..', '..', 'alerts.json');
let data;
try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (err) {
    console.error('::error file=alerts.json::alerts.json is not valid JSON: ' + err.message);
    console.error('Tip: use alerts-editor.html to make changes, then copy and paste the whole file.');
    process.exit(1);
}

const errors = alerts.validate(data);
if (errors.length) {
    errors.forEach((msg) => console.error('::error file=alerts.json::' + msg));
    process.exit(1);
}

console.log('alerts.json OK: ' + data.outages.length + ' outage(s), ' + data.maintenance.length + ' maintenance item(s).');
