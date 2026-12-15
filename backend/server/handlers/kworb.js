'use strict';
const scraper = require('../../lib/kworb');
const { createKworbHandler } = require('../../lib/kworb-api');
module.exports = createKworbHandler({ scraper });
