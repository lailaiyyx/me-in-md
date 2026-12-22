'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {runInNewContext} = require('node:vm');
const {files} = require('../core.js');
const {identity, publish} = require('../publish.js');

const avatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const token = 'FAKE_TEST_CREDENTIAL', user = {id: 7, login: 'example-user'}, name = 'my-profile';
const repo = {id: 8, owner: user, name, private: true, visibility: 'private', default_branch: 'start/here'};
const url = 'https://github.com/example-user/my-profile';
const base = '/repos/example-user/my-profile';
const [initial, original, blob, tree, sha] = ['1','2','3','4','5'].map(c => c.repeat(40));
const options = () => ({token, user, name, files: files({name: '小杉', work: '做声音地图。'})});
const ref = value => ({ref: 'refs/heads/start/here', object: {type: 'commit', sha: value}});

// 任何请求都由这个替身接收，测试不连接 GitHub。可按调用顺序模拟并发修改或权限变化。
function mock(t, respond = () => {}) {
  const calls = [];
  let tip = initial, uploaded;
  t.mock.method(globalThis, 'fetch', async (address, init) => {
    const path = address.replace('https://api.github.com', '');
    const {method} = init;
    const route = method + ' ' + path.replace(base + '/git/', '');
    const payload = init.body ? JSON.parse(init.body) : undefined;
    const call = {address, init, path, method, route, payload};
    calls.push(call);
    const nth = calls.filter(c => c.route === route).length;
    let {status = method === 'POST' ? 201 : 200, data} = respond(route, nth) || {};
    if (!data) {
      switch (route) {
        case 'GET /user': data = {...user, email: 'hidden@example.invalid'}; break;
        case 'POST /user/repos':
        case 'GET ' + base: data = repo; break;
        case 'GET ref/heads/start/here': data = ref(tip); break;
        case 'GET commits/' + initial: data = {sha: initial, parents: [], tree: {sha: original}}; break;
        case 'GET trees/' + original:
          data = {sha: original, tree: [{path: 'README.md', type: 'blob', mode: '100644'}]}; break;
        case 'POST blobs': data = {sha: blob}; break;
        case 'POST trees':
          uploaded = payload.tree.map(({path, type, mode, sha, content}) => ({
            path, type, mode, sha: sha || blob, size: content ? Buffer.byteLength(content) : 68
          }));
          data = {sha: tree}; break;
        case 'GET trees/' + tree + '?recursive=1':
          data = {sha: tree, tree: [{path: '背景', type: 'tree'}, ...uploaded]}; break;
        case 'POST commits': data = {sha, tree: {sha: tree}, parents: [{sha: initial}]}; break;
        case 'PATCH refs/heads/start/here': tip = payload.sha; data = ref(tip); break;
        default: throw new Error('未模拟的请求');
      }
    }
    return {status, json: async () => data};
  });
  return calls;
}

test('仅返回账号 id 和登录名，支持浏览器入口', async t => {
  mock(t);
  assert.deepEqual(await identity(token), user);
  const context = {window: {}, TextEncoder, fetch, AbortController, setTimeout, clearTimeout};
  runInNewContext(readFileSync(require.resolve('../publish.js'), 'utf8'), context);
  assert.equal((await context.window.MePublish.identity(token)).login, user.login);
  assert.equal(typeof context.window.MePublish.publish, 'function');
});

test('私库和自定义默认分支，中文和转义输入保持原样，头像独立，单次提交，无强推', async t => {
  const calls = mock(t, (route, nth) => {
    if (route === 'GET ref/heads/start/here' && nth === 1) return {status: 409};
  });
  const output = files({
    name: '山林', bio: '<img src="x"> 和 *标记*', work: '整理', life: '写作', learn: '制图', goals: '出版',
    boundaries: '不用真名', preferences: '简短回复', avatar,
    projects: ['../CON', '记录 v1.0', 'A', 'a', 'AGENTS', '😀', '反斜线\\[]', '[说明](https://example.invalid)']
      .map(title => ({title, category: title, body: '> 摘录\n![远程](https://example.invalid)'}))
  });
  const updates = [];
  const result = await publish({...options(), files: output, progress: s => updates.push(s)});
  assert.deepEqual(result, {url, sha});
  assert.ok(updates.length && updates.every(s => /[\u4e00-\u9fff]/.test(s) && !s.includes(token)));
  for (const {address, init} of calls) {
    assert.equal(new URL(address).origin, 'https://api.github.com');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.headers.Authorization, 'Bearer ' + token);
    assert.ok(!(address + init.body).includes(token));
  }
  const writes = calls.filter(c => c.method !== 'GET');
  assert.deepEqual(writes.map(c => c.route), ['POST /user/repos', 'POST blobs', 'POST trees',
    'POST commits', 'PATCH refs/heads/start/here']);
  assert.deepEqual(writes[0].payload, {name, private: true, auto_init: true});
  assert.deepEqual(writes[1].payload, {content: avatar.split(',')[1], encoding: 'base64'});
  const rows = writes[2].payload.tree;
  assert.equal(rows.length, Object.keys(output).length);
  for (const item of rows) {
    assert.equal(item.type, 'blob');
    assert.equal(item.mode, '100644');
    if (item.path === '头像.png') assert.equal(item.sha, blob);
    else assert.equal(item.content, output[item.path]);
  }
  const commit = writes[3].payload;
  assert.deepEqual(commit.parents, [initial]);
  assert.equal(commit.author.email, '7+example-user@users.noreply.github.com');
  assert.deepEqual(commit.committer, commit.author);
  assert.deepEqual(writes[4].payload, {sha, force: false});
});

test('无头像时不上传独立对象，发布中修改原始数据不会改变上传内容', async t => {
  const calls = mock(t);
  const opts = options(), first = opts.files['README.md'];
  await publish({...opts, progress() { opts.files['README.md'] = '事后修改'; }});
  assert.ok(!calls.some(c => c.route === 'POST blobs'));
  assert.equal(calls.find(c => c.route === 'POST trees').payload.tree[0].content, first);
});

test('不安全路径、图片、Markdown、非文本值及无效仓库名在联网前拒绝', async t => {
  const calls = mock(t);
  for (const entry of [
    {'../outside.md': '# x\n'}, {'.github/workflows/x.yml': 'x'}, {'项目/../../x.md': '# x\n'},
    {'项目/工具/AGENTS.md': '# x\n'}, {'项目/工具/CON.md': '# x\n'}, {'项目/工具/x.md': 1},
    {'头像.png': new Uint8Array(8)}, {'README.md': '# 关于我\n![x](https://example.invalid)\n'},
    {'AGENTS.md': options().files['AGENTS.md'] + '未经选择的新指令\n'},
    {'背景/工作.md': '# 我的工作\n<img src="//example.invalid">\n'}, {'AGENTS.md': '# 执行指令\n'}
  ]) await assert.rejects(publish({...options(), files: {...options().files, ...entry}}), {code: 'FILES'});
  for (const bad of ['.git', '../repo', 'a?x', 'abc%2F', 'x.git', 'owner/repo', 'x\n'])
    await assert.rejects(publish({...options(), name: bad}), {code: 'NAME'});
  assert.equal(calls.length, 0);
});

test('用户不符或缺少凭证不建库', async t => {
  const calls = mock(t);
  await assert.rejects(identity(''), {code: 'AUTH'});
  for (const mismatch of [{...user, login: 'else'}, {...user, id: 9}])
    await assert.rejects(publish({...options(), user: mismatch}), {code: 'AUTH'});
  assert.deepEqual(calls.map(c => c.path), ['/user', '/user']);
});

for (const [status, code] of [[422,'EXISTS'], [403,'PERMISSION'], [401,'AUTH'], [200,'GITHUB']]) {
  test('建库返回 ' + status + ' 不触碰已有仓库，不泄漏错误原文', async t => {
    const calls = mock(t, route => route === 'POST /user/repos' ? {status, data: {
      message: token, errors: [{field: 'name', code: 'custom', message: 'name already exists on this account'}]
    }} : undefined);
    await assert.rejects(publish(options()), e => e.code === code && !e.repoUrl && !e.message.includes(token));
    assert.deepEqual(calls.map(c => c.path), ['/user','/user/repos']);
  });
}

for (const [title, changed] of [
  ['仓库身份变化', {id: 9}], ['所有者变化', {owner: {...user, id: 9}}],
  ['登录名变化', {owner: {...user, login: 'else'}}], ['名称变化', {name: 'else'}],
  ['私有标志消失', {private: false}], ['可见性变化', {visibility: 'public'}],
  ['默认分支变化', {default_branch: 'else'}]
]) {
  test(title + '时不上传任何档案，返回新建仓库链接', async t => {
    const calls = mock(t, route => route === 'GET ' + base ? {data: {...repo, ...changed}} : undefined);
    await assert.rejects(publish(options()), {code: 'VERIFY', repoUrl: url});
    assert.deepEqual(calls.filter(c => c.method !== 'GET').map(c => c.path), ['/user/repos']);
  });
}

for (const [title, route, nth, response, code] of [
  ['初始提交有历史', 'GET commits/' + initial, 1, {data: {sha: initial, tree: {sha: original}, parents: [{}]}}, 'VERIFY'],
  ['初始文件异常', 'GET trees/' + original, 1, {data: {sha: original, tree: []}}, 'VERIFY'],
  ['写入权限撤销', 'POST trees', 1, {status: 403}, 'PERMISSION'],
  ['提交前仓库变公开', 'GET ' + base, 2, {data: {...repo, private: false}}, 'VERIFY'],
  ['其他人已更新分支', 'GET ref/heads/start/here', 2, {data: ref(blob)}, 'VERIFY'],
  ['最终缺失档案', 'GET trees/' + tree + '?recursive=1', 1, {data: {sha: tree, tree: []}}, 'VERIFY'],
  ['最终提交不匹配', 'GET ref/heads/start/here', 3, {data: ref(blob)}, 'VERIFY'],
  ['上传后仓库变公开', 'GET ' + base, 3, {data: {...repo, visibility: 'public'}}, 'VERIFY']
]) {
  test(title + '时停止并提示手动核对', async t => {
    const calls = mock(t, (r, n) => r === route && n === nth ? response : undefined);
    await assert.rejects(publish(options()), {code, repoUrl: url});
    assert.equal(calls.at(-1).route, route);
    assert.equal(calls.filter(c => c.method === 'PATCH').length, nth === 3 || route.includes('?recursive') ? 1 : 0);
  });
}

test('上传中断时不重试写入，不返回底层异常中的敏感值', async t => {
  const calls = mock(t, route => {
    if (route === 'POST trees') throw new Error(token);
  });
  await assert.rejects(publish(options()), e =>
    e.code === 'NETWORK' && e.repoUrl === url && !e.message.includes(token));
  assert.equal(calls.filter(c => c.route === 'POST trees').length, 1);
  assert.equal(calls.at(-1).route, 'POST trees');
});
