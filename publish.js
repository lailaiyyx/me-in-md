/* 只发布本次生成的档案。令牌仅用于向 GitHub API 发请求，不保存、不转发。 */
(function () {
  'use strict';

  const utf8 = new TextEncoder();
  const loginPattern = /^[A-Za-z0-9_-]{1,100}$/;
  const validId = n => Number.isSafeInteger(n) && n > 0;
  const validSha = sha => typeof sha === 'string' && /^[0-9a-f]{40}$/.test(sha);
  const error = (code, message) => Object.assign(new Error(message), {code});
  const authError = () => error('AUTH', '请重新登录 GitHub 并确认当前账号。');
  const mismatch = () => error('VERIFY', '仓库或提交状态与预期不符，已停止操作。请检查 GitHub 仓库。');
  const invalid = () => error('FILES', '档案中有不支持的路径、内容或格式，请重新生成。');

  function api(token) {
    if (typeof token !== 'string' || !/^[\x21-\x7e]+$/.test(token)) throw authError();
    return async function request(path, method = 'GET', payload) {
      const headers = {
        'Authorization': 'Bearer ' + token,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2026-03-10'
      };
      if (payload) headers['Content-Type'] = 'application/json';
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      let response, data;
      try {
        response = await fetch('https://api.github.com' + path, {
          method, headers, body: JSON.stringify(payload), signal: controller.signal,
          redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
        });
        try { data = await response.json(); } catch { /* 不展示原始响应 */ }
      } catch {
        throw error('NETWORK', '无法确认 GitHub 的响应，请先检查网络和仓库状态。');
      } finally {
        clearTimeout(timeout);
      }
      const status = response.status;
      if (status === 401) throw authError();
      if (status === 403 || status === 404)
        throw Object.assign(error('PERMISSION', '暂时无法访问仓库，请检查 GitHub 授权和访问权限。'), {status});
      if (status === 422 && path === '/user/repos') {
        const details = Array.isArray(data?.errors) ? data.errors : [];
        if (details.some(e => e?.code === 'already_exists' || /already exists|already taken/i.test(e?.message)) ||
            /already exists|already taken/i.test(data?.message))
          throw error('EXISTS', '该仓库名已被使用，请换一个名称。已有仓库不会被修改。');
        throw error('NAME', 'GitHub 拒绝创建仓库，请检查仓库名和账号限制。');
      }
      if (status === 409 || status === 422)
        throw Object.assign(mismatch(), {status});
      if (status !== (method === 'POST' ? 201 : 200) || response.redirected || !data)
        throw error('GITHUB', 'GitHub 未返回预期结果，请先检查账号和仓库状态。');
      return data;
    };
  }

  async function identity(token) {
    const {id, login} = await api(token)('/user');
    if (!validId(id) || typeof login !== 'string' || !loginPattern.test(login)) throw authError();
    return {id, login};
  }

  function segment(s) {
    return /^[\p{L}\p{M}\p{N}_. -]+$/u.test(s) && !/^[. -]|[. -]$|\.\./.test(s) &&
      s === s.normalize('NFKC') && utf8.encode(s).length <= 96 &&
      !/^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)\s*(?:\.|$)|^(?:agents(?:\.override)?|claude|skill|readme)$/i.test(s);
  }

  function avatar(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 45 || bytes.length > 2 * 1024 * 1024)
      throw invalid();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
        view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 ||
        !view.getUint32(16) || view.getUint32(16) > 512 || view.getUint32(16) !== view.getUint32(20))
      throw invalid();
    let image = false, end = false;
    for (let i = 33; i + 12 <= bytes.length;) {
      const length = view.getUint32(i), type = view.getUint32(i + 4);
      i += length + 12;
      if (type === 0x49444154 && length) image = true; // IDAT
      if (type === 0x49454e44) { end = !length && i === bytes.length; break; } // IEND
    }
    if (!image || !end) throw invalid();
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192)
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary);
  }

  // 只允许生成器使用的 Markdown 结构。用户原文中的标记已经由 MeCore 转义。
  function markdown(path, text) {
    if (typeof text !== 'string' || (!text.startsWith('# ') && path !== 'README.md') ||
        !text.endsWith('\n') || utf8.encode(text).length > 256 * 1024 ||
        /[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(text)) throw invalid();
    let raw = text.replace(/\\[\\\x60*_\[\](){}#!|~$]/g, '');
    if (path === 'README.md') {
      raw = raw.replace(/^<img align="right" src="头像\.png" width="132" alt="我的头像">\n\n/, '')
        .replace(/^<br clear="right">$/m, '')
        .replace(/\[(工作|学习|生活|目标)\]\(背景\/\1\.md\)|\[与我协作\]\(AGENTS\.md\)/g, '')
        .replace(/^- \[[^\[\]\n<>]*\]\(项目\/[\p{L}\p{M}\p{N}_%-]+\/\)$/gmu, '');
      if (!/^# (?:你好，我是 |关于我\n)/.test(raw)) throw invalid();
    } else if (path === 'AGENTS.md') {
      if (!raw.startsWith('# 我与 AI 的协作\n\n先看 [我的介绍](README.md)') ||
          raw.split('\n').slice(5).some(line => line && !line.startsWith('> ') &&
            line !== '## 我的协作偏好' && line !== '## 我的边界')) throw invalid();
      raw = raw.replace('[我的介绍](README.md)', '').replace(/^> /gm, '');
    }
    if (/[<>\[\]\x60]|:\/\//.test(raw)) throw invalid();
  }

  function snapshot(files) {
    if (!files || typeof files !== 'object') throw invalid();
    const entries = Object.entries(files), seen = new Set(), tree = [];
    if (entries.length > 97) throw invalid();
    let png;
    for (const [path, value] of entries) {
      const key = path.toUpperCase();
      if (seen.has(key)) throw invalid();
      seen.add(key);
      if (path === '头像.png') { png = avatar(value); continue; }
      if (!/^(?:README|AGENTS|背景\/(?:工作|学习|生活|目标))\.md$/.test(path)) {
        const project = /^项目\/([^/]+)\/([^/]+)\.md$/.exec(path);
        if (!project || !segment(project[1]) || !segment(project[2])) throw invalid();
      }
      markdown(path, value);
      tree.push({path, mode: '100644', type: 'blob', content: value});
    }
    if (!seen.has('README.MD') || !seen.has('AGENTS.MD')) throw invalid();
    return {tree, png};
  }

  function verify(repo, user, name, id, branch) {
    if (!validId(id) || repo.id !== id || repo.owner?.id !== user.id || repo.owner.login !== user.login ||
        repo.name !== name || repo.private !== true || repo.visibility !== 'private' ||
        typeof branch !== 'string' || !branch || branch !== repo.default_branch ||
        branch.split('/').some(part => !part || part.startsWith('.') || part.includes('..') ||
          /[\u0000-\u0020\u007f\\~^:?*\[\x23%]/.test(part))) throw mismatch();
  }

  function verifyFiles(result, sha, expected) {
    if (result.sha !== sha || result.truncated || !Array.isArray(result.tree)) throw mismatch();
    const missing = new Map(expected.map(file => [file.path, file]));
    for (const file of result.tree) {
      if (file.type === 'tree') continue;
      const original = missing.get(file.path);
      if (!original || file.type !== 'blob' || file.mode !== '100644' ||
          (original.sha ? file.sha !== original.sha : file.size !== utf8.encode(original.content).length))
        throw mismatch();
      missing.delete(file.path);
    }
    if (missing.size) throw mismatch();
  }

  async function ready(read) {
    for (const delay of [0, 400, 800, 1600, 3200, 4800]) {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      try { return await read(); }
      catch (e) { if (![404, 409].includes(e.status) || delay === 4800) throw e; }
    }
  }

  async function publish({token, user, name, files, progress = () => {}}) {
    if (typeof name !== 'string' || !/^[a-z0-9_-][a-z0-9_.-]{0,99}$/i.test(name) ||
        /\.\.|\.$|\.git$/i.test(name)) throw error('NAME', '请检查仓库名，使用英文字母、数字、短横线或下划线。');
    const {tree, png} = snapshot(files);
    const expected = {id: user?.id, login: user?.login};
    progress('正在核对 GitHub 账号…');
    const current = await identity(token);
    if (current.id !== expected.id || current.login !== expected.login) throw authError();
    const request = api(token);
    const base = '/repos/' + current.login + '/' + name;
    const url = 'https://github.com/' + current.login + '/' + name;
    progress('正在新建私有仓库…');
    // 创建失败绝不回退到读取或更新同名仓库，也不自动重试写请求。
    const repo = await request('/user/repos', 'POST', {name, private: true, auto_init: true});
    try {
      const {id, default_branch: branch} = repo;
      const check = value => verify(value, current, name, id, branch);
      check(repo);
      const git = (path, ...args) => request(base + '/git/' + path, ...args);
      const ref = 'heads/' + branch.split('/').map(encodeURIComponent).join('/');
      function head(value) {
        if (value.ref !== 'refs/heads/' + branch || value.object?.type !== 'commit' ||
            !validSha(value.object.sha)) throw mismatch();
        return value.object.sha;
      }
      progress('正在确认私有状态和初始提交…');
      const initial = head(await ready(() => git('ref/' + ref)));
      const root = await ready(() => git('commits/' + initial));
      if (root.sha !== initial || !Array.isArray(root.parents) || root.parents.length ||
          !validSha(root.tree?.sha)) throw mismatch();
      const original = await ready(() => git('trees/' + root.tree.sha));
      if (original.sha !== root.tree.sha || original.truncated || original.tree?.length !== 1 ||
          original.tree[0].path !== 'README.md' || original.tree[0].type !== 'blob' ||
          original.tree[0].mode !== '100644') throw mismatch();
      check(await ready(() => request(base)));

      progress('正在上传档案…');
      if (png) {
        const blob = await git('blobs', 'POST', {content: png, encoding: 'base64'});
        if (!validSha(blob.sha)) throw mismatch();
        tree.push({path: '头像.png', mode: '100644', type: 'blob', sha: blob.sha});
      }
      const result = await git('trees', 'POST', {base_tree: root.tree.sha, tree});
      if (!validSha(result.sha)) throw mismatch();
      const author = {name: current.login, email: current.id + '+' + current.login + '@users.noreply.github.com'};
      const commit = await git('commits', 'POST', {
        message: '添加我的 AI 档案', tree: result.sha, parents: [initial], author, committer: author
      });
      if (!validSha(commit.sha) || commit.tree?.sha !== result.sha ||
          commit.parents?.length !== 1 || commit.parents[0].sha !== initial) throw mismatch();
      progress('正在核对仓库并保存提交…');
      check(await request(base));
      if (head(await git('ref/' + ref)) !== initial) throw mismatch();
      if (head(await git('refs/' + ref, 'PATCH', {sha: commit.sha, force: false})) !== commit.sha)
        throw mismatch();
      progress('正在验证文件清单、最终提交和私有状态…');
      verifyFiles(await git('trees/' + result.sha + '?recursive=1'), result.sha, tree);
      if (head(await git('ref/' + ref)) !== commit.sha) throw mismatch();
      check(await request(base));
      return {url, sha: commit.sha};
    } catch (e) {
      e.repoUrl = url;
      throw e;
    }
  }

  const apiSurface = Object.freeze({identity, publish});
  if (typeof module !== 'undefined' && module.exports) module.exports = apiSurface;
  if (typeof window !== 'undefined') window.MePublish = apiSurface;
})();
