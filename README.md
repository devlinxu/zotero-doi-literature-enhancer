# ![DOI Literature Enhancer](assets/icon48.png) DOI Literature Enhancer for Zotero

[![Zotero 7–10](https://img.shields.io/badge/Zotero-7--10-CC2936?style=flat-square&logo=zotero&logoColor=white)](https://www.zotero.org/)
[![CI](https://github.com/devlinxu/zotero-doi-literature-enhancer/actions/workflows/ci.yml/badge.svg)](https://github.com/devlinxu/zotero-doi-literature-enhancer/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/devlinxu/zotero-doi-literature-enhancer?style=flat-square)](https://github.com/devlinxu/zotero-doi-literature-enhancer/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

**DOI Literature Enhancer** is a local Zotero plugin that recovers DOI/PMID identifiers from a title when needed, enriches incomplete bibliographic records, searches multiple legitimate full-text sources, and saves an accessible PDF as a managed Zotero attachment.

[简体中文](README.zh-CN.md) · [Important notices](NOTICE.md) · [Latest release](https://github.com/devlinxu/zotero-doi-literature-enhancer/releases/latest)

## Highlights

- Completes metadata through Crossref with DataCite fallback: title, abstract, authors, journal, date, volume, issue, pages, identifiers, publisher, language, and URL.
- For records without a DOI, searches Crossref and Europe PMC by title, then accepts a DOI/PMID only after strict title-similarity and publication-year validation.
- Preserves existing non-empty fields by default; overwriting is opt-in.
- Searches Zotero's built-in resolver, publisher pages, OpenAlex, Unpaywall, Europe PMC/PubMed Central, DOAJ, and Semantic Scholar.
- Downloads, validates, and attaches real PDF files to the parent item; existing local PDFs are skipped by default.
- Automatically processes newly imported records containing a DOI, PMID, or usable title, including batched imports.
- Keeps the manual workflow available from both the item context menu and the Tools menu.
- When a legitimate PDF is protected by Cloudflare or another interactive check, opens an isolated real Chrome/Edge window so the user can complete the verification manually; the PDF is captured only after it actually loads.
- Progress windows can be closed while background batch processing continues.

## Install

1. Download the `.xpi` from [the latest release](https://github.com/devlinxu/zotero-doi-literature-enhancer/releases/latest).
2. In Zotero, open **Tools → Plugins**.
3. Click the gear button and choose **Install Plugin From File…**.
4. Select the downloaded `.xpi`, then restart Zotero.

The current release supports Zotero 7, 8, 9, and 10.

## Usage

Newly imported regular items containing a DOI, PMID, or usable title are processed automatically by default.

For manual processing, select one or more regular items and use either:

- **Right-click → Match identifiers, enrich metadata, and find PDF**; or
- **Tools → DOI Literature Enhancer: Match and process selected items**.

Open **Settings → DOI Literature Enhancer** to control automatic processing, title-based DOI/PMID lookup, metadata overwrite behavior, full-text sources, existing-PDF handling, interactive browser verification, contact email, and an optional OpenAlex API key.

## Retrieval pipeline

| Purpose | Sources |
| --- | --- |
| DOI/PMID recovery from title | Crossref, Europe PMC |
| DOI metadata | Crossref, DataCite |
| PMID-only metadata | Europe PMC |
| Open and accessible full text | Zotero resolver, publisher landing pages, OpenAlex, Unpaywall, Europe PMC/PMC, DOAJ, Semantic Scholar |
| Interactive verification | Google Chrome or Microsoft Edge, using an isolated local profile |

Candidates are deduplicated, downloaded by Zotero, checked for a PDF signature, and then imported as a local attachment. A resolver returning an HTML error page or JSON response is not treated as a PDF.

### Interactive website verification

The browser window is opened only after ordinary retrieval fails and the response is positively identified as a challenge page.

1. Complete the website's verification in the opened Chrome/Edge window.
2. If necessary, click the publisher's **Full PDF** link.
3. Once an `application/pdf` response is received, the plugin validates and imports it automatically.
4. Close the verification tab at any time to cancel the current item and continue the batch.

The verification session waits for up to 10 minutes. It uses a separate browser profile and does not read the cookies from your everyday browser profile.

## Important notices

- This plugin does **not** bypass paywalls, defeat CAPTCHAs, or grant access to content you are not authorized to obtain.
- A publisher PDF may be available because of your institution or personal subscription. You are responsible for complying with the publisher's terms and applicable law.
- External services and publisher sites may change without notice, so retrieval cannot be guaranteed.
- Back up your Zotero library before large batch operations, especially when enabling overwrite mode.
- This independent project is not affiliated with Zotero, Crossref, DataCite, the DOI Foundation, Cloudflare, or any publisher.

Read [NOTICE.md](NOTICE.md) for the complete bilingual privacy, access, and operational notice.

## Privacy

- DOI/PMID values are sent only to the relevant metadata and full-text services. When title lookup is enabled for an identifier-less record, its title and available publication year are sent to Crossref and Europe PMC for matching.
- The optional email address is sent to Crossref/OpenAlex/Unpaywall as required or recommended by those services; it is not written into the Zotero item.
- The optional OpenAlex key and email are stored in Zotero's local preferences, not in an operating-system keychain.
- PDFs are stored in Zotero's managed attachment directory and follow your Zotero sync configuration.
- The manual verification profile remains local. Its DevTools endpoint binds only to `127.0.0.1`, and the plugin does not upload cookie contents.

## Development

Requirements: Node.js for tests and Windows PowerShell for packaging.

```powershell
npm test
npm run build
```

The built package is written to `dist/doi-literature-enhancer-<version>.xpi`. The plugin has no npm runtime dependencies.

## Contributing and support

Bug reports and reproducible resolver failures are welcome in [GitHub Issues](https://github.com/devlinxu/zotero-doi-literature-enhancer/issues). Please include the Zotero version, plugin version, DOI/PMID or title, source attempted, and a sanitized error message. Never post API keys, email addresses, cookies, or subscription credentials.

See [CONTRIBUTING.md](CONTRIBUTING.md) before submitting code.

## License

Copyright © 2026 DevlinXU. Source code and project artwork are released under the [MIT License](LICENSE).

