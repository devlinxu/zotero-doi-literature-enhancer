# ![DOI 文献完善助手](assets/icon48.png) DOI 文献完善助手（Zotero 插件）

[![Zotero 7–10](https://img.shields.io/badge/Zotero-7--10-CC2936?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![CI](https://github.com/devlinxu/zotero-doi-literature-enhancer/actions/workflows/ci.yml/badge.svg)](https://github.com/devlinxu/zotero-doi-literature-enhancer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/devlinxu/zotero-doi-literature-enhancer?style=flat-square)](https://github.com/devlinxu/zotero-doi-literature-enhancer/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

**DOI 文献完善助手**是一款本地运行的 Zotero 插件：必要时先依据标题匹配 DOI/PMID，再补全不完整的文献记录，查询多个合法全文来源，并把可访问的 PDF 保存为 Zotero 管理的本地附件。

[English](README.md) · [重要须知](NOTICE.md) · [下载最新版](https://github.com/devlinxu/zotero-doi-literature-enhancer/releases/latest)

## 主要功能

- 优先通过 Crossref 补全文献元数据，失败时回退到 DataCite；支持标题、摘要、作者、期刊、日期、卷期页、标识符、出版者、语言和 URL。
- 对没有 DOI 的条目，通过 Crossref 和 Europe PMC 检索标题；只有标题相似度与发表年份通过严格校验后，才写入 DOI/PMID。
- 默认只填写空字段，不覆盖已有内容；覆盖模式需主动开启。
- 组合 Zotero 内置解析器、出版商页面、OpenAlex、Unpaywall、Europe PMC/PubMed Central、DOAJ 和 Semantic Scholar 查找全文。
- 下载后校验真实 PDF 文件，再保存到父条目下；默认跳过已经存在本地 PDF 的文献。
- 新导入且含 DOI、PMID 或有效标题的普通文献记录默认自动处理，批量导入会合并执行。
- 保留条目右键菜单和“工具”菜单两种手动入口。
- 如果合法可访问的 PDF 被 Cloudflare 等交互验证拦截，可打开隔离的真实 Chrome/Edge 窗口，由用户手动验证；PDF 真正加载后才会自动取回。
- 进度提示窗可以随时关闭，不会中断后台批量处理。

## 安装

1. 从 [Releases 最新版本](https://github.com/devlinxu/zotero-doi-literature-enhancer/releases/latest) 下载 `.xpi`。
2. 在 Zotero 中进入 **工具 → 插件**。
3. 点击右上角齿轮，选择 **Install Plugin From File… / 从文件安装插件**。
4. 选择下载的 `.xpi`，安装后完整重启 Zotero。

当前版本支持 Zotero 7、8、9 和 10。

## 使用方法

默认情况下，新导入且含 DOI、PMID 或有效标题的普通文献条目会自动运行。

手动处理时，选中一条或多条普通文献记录，然后使用：

- **右键 → 匹配标识符、完善信息并查找 PDF**；或
- **工具 → DOI 文献完善助手：匹配并处理选中文献**。

在 **设置 → DOI 文献完善助手** 中可以控制：自动处理、标题匹配 DOI/PMID、是否覆盖非空字段、全文来源、已有 PDF 的处理方式、浏览器人工验证、联系邮箱以及可选的 OpenAlex API key。

## 检索流程

| 用途 | 数据来源 |
| --- | --- |
| 依据标题恢复 DOI/PMID | Crossref、Europe PMC |
| DOI 元数据 | Crossref、DataCite |
| 仅有 PMID 时的元数据 | Europe PMC |
| 开放或已获授权访问的全文 | Zotero 解析器、出版商页面、OpenAlex、Unpaywall、Europe PMC/PMC、DOAJ、Semantic Scholar |
| 交互验证 | 使用隔离本地配置的 Google Chrome 或 Microsoft Edge |

插件会对候选地址去重，通过 Zotero 下载文件，检查 PDF 文件头，最后导入为本地附件。返回 HTML 错误页或 JSON 的地址不会被误当成 PDF。

### 网站人工验证

只有在普通下载全部失败，并且响应被明确识别为验证页面后，插件才会打开浏览器窗口。

1. 在弹出的 Chrome/Edge 中完成网站要求的验证。
2. 如有需要，点击出版商页面中的 **Full PDF**。
3. 浏览器收到 `application/pdf` 响应后，插件会校验并自动导入。
4. 可随时关闭验证标签页，取消当前文献并继续处理下一条。

验证最长等待 10 分钟。该过程使用独立浏览器配置，不读取日常浏览器配置中的 Cookie。

## 重要须知

- 本插件**不会**绕过付费墙、破解验证码，也不会赋予用户未获授权的访问权限。
- 出版商 PDF 可能依赖机构订阅或个人订阅；用户应自行遵守出版商条款和所在地法律。
- 外部 API、出版商页面和验证方式可能随时变化，因此无法保证每篇文献都能找到或下载全文。
- 大批量处理前建议备份 Zotero 文库；开启“覆盖已有字段”时尤其应谨慎。
- 本项目为独立开源项目，与 Zotero、Crossref、DataCite、DOI Foundation、Cloudflare 及任何出版商均无隶属关系。

完整的中英文隐私、访问和运行说明请阅读 [NOTICE.md](NOTICE.md)。

## 数据与隐私

- DOI/PMID 只会发送给相关元数据与全文服务。对没有标识符且启用了标题匹配的条目，标题和可用的发表年份会发送给 Crossref 与 Europe PMC 进行匹配。
- 可选联系邮箱会按相关服务的要求或建议发送给 Crossref、OpenAlex、Unpaywall，但不会写入文献记录。
- 邮箱和 OpenAlex key 保存在 Zotero 本地偏好设置中，不属于操作系统密钥库。
- PDF 保存到 Zotero 管理的附件目录，并遵循用户自己的 Zotero 同步设置。
- 人工验证配置保留在本机；DevTools 端口仅绑定 `127.0.0.1`，插件不会上传 Cookie 内容。

## 开发与构建

测试需要 Node.js，Windows 打包使用 PowerShell：

```powershell
npm test
npm run build
```

生成文件位于 `dist/doi-literature-enhancer-<version>.xpi`。插件没有 npm 运行时依赖。

## 反馈与贡献

欢迎在 [GitHub Issues](https://github.com/devlinxu/zotero-doi-literature-enhancer/issues) 提交可复现的问题。请提供 Zotero 版本、插件版本、DOI/PMID 或标题、尝试的数据源以及经过脱敏的错误信息。请勿公开 API key、邮箱、Cookie 或订阅凭据。

提交代码前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 许可证

Copyright © 2026 DevlinXU。源代码与项目图标采用 [MIT License](LICENSE) 发布。

