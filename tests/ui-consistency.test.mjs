import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');
// Captured before the UI changes: protect scientific text, controls and executable code.
const baseline = {
  "index.html": {
    "content": "f92c3340f179d57bdfbee14fd07caf5f668d9a602d3bf236ff5203276dd9ec7c",
    "controls": "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
  },
  "homework-01/index.html": {
    "content": "639dea34a61170b57e66a99c71ccd59b86196127e71888795f4fde50caef48f6",
    "controls": "df60b936586e5d2a52a3a98c29725646f52b13d68ae1372f25ed6584be2b70dd"
  },
  "homework-02/index.html": {
    "content": "8844f9ea6a16c15c1426073c8bfb01855b96ee9f8482eaa21f366e95a7cf7f07",
    "controls": "3300a52420f2b5ca5c40f8d3cfb9fc8cea8862bc03015602f1212bf046206696"
  },
  "homework-03/index.html": {
    "content": "cbd79b260a020488bec9cfc4099b7c49235412c494be892792d8b769b7866d3b",
    "controls": "228f8b580613cf77c8fd4f15fbda1ae6e280084d806fd271fbde392d09f2b922"
  },
  "homework-04/index.html": {
    "content": "654a18bdcfc541a69e752f09c59ea8c059012f507eb934cce894686e0300a5a5",
    "controls": "1b5f592ae748defcee183b04baceee6e5145f3a85e56925196a3939e4e0fd97b"
  },
  "homework-05/index.html": {
    "content": "5d4421adf09910627a0639186655254611efe9a412babac46ff0841c3c9f2d12",
    "controls": "ef325a1cbe5d4e71ac8f7e3900cd7995755c4a115ba5ee4c473be6a8fb542737"
  },
  "homework-06/index.html": {
    "content": "70acc96edbd1fa91508d885372da88acd3ef0d982b3bee766bb1f5245fd32503",
    "controls": "8e8f255f42fe9798842ed8a8aa2e2d6c3393c1df995b4bec85f78e2ca7f40510"
  },
  "homework-07/index.html": {
    "content": "bd0b9118831df26dc71628ceff2ef61e214c55fc1f3b88b28188d1d1af48f61d",
    "controls": "f7dcb0016bb1b6ab3901e728904059e068931a28d95660367638bfda340ea06e"
  },
  "homework-08/index.html": {
    "content": "d12ee21ed66d401cd85c40e17a8955aeae3bfee836e138df1c2254afcbaa4916",
    "controls": "bcb29c84e86e361feab015fa141f9f552b848596982f143ed06bcc71cd59fd44"
  },
  "homework-09/index.html": {
    "content": "de928bf806dfaea57552af4ba3d5b0a50df5534e937f295305b135b72560d58c",
    "controls": "9ba165968928124d1cec552afa14a43c118c7285e043da3eae534c2a9973d35e"
  },
  "homework-10/index.html": {
    "content": "65523354e2fbe85c1ad4ceb0bb8eb1f469f94a846a67f7f597ed45c14a1f236c",
    "controls": "5bb4af63ae8a1db1361aee901ce4beda1d45b762234607de955e92efdd89d4ca"
  },
  "scripts": {
    "homework-01/script.js": "5fc2359d9de530f489bf618be1438869591c13256a5e9fe0aeb2d019c4a810ba",
    "homework-02/script.js": "3219b0d342fd10addcf5f8ec011a040c62a831d46175b2d6b334b1c4a5fd3f51",
    "homework-03/script.js": "21a9de0752802ec4733ccfda2d3d4c03b47b9566203a374ee79e4d1635f26aca",
    "homework-04/script.js": "c7c16b153f7b754fa31a121c5e3735d2557d33d45d8670b71f904f1d68983be9",
    "homework-05/script.js": "c66388f57a3187a3d8125e44e266903281ba1539411a321f69abadaaaf5de634",
    "homework-06/script.js": "9d6fc327beddb5f2c96fbff8727c4ff52fa80162b7e79f96ef8a00bfd720db94",
    "homework-07/script.js": "c675dfcaa2ea6989317ab069ffaccb0b08ae9fb49f65edda8c3859d2fc1df5f6",
    "homework-08/script.js": "cf51f16bf0b57eb6f8eb36e88d6bf55533457bdfbf5faba636feb5d0e2a36814",
    "homework-09/script.js": "684ffeff9c9519a1a429313ee8660458c5f758dc4dfc96d40f12677b25194782",
    "homework-10/script.js": "43f4809a45a77392e41070a30cc451ac0e0778f3af6745292d3a865020d6c2a9",
    "js/main.js": "91a44bbdb946f51d3c8d13d234662488b6a709144956bf0d86dd0bd3c0e8bdaa"
  }
};

for (const [file, expected] of Object.entries(baseline).filter(([file]) => file !== 'scripts')) {
  test(`UI contract: ${file} preserves scientific content, controls, navigation and valid markup`, () => {
    const html = read(file);
    let main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/)[1];
    main = main.replace(/<a\b[^>]*href="\.\.\/index.html"[\s\S]*?<\/a>/g, '');
    const text = main.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    assert.equal(hash(text), expected.content, 'Scientific text, formulas, values and card descriptions stay unchanged');
    const controls = [...html.matchAll(/<(?:input|button|select|textarea)\b[^>]*>/g)].map(m => m[0]);
    assert.equal(hash(JSON.stringify(controls)), expected.controls, 'All control attributes and defaults stay unchanged');
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, ids.length);
    for (const [, refs] of html.matchAll(/(?:for|aria-labelledby|aria-describedby)="([^"]+)"/g)) {
      for (const id of refs.split(/\s+/)) assert.ok(ids.includes(id), `${file}: missing ${id}`);
    }
    for (const [, ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (ref.startsWith('#')) assert.ok(ids.includes(ref.slice(1)), ref);
      else if (!/^(?:https?:|mailto:|data:)/.test(ref)) assert.ok(existsSync(new URL(ref, new URL('../' + file, import.meta.url))), ref);
    }
    const stack = [], voidTags = new Set(['meta','link','input','img','br','hr','area','base','col','embed','param','source','track','wbr']);
    for (const [,closing,tag] of html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/g,'').replace(/<!--[\s\S]*?-->/g,'').matchAll(/<(\/?)([a-z][\w-]*)\b[^>]*>/gi)) {
      if (voidTags.has(tag.toLowerCase())) continue;
      if (closing) assert.equal(stack.pop(), tag.toLowerCase(), `${file}: balanced ${tag}`);
      else stack.push(tag.toLowerCase());
    }
    assert.deepEqual(stack, []);
  });
}

test('UI contract: all application JavaScript remains byte-identical to the scientific baseline', () => {
  for (const [file, expected] of Object.entries(baseline.scripts)) assert.equal(hash(read(file)), expected, file);
});
