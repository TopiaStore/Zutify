'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { HEADERS, CSP, EDGE_RULES, ROBOTS } = require('../backend/security/policy');
const filename = 'vercel.json', config = JSON.parse(fs.readFileSync(filename, 'utf8'));
const staticSource = '/((?!api(?:/|$)|play(?:/|$)).*)';
const managedSources = new Set(['/(.*)', staticSource, '/login{/:path*}']);
const headers = [
  { source: '/(.*)', headers: Object.entries(HEADERS).map(([key, value]) => ({ key, value })) },
  { source: staticSource, headers: [{ key: 'Content-Security-Policy', value: CSP }] },
  ...config.headers.filter(item => !managedSources.has(item.source))
];
if (process.argv.includes('--write')) {
  config.$schema = 'https://openapi.vercel.sh/vercel.json';config.headers = headers;config.routes = EDGE_RULES;
  fs.writeFileSync(filename, JSON.stringify(config, null, 2) + '\n');
  fs.writeFileSync('public/robots.txt', ROBOTS);
  console.log('Synchronized public security headers, two declarative edge deny rules and cooperative robots policy.');
} else {
  assert.deepEqual(config.headers, headers, 'Security headers drifted; run node scripts/sync-security-config.cjs --write');
  assert.deepEqual(config.routes, EDGE_RULES, 'Declarative edge rules drifted');
  assert.equal(fs.readFileSync('public/robots.txt', 'utf8'), ROBOTS, 'robots.txt drifted');
  console.log('Security policy/configuration consistency PASS.');
}
