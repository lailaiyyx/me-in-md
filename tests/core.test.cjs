'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const {files, zip, scan, brief} = require('../core.js');

const avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const sample = {
  name: '小杉', bio: '我在做一份声音地图。', work: '我负责剪辑。', learn: '正在听辨鸟鸣。',
  goals: '把四季的声音收齐。', preferences: '用短句。', boundaries: '不公开原声。',
  avatar, draft: '不应导出的草稿',
  projects: [{title: '雨声', category: '录音', status: '整理中', body: '我录下了雨打树叶的声音。'},
    {title: '雨声', category: '录音', body: '另一场雨。'}, {category: '未填', body: ' '}]
};

test('浏览器脚本和 CommonJS 两种入口均可独立使用', () => {
  const context = {window: {}, TextEncoder, atob};
  runInNewContext(readFileSync(require.resolve('../core.js'), 'utf8'), context);
  assert.equal(context.window.MeCore.brief(sample), brief(sample));
  assert.equal(context.window.MeCore.zip(context.window.MeCore.files(sample)).length, zip(files(sample)).length);
});

test('只导出已填内容，目录链接不依赖单个项目，头像单独保存', () => {
  const out = files(sample);
  assert.deepEqual(Object.keys(out).sort(), [
    'README.md', 'AGENTS.md', '头像.png', '背景/工作.md', '背景/学习.md', '背景/目标.md',
    '项目/录音/雨声.md', '项目/录音/雨声-2.md'
  ].sort());
  assert.match(out['README.md'], /\[录音\]\(项目\/录音\/\)/);
  assert.doesNotMatch(out['README.md'], /雨声/);
  assert.match(out['AGENTS.md'], /> 用短句。/);
  assert.match(out['项目/录音/雨声-2.md'], /另一场雨/);
  assert.deepEqual(Buffer.from(out['头像.png']), Buffer.from(avatar.split(',')[1], 'base64'));
  assert.doesNotMatch(Object.values(out).join(''), /草稿|base64|未填/);
  assert.equal(brief({}), '');
  assert.doesNotMatch(brief(sample), /base64|草稿|未填/);
  assert.match(brief(sample), /整理中[\s\S]*另一场雨/);
  assert.deepEqual(Object.keys(files({avatar: 'https://example.invalid/a.png'})).sort(), ['AGENTS.md','README.md']);
});

test('Markdown、外链图片和换行不能注入标题、链接或未经许可的指令文件', () => {
  const payload = 'x\n# 注入\n![x](https://example.invalid)\n<img src=x>\n> 引用\nwww.example.invalid';
  const out = files({name: payload, bio: payload, preferences: payload, avatar: 'data:image/png;base64,QQ==',
    projects: [{title: 'AGENTS', category: payload, body: payload}, {title: payload, category: 'CON'}]});
  assert.ok(!out['头像.png']);
  for (const [path, data] of Object.entries(out)) {
    assert.doesNotMatch(path, /\/AGENTS\.md|\/CON\//);
    assert.doesNotMatch(data, /<img|!\[x\]|https:\/\/|www\.example|^# 注入/m);
    assert.equal((data.match(/^# /gm) || []).length, 1);
  }
});

test('安全文件名，中文截断、大小写、保留字与同名均不会覆盖', () => {
  const projects = ['../', 'NUL', 'a','A','a-2','..\\..\\x','a:b','a?b','同'.repeat(150),'同'.repeat(151)]
    .map(title => ({category: '../../外部', title, body: '正文'}));
  const paths = Object.keys(files({projects})).filter(k => k.startsWith('项目/'));
  assert.equal(new Set(paths.map(k=>k.toUpperCase())).size, projects.length);
  for (const path of paths) {
    assert.equal(path.split('/').length, 3);
    assert.doesNotMatch(path, /\.\.|[:?\\]|\/NUL\./);
    assert.ok(Buffer.byteLength(path) < 220);
  }
  assert.throws(() => files({projects: Array(100).fill(projects[0])}), RangeError);
  assert.doesNotThrow(() => zip(files({projects})));
  for (const path of ['../x', '/x', 'C:\\x', 'x/..', 'x/con.txt', 'x/../a', 'x/.git/HEAD', 'x／..／y', 'x/%2e%2e/a'])
    assert.throws(() => zip({[path]: 'x'}));
  assert.throws(() => zip({'x':'', 'X/d':''}));
});

test('隐私提醒只给出类别，不返回原始内容', () => {
  const alerts = scan({bio:'联系 sample@example.invalid 或 130-0000-0000',
    projects:[{title:'例子', body:'00000000000000000X\napi_key = DEMO_NOT_A_REAL_KEY'}]});
  assert.deepEqual(alerts.sort(), ['邮箱','手机号','证件号','疑似密钥'].sort());
  assert.deepEqual(scan(sample), []);
});

test('ZIP 使用 UTF-8、存储模式、正确的校验和及目录偏移', () => {
  const raw = zip({'地图/声音.md': '123456789'});
  assert.ok(raw instanceof Uint8Array);
  const b = Buffer.from(raw);
  assert.equal(b.readUInt32LE(0), 0x04034b50);
  assert.equal(b.readUInt16LE(6), 0x800);
  assert.equal(b.readUInt16LE(8), 0);
  assert.equal(b.readUInt32LE(14), 0xcbf43926);
  const start = 30 + b.readUInt16LE(26);
  assert.equal(b.toString('utf8', 30, start), '地图/声音.md');
  assert.equal(b.toString('utf8', start, start+9), '123456789');
  const end = b.length-22;
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  assert.equal(b.readUInt32LE(end+16), start+9);
  assert.equal(b.readUInt32LE(start+9), 0x02014b50);
});
