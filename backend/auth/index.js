'use strict';
const { readConfig } = require('./config');
const { createIdentity, createStore } = require('./firebase');
const { createAuthService } = require('./service');
const { verifyTurnstile } = require('./security');

let cachedConfig, cachedIdentity, cachedStore;
function config() {
  // The serverless deployment's environment is immutable for this instance.
  return cachedConfig ||= readConfig();
}
module.exports = createAuthService({ config,
  identity: current => (cachedIdentity ||= createIdentity(current)),
  store: current => (cachedStore ||= createStore(current)),
  verifyCaptcha: verifyTurnstile,
});
