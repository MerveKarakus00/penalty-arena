'use strict';
// Loads Penalty Arena into Node: core, rules, runner and every registered bot.
// Used by the tests and the command-line arena.
const path = require('path');

const root = path.join(__dirname, '..');
const PA = require(path.join(root, 'js/core.js'));
require(path.join(root, 'js/rulesets.js'));
require(path.join(root, 'js/runner.js'));
require(path.join(root, 'bots/manifest.js'));
require(path.join(root, 'community/manifest.js'));
PA.botFiles.forEach((file) => require(path.join(root, file)));

PA.rootDir = root;
module.exports = PA;
