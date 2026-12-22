(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const all = query => [...document.querySelectorAll(query)];
  const keys = ['name', 'bio', 'preferences', 'work', 'life', 'learn', 'goals', 'boundaries'];
  const projectKeys = ['title', 'category', 'status', 'body'];
  const panes = ['profile', 'projects', 'export'];
  const { parse, prompt, example } = window.MeIntake;
  const { files, zip, scan, brief } = window.MeCore;
  // 使用内嵌插图，离线从 file:// 打开时也能安全绘制到画布。
  const cat = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent($('cat').innerHTML);
  $('pickCat').querySelector('img').src = cat;
  let step = 0, editing = -1, timer, avatar = '', projects = [], isSample = false, dirty = false;
  let archive = {};

  function element(tag, value, className) {
    const el = document.createElement(tag);
    el.textContent = value;
    if (className) el.className = className;
    return el;
  }

  function model() {
    const data = Object.fromEntries(keys.map(k => [k, $(k).value.trim()]));
    return {...data, avatar, projects};
  }

  function filled(data = model()) {
    return keys.some(k => data[k]) || !!data.avatar || data.projects.length > 0;
  }

  function notice(text) {
    const toast = $('toast');
    toast.textContent = text;
    if (toast.showPopover && !toast.matches(':popover-open')) toast.showPopover();
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (toast.hidePopover) toast.hidePopover();
      toast.textContent = '';
    }, 3200);
  }

  function openDialog(id) {
    const modal = $(id);
    modal.querySelectorAll('.error').forEach(m => m.textContent = '');
    modal.showModal();
    modal.scrollTop = 0;
  }

  let initialProject = '';
  const projectValues = () => JSON.stringify(projectKeys.map(k => $(k).value));
  function pending(dialog) {
    return dialog.open && ((dialog.id === 'project' && projectValues() !== initialProject) ||
      (dialog.id === 'importer' && !!$('json').value.trim()));
  }
  all('dialog').forEach(dialog => {
    const close = element('button', '×', 'close');
    close.setAttribute('aria-label', '关闭');
    close.onclick = () => {
      if (pending(dialog) && !confirm('还没有保存这次输入，确定放弃吗？')) return;
      if (dialog.id === 'importer') $('json').value = '';
      if (dialog.id === 'project') projectKeys.forEach(k => $(k).value = '');
      dialog.close();
    };
    dialog.oncancel = e => { e.preventDefault(); close.click(); };
    dialog.append(close);
  });
  $('manual').onclose = () => { $('copyText').value = ''; };
  all('[data-open]').forEach(button => button.onclick = () => openDialog(button.dataset.open));
  window.addEventListener('beforeunload', e => {
    if (!dirty && !pending($('project')) && !pending($('importer'))) return;
    e.preventDefault();
    e.returnValue = true;
  });

  async function copy(value) {
    try {
      await navigator.clipboard.writeText(value);
      notice('已复制，可以去粘贴了');
    } catch {
      $('copyText').value = value;
      openDialog('manual');
      $('copyText').select();
    }
  }

  function download(data, type, filename) {
    const url = URL.createObjectURL(new Blob([data], {type}));
    const link = document.createElement('a');
    link.download = filename;
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function preview() {
    const current = model();
    const empty = !filled(current);
    const m = empty ? example : current;
    const body = $('paperBody');
    $('previewMode').textContent = empty ? '示例预览' : isSample ? '正在编辑示例' : '实时预览';
    $('sample').hidden = !empty && !isSample;
    if (empty) {
      $('sample').replaceChildren('使用示例 ', arrowIcon.cloneNode(true));
    } else if (isSample) {
      $('sample').textContent = '清空示例';
    }
    $('previewNote').textContent = empty ? '这是虚构示例，开始填写后会换成你的内容。' :
      '这里是档案摘要，「导出」可查看文件全文。';
    $('portraitImage').hidden = !empty && !m.avatar;
    $('portraitImage').alt = empty ? '示例头像' : '我的头像';
    $('portraitImage').src = m.avatar || cat;
    $('displayName').textContent = m.name || '关于我';
    body.replaceChildren();
    const shorten = (s, n) => [...s].length <= n ? s : [...s].slice(0,n).join('') + '…';
    if (m.bio) body.append(element('p', shorten(m.bio, 125)));
    for (const [key, title] of [['preferences','与我协作'],['goals','近期目标'],['boundaries','个人边界']]) {
      if (m[key]) body.append(element('h3', title), element('p', shorten(m[key], 95), key === 'preferences' ? 'note' : ''));
      if (empty) break;
    }
    if (!empty) {
      const sections = [['work','工作'],['life','生活'],['learn','学习']].filter(([k]) => m[k]);
      if (sections.length) {
        body.append(element('h3','更多背景'));
        for (const [k, label] of sections) body.append(element('p',label + ' · ' + shorten(m[k], 40)));
      }
    }
    if (m.projects.length) body.append(element('h3','项目经历'));
    for (const item of m.projects.slice(0,4)) {
      const row = element('div', '', 'pRow');
      row.append(element('span',shorten(item.title, 23)));
      if (item.status) row.append(element('small',item.status,item.status === '已完成' ? 'done' : ''));
      body.append(row);
    }
    if (m.projects.length > 4) body.append(element('small', '还有 ' + (m.projects.length - 4) + ' 个项目'));
    $('projectCount').textContent = m.projects.length + ' 个项目';
    $('myPhoto').hidden = !avatar;
    if (avatar) $('myPhoto').src = avatar;
    else $('myPhoto').removeAttribute('src');
    $('addPhoto').hidden = !!avatar;
    $('removeAvatar').hidden = !avatar;
    $('save').disabled = !filled(current);
    $('clear').disabled = !filled(current);
  }

  function change() {
    github.changed();
    dirty = filled();
    preview();
  }

  function go(next, focus = true) {
    if (next === 2 && !filled()) {
      notice('先写一点关于自己的内容，或点击「使用示例」');
      return;
    }
    step = next;
    panes.forEach((id,n) => $(id).hidden = n !== step);
    all('#steps button').forEach((b,n) => {
      if (n === step) b.setAttribute('aria-current', 'step');
      else b.removeAttribute('aria-current');
    });
    if (step === 1) list();
    if (step === 2) inspect();
    else {
      archive = {};
      $('filePicker').replaceChildren();
      $('source').textContent = '';
      $('png').removeAttribute('src');
    }
    if (focus) {
      const top = $('steps').getBoundingClientRect().top;
      if (top < 0 || top > innerHeight * .42) $('steps').scrollIntoView({block:'start'});
      document.querySelector('[aria-current="step"]').focus({preventScroll:true});
    }
  }
  all('[data-step]').forEach(button => button.onclick = () => go(Number(button.dataset.step)));
  keys.forEach(k => $(k).oninput = change);

  function replace(data, source) {
    if (filled() && !confirm('这会替换当前名片、头像和全部项目。未下载的修改会丢失，确定继续吗？')) return false;
    keys.forEach(k => $(k).value = data[k] || '');
    avatar = data.avatar || '';
    projects = (data.projects || []).map(p => ({...p}));
    github.reset();
    isSample = source === 'sample';
    dirty = source === 'ai';
    all('.pane details').forEach(d => d.open = false);
    $('json').value = '';
    $('projectList').replaceChildren();
    projectKeys.forEach(k => $(k).value = '');
    $('copyText').value = '';
    preview();
    go(0);
    return true;
  }
  $('sample').onclick = async () => {
    if (isSample) return replace({}, 'clear');
    const picture = await square(cat).catch(() => '');
    if (!filled() && replace({...example, avatar:picture}, 'sample')) notice('已载入虚构示例，可以随意试改');
  };
  $('prompt').textContent = prompt;
  $('copyPrompt').onclick = () => copy(prompt);
  $('copyAvatar').onclick = () => copy($('avatarPrompt').textContent);
  $('copyRead').onclick = () => copy($('readPrompt').textContent);

  $('apply').onclick = () => {
    try {
      const data = parse($('json').value);
      if (!replace(data,'ai')) return;
      $('importer').close();
      notice('已导入，记得核对折叠的背景和 ' + projects.length + ' 个项目');
    } catch (err) { $('importError').textContent = err.message; }
  };

  async function square(src) {
    const img = new Image();
    img.src = src;
    await img.decode();
    const size = Math.min(img.naturalWidth, img.naturalHeight);
    if (!size || img.naturalWidth * img.naturalHeight > 50000000) throw new Error();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (img.naturalWidth - size)/2, (img.naturalHeight - size)/2, size, size, 0, 0, 512, 512);
    return canvas.toDataURL('image/png');
  }

  let avatarVersion = 0;
  async function choose(src) {
    const version = ++avatarVersion;
    try {
      const result = src ? await square(src) : '';
      if (version !== avatarVersion || !$('portrait').open) return;
      avatar = result;
      change();
      $('portrait').close();
    } catch { $('photoError').textContent = '无法读取图片，请换一张小一些的 PNG 或 JPG。'; }
  }
  $('portrait').onclose = () => avatarVersion++;
  $('pickCat').onclick = () => choose(cat);
  $('pickPicture').onclick = () => $('picture').click();
  $('removeAvatar').onclick = () => choose('');
  $('picture').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024 || !['image/jpeg','image/png','image/webp'].includes(file.type)) {
      $('photoError').textContent = '请选择 8 MB 以内的 PNG、JPEG 或 WebP。';
      return;
    }
    const url = URL.createObjectURL(file);
    try { await choose(url); } finally { URL.revokeObjectURL(url); }
  };

  function edit(index) {
    editing = index;
    $('projectHeading').textContent = index < 0 ? '添加项目' : '编辑项目';
    projectKeys.forEach(k => $(k).value = projects[index]?.[k] || '');
    initialProject = projectValues();
    openDialog('project');
    $('title').focus();
  }
  $('addProject').onclick = () => edit(-1);
  $('saveProject').onclick = () => {
    const item = Object.fromEntries(projectKeys.map(k => [k,$(k).value.trim()]));
    if (!item.title) {
      $('projectError').textContent = '请先写一个项目名。';
      $('title').focus();
      return;
    }
    if (item.category && !/^[\p{L}\p{N}][\p{L}\p{N}\p{M} _+·#&（）()-]*$/u.test(item.category)) {
      $('projectError').textContent = '请用文字或数字开头的简单分类名，例如「创作」。';
      return;
    }
    item.category ||= '其他';
    if (editing < 0) projects.push(item);
    else projects[editing] = item;
    $('project').close();
    list();
    change();
  };

  function list() {
    const container = $('projectList');
    container.replaceChildren();
    $('amount').textContent = projects.length + ' / 80';
    $('addProject').disabled = projects.length >= 80;
    $('finish').textContent = projects.length ? '预览并导出' : '跳过并导出';
    if (!projects.length) {
      const empty = element('div', '', 'empty');
      const add = element('button','添加第一个项目','outline');
      add.onclick = () => edit(-1);
      empty.append(element('h3','从一件做过的事开始'),element('p','一本小册子、一次调研、一个还在打磨的点子。'),add);
      container.append(empty);
    }
    projects.forEach((item, i) => {
      const row = element('div', '', 'row record');
      const info = element('div', '');
      info.append(element('strong',item.title),element('small',[item.category,item.status].filter(Boolean).join(' · ')));
      const update = element('button','编辑');
      const remove = element('button','删除','danger');
      update.onclick = () => edit(i);
      remove.onclick = () => {
        if (!confirm('从本页移除「' + item.title + '」？已下载的文件和 GitHub 仓库不会改变。')) return;
        projects.splice(i,1);
        list();
        change();
      };
      row.append(info,update,remove);
      container.append(row);
    });
  }

  function filePreview() {
    const value = archive[$('filePicker').value];
    const text = typeof value === 'string';
    $('source').hidden = !text;
    $('png').hidden = text;
    $('source').textContent = text ? value : '';
    if (!text) $('png').src = avatar;
  }
  $('filePicker').onchange = filePreview;
  function inspect() {
    const data = model();
    archive = files(data);
    github.inspect();
    const names = Object.keys(archive);
    $('fileCount').textContent = '查看全部 ' + names.length + ' 个文件';
    $('filePicker').replaceChildren(...names.map(name => new Option(name,name)));
    filePreview();
    const hits = scan(data);
    $('warning').classList.toggle('caution', !!hits.length);
    $('warning').textContent = hits.length ?
      '可能含有' + hits.join('、') + '。建议先返回编辑，去掉不想分享的信息。' :
      '未发现常见敏感格式。分享前仍请检查姓名、头像、私密经历和他人信息。';
    $('brief').disabled = !brief(data);
  }

  function checked() {
    const hits = scan(model());
    return !hits.length || confirm('可能含有' + hits.join('、') + '。已确认这些内容可以保留吗？');
  }

  $('brief').onclick = () => { if (checked()) copy(brief(model())); };
  $('download').onclick = () => {
    if (!checked()) return;
    try {
      download(zip(archive),'application/zip','my-ai-profile.zip');
      notice('已生成 ZIP。如需下次接着编辑，请另存草稿。');
    } catch (err) { notice(err.message); }
  };

  $('save').onclick = () => {
    download(JSON.stringify(model(),null,2),'application/json','me-draft.json');
    $('drafts').close();
    notice('已请求下载，请在离开前确认草稿已保存');
  };
  $('clear').onclick = () => { if (replace({}, 'clear')) $('drafts').close(); };
  $('load').onclick = () => $('draft').click();
  $('draft').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 8 * 1024 * 1024) throw new Error('草稿超过 8 MB，请检查文件。');
      const text = await file.text();
      let raw;
      try { raw = JSON.parse(text); } catch { throw new Error('请选择完整的 JSON 草稿。'); }
      const hasAvatar = typeof raw?.avatar === 'string' && /^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(raw.avatar);
      const avatarOnly = hasAvatar && !keys.some(k => raw[k]) && !raw.projects?.length;
      const data = avatarOnly ? {projects:[]} : parse(text);
      if (hasAvatar) {
        try { data.avatar = await square(raw.avatar); }
        catch { throw new Error('无法读取草稿里的头像，请检查原文件。'); }
      }
      if ($('drafts').open && replace(data,'draft')) {
        $('drafts').close();
        notice('已打开本地草稿');
      }
    } catch (err) { $('draftError').textContent = err.message; }
  };

  const github = window.MeCloud({ archive: () => archive, checked });
  const arrowIcon = $('sample').querySelector('svg');
  preview();
  go(0,false);
})();
