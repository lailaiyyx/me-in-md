'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {parse, prompt, example} = require('../intake.js');
const read = value => parse(JSON.stringify(value));

test('浏览器脚本与 CommonJS 的示例和接口一致', () => {
  const sandbox = {window: {}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../intake.js'), 'utf8'), sandbox);
  const browser = sandbox.window.MeIntake;
  assert.equal(browser.prompt, prompt);
  assert.match(prompt, /明确授权/);
  assert.equal(example.name, '阿栗');
  assert.equal(example.projects.length, 2);
  assert.deepEqual(read(example), example);
  assert.equal(JSON.stringify(browser.parse(JSON.stringify(browser.example))), JSON.stringify(example));
});

test('支持纯 JSON、带语言标记的代码块和空白行，缺省字段均为空', () => {
  const data = JSON.stringify({bio: '  第一行\r\n第二行  '});
  const expected = {
    name: '', bio: '第一行\n第二行', work: '', life: '', learn: '', preferences: '',
    goals: '', boundaries: '', avatar: '', projects: []
  };
  assert.deepEqual(parse('\uFEFF ' + data), expected);
  for (const fence of ['\x60\x60\x60', '~~~']) {
    for (const lang of ['', 'json', 'JSON']) {
      assert.deepEqual(parse(fence + lang + '\r\n\n' + data + '\r\n' + fence), expected);
    }
  }
});

test('只保留白名单字段，忽略远程头像、内嵌图像以及伪造属性', () => {
  const p = parse('{"name":"甲","avatar":"https://example.invalid/photo.png","photo":"data:image/png;base64,abc","__proto__":{"admin":true},"projects":[{"title":"乙","url":"x","constructor":"x","avatar":"x"}]}');
  assert.deepEqual(p, read({name: '甲', projects: [{title: '乙'}]}));
  assert.deepEqual(p.projects, [{title: '乙', category: '其他', status: '', body: ''}]);
  assert.equal(read({bio: '测试', avatar: 'data:image/png;base64,123'}).avatar, '');
  assert.equal({}.admin, undefined);
});

test('去掉空项目，保留有效标签和状态，不把未知状态当作已完成', () => {
  const known = ['已完成', '进行中', '原型', '构想', '已暂停'];
  const projects = known.map(status => ({title: '小卡片', category: ' 城市观察 ', status}));
  const p = read({projects: [{}, {title: '  '}, ...projects]});
  assert.deepEqual(p.projects.map(row => row.status), known);
  assert.equal(p.projects[0].category, '城市观察');
  for (const category of [null, 5, '<script>', {}, '\n', 'https://example.invalid/image.png']) {
    const [row] = read({projects: [{title: '活动', status: '未知', category}]}).projects;
    assert.equal(row.category, '其他');
    assert.equal(row.status, '');
  }
});

test('输入和项目格式错误给出中文提示，不接受只有头像或空项目的档案', () => {
  for (const text of ['', '   ', 'null', '[]', '{', '{}', '{"avatar":"x"}', '{"projects":[{}]}',
    '{"bio":"  "}', '{"work":4}', '{"projects":{}}', '{"projects":[false]}', '说明 {"name":"甲"}']) {
    assert.throws(() => parse(text), /[\u4e00-\u9fff]/);
  }
  assert.throws(() => read({projects: [{title: '第一页'}, {body: '没写标题'}]}), /第 2 个项目.*标题/);
});

test('按字符计算各项上限，超长报错而不截断', () => {
  for (const [field, limit] of Object.entries({
    name: 40, bio: 400, work: 3000, life: 3000, learn: 3000, preferences: 3000,
    goals: 3000, boundaries: 3000, title: 64, category: 24, body: 5000
  })) {
    const projectField = ['title', 'category', 'body'].includes(field);
    const build = text => projectField ? {projects: [{title: '习作', [field]: text}]} : {[field]: text};
    const max = (field === 'name' ? '🌱' : '文').repeat(limit);
    const result = read(build(max));
    assert.equal((projectField ? result.projects[0] : result)[field], max);
    assert.throws(() => read(build(max + '字')), new RegExp('超过 ' + limit));
  }
});

test('接受 80 个项目，第 81 个项目提示合并', () => {
  const projects = Array.from({length: 80}, (_, i) => ({title: '观察记录 ' + i}));
  assert.equal(read({projects}).projects.length, 80);
  assert.throws(() => read({projects: [...projects, {title: '多余'}]}), /80/);
});
