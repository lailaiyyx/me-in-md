(() => {
  'use strict';
  const args = new URLSearchParams(location.search);
  history.replaceState(null, '', location.pathname);
  const status = document.getElementById('state');
  document.getElementById('close').onclick = () => window.close();
  const state = args.get('state') || '';
  if (!state && !args.has('code') && ['install','update'].includes(args.get('setup_action')) &&
      'BroadcastChannel' in window) {
    const wake = new BroadcastChannel('me-md-setup-check');
    wake.postMessage('recheck');
    wake.close();
    status.textContent = '请返回原来的 Me.md 页面，确认账号和上传内容。';
    window.close();
    return;
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(state) || !('BroadcastChannel' in window)) {
    status.textContent = '请返回发起登录的 Me.md 页面，点击检查权限或重新登录。';
    return;
  }
  // The original tab owns the PKCE verifier and is the only page that can redeem the code.
  const channel = new BroadcastChannel('me-md-connect-' + state);
  const timeout = setTimeout(() => {
    channel.close();
    status.textContent = '没有找到原来的页面，请关闭此页，返回 Me.md 重试。';
  }, 45000);
  channel.onmessage = ({data}) => {
    if (data?.state !== state || !['install','finish'].includes(data.action)) return;
    clearTimeout(timeout);
    channel.close();
    if (data.action === 'install' && /^[A-Za-z0-9_-]{43}$/.test(data.next)) {
      status.textContent = '请在 GitHub 选择个人账号，尽量缩小仓库授权范围。';
      location.replace('https://github.com/apps/' + window.MeGitHub.slug + '/installations/new?state=' + data.next);
    } else {
      status.textContent = '请返回原来的 Me.md 页面，确认账号和上传内容。';
      window.close();
    }
  };
  channel.postMessage({state,code:args.get('code'),setup:args.get('setup_action'),error:!!args.get('error')});
})();
