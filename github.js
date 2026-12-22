'use strict';
// Temporary in-memory GitHub App authorization for the published editor.
window.MeCloud = function MeCloud({archive, checked}) {

  const $ = id => document.getElementById(id);
  const config = window.MeGitHub;
  const disabled = {reset(){},changed(){},inspect(){}};
  if (!config?.clientId || ![config.home, config.home + 'index.html'].includes(location.origin + location.pathname)) return disabled;
  if (!window.isSecureContext || !window.crypto?.subtle || !window.BroadcastChannel) {
    $('offline').querySelector('p').textContent = '当前浏览器不支持安全登录。请用新版浏览器打开本站，或下载 ZIP。';
    return disabled;
  }
  $('offline').hidden = true;
  $('cloud').hidden = false;
  const action = $('githubAction');
  const name = $('repoName');
  const status = $('cloudStatus');
  const link = $('repoLink');
  const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
  let token = '', user = null, pending = null, expiry, upload = false;
  let mode = 'login', result = false, generation = 0;

  function render(message = '', error = false) {
    const ready = mode === 'ready';
    const busy = mode === 'waiting' || mode === 'check';
    $('cloud').dataset.connected = String(ready);
    $('activeAccount').hidden = !user;
    $('account').textContent = user ? '@' + user.login : '';
    $('disconnect').disabled = upload;
    $('explain').textContent = result ? '上传完成。之后修改本页不会自动同步。' :
      ready ? '只会新建私有仓库，重名时不会覆盖。' :
      '首次安装请选择个人账号。「仅选择存储库」需要至少选一个已有仓库，建议选空私库。';
    $('repoLabel').hidden = !ready;
    name.disabled = upload;
    action.hidden = result;
    action.disabled = busy || upload;
    action.textContent = upload ? '正在上传…' : busy ? '正在连接…' :
      ready ? '创建私有仓库并上传' : mode === 'install' ? '在 GitHub 安装应用' : '登录 GitHub';
    $('cancelGithub').hidden = !busy;
    $('checkInstall').hidden = !(mode === 'install' || (mode === 'waiting' && user));
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  function forget() {
    clearTimeout(expiry);
    token = '';
    user = null;
    mode = 'login';
    generation++;
    if (pending) {
      pending.stop();
      pending = null;
    }
  }
  function clearLink() {
    result = false;
    link.hidden = true;
    link.removeAttribute('href');
    link.textContent = '';
  }
  function reset() {
    if (upload) return;
    forget();
    clearLink();
    name.value = 'my-ai-profile';
    render();
  }
  function expire() {
    if (!upload) {
      forget();
      render('本次连接已过期，请重新登录。');
    }
  }
  function showLink(url,label) {
    link.href = url;
    link.textContent = label + ' · ' + url.slice('https://github.com/'.length);
    link.hidden = false;
  }
  function failure(text) {
    forget();
    render(text,true);
  }

  async function exchange(code, verifier) {
    const response = await fetch(config.exchange,{
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code,verifier}), redirect:'error', cache:'no-store',
      credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(22000)
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (typeof data.token !== 'string' || !data.token.startsWith('ghu_')) throw new Error();
    return data.token;
  }

  // Only inspect this app's installations. Never list repository contents.
  async function installed(access, account) {
    const response = await fetch('https://api.github.com/user/installations?per_page=100', {
      headers:{Authorization:'Bearer ' + access,Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2026-03-10'},
      redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',
      signal:AbortSignal.timeout(18000)
    });
    if (!response.ok) throw new Error();
    const data = await response.json();
    return data.installations.some(item => item.account?.id === account.id &&
      item.app_slug === config.slug && !item.suspended_at &&
      item.permissions?.contents === 'write' && item.permissions?.repository_creation === 'write');
  }

  async function recheck() {
    if (!user || upload) return;
    if (pending) pending.stop();
    pending = null;
    const attempt = ++generation;
    mode = 'check';
    render('正在确认个人账号的安装权限…');
    try {
      let enabled = await installed(token,user);
      if (!enabled && attempt === generation) {
        await new Promise(resolve => setTimeout(resolve,1300));
        if (attempt !== generation) return;
        enabled = await installed(token,user);
      }
      if (attempt !== generation) return;
      mode = enabled ? 'ready' : 'install';
      render(enabled ? '' : '还没检测到当前个人账号的安装权限。如果刚刚安装，请稍后再检查。');
    } catch {
      if (attempt === generation) failure('未能检查权限，请确认网络后重新登录。');
    }
  }

  // Only a one-time code and a random state cross the popup boundary.
  // The profile, token and PKCE verifier never enter URLs or browser storage.
  function listen(state, installing, verifier) {
    const channel = new BroadcastChannel('me-md-connect-' + state);
    // A setup redirect may lack state. It can only ask the original tab to
    // re-read GitHub permissions. It cannot supply a user, token or target.
    const wake = installing ? new BroadcastChannel('me-md-setup-check') : null;
    const attempt = generation;
    let accepted = false;
    const timer = setTimeout(() => {
      if (generation === attempt) failure('连接超时，档案还在本页。请重新登录。');
    }, 600000);
    const session = {stop(){
      clearTimeout(timer);
      channel.close();
      wake?.close();
    }};
    pending = session;
    if (wake) wake.onmessage = ({data}) => {
      if (data === 'recheck' && generation === attempt && pending === session) recheck();
    };
    const finish = (action = 'finish',next) => {
      channel.postMessage({state,action,next});
      session.stop();
      pending = null;
    };
    channel.onmessage = async ({data}) => {
      if (generation !== attempt || pending !== session || data?.state !== state || accepted) return;
      accepted = true;
      if (data.error) {
        finish();
        failure('未完成 GitHub 授权，档案没有上传。');
        return;
      }
      if (installing) {
        finish();
        await recheck();
        return;
      }
      mode = 'check';
      render('正在确认 GitHub 账号和安装权限…');
      try {
        if (!/^[A-Za-z0-9_-]{10,256}$/.test(data.code || '')) throw new Error();
        const access = await exchange(data.code,verifier);
        if (generation !== attempt) return;
        const identity = await window.MePublish.identity(access);
        if (generation !== attempt) return;
        const enabled = await installed(access,identity);
        if (generation !== attempt) return;
        token = access;
        user = identity;
        expiry = setTimeout(expire, 15 * 60 * 1000);
        if (enabled) {
          finish();
          mode = 'ready';
          render();
        } else {
          const next = random();
          finish('install',next);
          listen(next,true);
          mode = 'waiting';
          render('请在 GitHub 为 @' + user.login + ' 安装 Me.md Profile。安装后会自动检查权限。');
        }
      } catch {
        if (generation !== attempt) return;
        finish();
        failure('未能完成 GitHub 登录。请确认网络可访问 GitHub 和登录服务，再试一次。');
      }
    };
  }

  async function connect() {
    const installing = mode === 'install' && user;
    const popup = window.open('about:blank','_blank','popup,width=700,height=780');
    if (!popup) {
      render('浏览器拦截了登录窗口。请允许本站弹出窗口后重试。',true);
      return;
    }
    popup.opener = null;
    const state = random();
    const attempt = ++generation;
    mode = 'waiting';
    render('请在 GitHub 窗口中确认授权，然后回到此页。');
    try {
      if (installing) {
        listen(state,true);
        popup.location.replace('https://github.com/apps/' + config.slug + '/installations/new?state=' + state);
        return;
      }
      const verifier = random();
      const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
      if (generation !== attempt) {popup.close();return;}
      const params = new URLSearchParams({client_id:config.clientId,redirect_uri:config.home+'connect.html',
        state,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});
      listen(state,false,verifier);
      popup.location.replace('https://github.com/login/oauth/authorize?' + params);
    } catch {
      popup.close();
      failure('登录窗口无法打开，请在新版浏览器中重试。');
    }
  }

  function lock(value) {
    upload = value;
    for (const button of document.querySelectorAll('[data-step],[data-open="drafts"],#sample')) button.disabled = value;
  }

  async function publish() {
    const files = archive();
    if (!user || !token || !files['README.md'] || !checked()) return;
    const target = name.value.trim();
    if (!/^[a-z0-9_-][a-z0-9_.-]{0,99}$/i.test(target) || /\.\.|\.$|\.git$/i.test(target)) {
      render('请使用英文字母、数字、短横线或下划线填写新仓库名。',true);
      name.focus();
      return;
    }
    clearTimeout(expiry);
    lock(true);
    clearLink();
    render('正在连接 GitHub…');
    try {
      const {url} = await window.MePublish.publish({token,user,name:target,files,progress:text=>render(text)});
      lock(false);
      forget();
      result = true;
      showLink(url,'打开私有仓库');
      render('已核对全部 ' + Object.keys(files).length + ' 个文件，仓库为私有。');
    } catch (e) {
      lock(false);
      if (e.repoUrl) showLink(e.repoUrl,'检查已创建的仓库');
      if (e.code === 'AUTH' || e.repoUrl) forget();
      else {
        if (e.code === 'PERMISSION') mode = 'install';
        expiry = setTimeout(expire, 15 * 60 * 1000);
      }
      render((e.code ? e.message : '上传未完成，请先检查 GitHub 中的仓库。') +
        (e.repoUrl ? ' 仓库已经创建，请先点下方链接核对文件。' : ''),true);
    }
  }
  action.onclick = () => {
    if (upload || pending || result) return;
    if (mode === 'ready') return publish();
    if (mode === 'login' || mode === 'install') return connect();
  };
  $('cancelGithub').onclick = $('disconnect').onclick = () => {
    forget();
    render('已清除本页的登录状态。');
  };
  $('checkInstall').onclick = recheck;
  name.oninput = () => { if (mode === 'ready') render(); };
  window.addEventListener('beforeunload',e=>{if(upload){e.preventDefault();e.returnValue=true;}});
  window.addEventListener('pagehide',forget);
  window.addEventListener('pageshow',e=>{if(e.persisted) reset();});
  render();
  return {
    reset,
    changed() { if (result || !link.hidden) {clearLink();render();} },
    inspect() { if (user && mode === 'ready') render(); }
  };
};
