# Me.md

把常常要向 AI 解释的事写一次，整理成一份可以反复用的个人档案。**试用、编辑和下载都不用登录。**

## [打开 Me.md](https://lailaiyyx.github.io/me-in-md/)

比如，你每次请 AI 安排周末骑行，都要补一句“往返别超过 15 公里，我想看鸟，顺路吃个早饭”。把这句话记进生活档案，下次把这段背景发给 AI，就能直接问“这周六早上，骑去河边还是公园？”

[![Me.md 的编辑页与虚构示例预览](preview.png)](https://lailaiyyx.github.io/me-in-md/)

## 从一句话开始

可以直接填几句，也可以点「用 AI 整理」，让自己的 AI 根据你授权的简历或聊天提取信息，再把它返回的 JSON 文本粘贴回来。核对经历和分工，按需添加头像、项目和进度。每个项目会单独保存为一篇文档。

点「导出」可以下载 ZIP，或点「复制给 AI」复制全部文字。**AI 不会自动跨对话读取档案。** 新对话里可以粘贴相关内容，或把文件加入支持读取资料的 AI 项目。

## 保存到自己的 GitHub 私有仓库

1. 打开 [Me.md 在线版](https://lailaiyyx.github.io/me-in-md/)，点「导出」→「登录 GitHub」。
2. 首次使用时，在 GitHub 选择**个人账号**安装 [Me.md Profile](https://github.com/apps/me-md-profile)。建议选 **Only select repositories（仅选择存储库）**。GitHub 要求至少选一个已有仓库，应用会获得其内容读写权限。没有合适的仓库时，可以先[新建一个空私库](https://github.com/new?name=me-md-access&visibility=private)供安装时选择。安装后会自动检查权限，未自动返回时可点「已安装，检查权限」。
3. 核对账号、文件和头像。新仓库默认名为 `my-ai-profile`，可以修改。点「创建私有仓库并上传」，完成后点链接直达新仓库。

遇到同名仓库，Me.md 不会覆盖它。上传中断时，先到 GitHub 检查仓库是否已创建、文件是否齐全，再决定是否重试。

### 权限与隐私

- GitHub App 在你选定的范围内获得创建仓库、读写内容和读取元数据的权限。登录服务只负责交换授权码，档案由浏览器直接上传到 GitHub。
- 「断开连接」会清除本页的访问令牌。如需调整 GitHub 端的权限，可以[管理安装范围](https://github.com/settings/installations)或[撤销授权](https://github.com/settings/apps/authorizations)。
- 草稿 `.json` 包含全部填写内容和选用的头像，请只保存在本地。上传后不会自动同步。手动更新时，旧文件不会自动删除，历史版本也可能保留在提交记录中。

## 离线或手动上传

下载源码并解压，双击 `index.html` 即可离线编辑，无需安装软件。离线导出仅支持下载 ZIP 或复制给 AI。

如想手动上传，在 GitHub [新建 Private（私有）空仓库](https://github.com/new?name=my-ai-profile)。解压档案 ZIP，把包含 `README.md` 那一层的文件和子目录一起拖进 **Upload files** 页面，核对后点 **Commit changes**。
