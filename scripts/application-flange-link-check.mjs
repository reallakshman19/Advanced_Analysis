#!/usr/bin/env node
/**
 * Checks the Flange link in the Advanced Analysis top bar: the five governed
 * view buttons stay as they were, a sixth item links to flange.html in a new
 * tab, and the relative address resolves to the flange page under each build
 * base (/Advanced_Analysis/ for the deployed site, /AA3/ for the plain build).
 * Uses a minimal DOM stand-in, so it needs no installed packages.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPLICATION_NAVIGATION_ORDER_V12 } from '../src/core/workspace-consumers/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quiet = console.error;
console.error = () => {};
const { ApplicationShellView, FLANGE_PAGE_HREF } = await import('../src/workspace/application-shell-controller.js');
const { createWorkspaceConsumerRegistryV12 } = await import('../src/core/workspace-consumers/index.js');
console.error = quiet;

class FakeElement {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.className = '';
    this.innerHTML = '';
    this.listeners = {};
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener() {}
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

const doc = { createElement: (tag) => new FakeElement(tag, doc) };
const nav = new FakeElement('nav', doc);
const rootElement = {
  ownerDocument: doc,
  querySelector: (selector) => (selector === '[data-role="application-navigation"]' ? nav : null),
};

const view = new ApplicationShellView(rootElement, { publish() {} });
view.init(createWorkspaceConsumerRegistryV12());

const items = nav.children;
assert.equal(items.length, APPLICATION_NAVIGATION_ORDER_V12.length + 1, 'five view buttons and the Flange link');
const buttons = items.slice(0, -1).map((item) => item.children[0]);
assert.deepEqual(buttons.map((b) => b.tagName), APPLICATION_NAVIGATION_ORDER_V12.map(() => 'BUTTON'));
assert.deepEqual(buttons.map((b) => b.dataset.applicationNav), APPLICATION_NAVIGATION_ORDER_V12);

const link = items.at(-1).children[0];
assert.equal(link.tagName, 'A');
assert.equal(link.dataset.role, 'application-flange-link');
assert.equal(link.dataset.applicationNav, undefined, 'the Flange link is not an application view');
assert.equal(link.href, 'flange.html');
assert.equal(FLANGE_PAGE_HREF, 'flange.html');
assert.equal(link.target, '_blank');
assert.equal(link.rel, 'noopener');
assert.match(link.innerHTML, /<span>Flange<\/span>/);
console.log('PASS top bar keeps the five view buttons in order and adds the Flange link last');

for (const [base, origin] of [['/Advanced_Analysis/', 'https://reallakshman19.github.io'], ['/AA3/', 'http://localhost:5173']]) {
  for (const page of [base, `${base}index.html`]) {
    const resolved = new URL(link.href, `${origin}${page}`).pathname;
    assert.equal(resolved, `${base}flange.html`, `${page} resolves the link to ${resolved}`);
  }
  console.log(`PASS link resolves to ${base}flange.html under base ${base}`);
}

// The deployed site puts flange.html beside index.html.
const siteScript = await readFile(path.join(root, 'scripts/site-add-flange.mjs'), 'utf8');
assert.match(siteScript, /join\(siteDir, 'flange\.html'\)/);
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
assert.match(pkg.scripts['build:site'], /site-add-flange\.mjs/);
console.log('PASS the site build copies flange.html beside index.html');

const styles = await readFile(path.join(root, 'src/workspace/workspace-shell-styles.js'), 'utf8');
assert.match(styles, /\.application-navigation button, \.application-navigation__link \{/);
console.log('PASS the Flange link uses the top bar button style');
console.log('application-flange-link-check: PASS');
