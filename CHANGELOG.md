# Changelog

## 0.6.0 — 2026-11-27

- Added strict title-based DOI and PMID recovery through Crossref and Europe PMC for records without a DOI.
- Added title normalization, similarity scoring, year validation, and ambiguity rejection to reduce false matches.
- Added PMID-only metadata and full-text retrieval through Europe PMC and Semantic Scholar.
- Extended automatic and manual processing to records containing a title or PMID but no DOI.
- Added a default-enabled setting to control title-based identifier lookup.
- Fixed preference checkboxes, email, and API key values not persisting after the settings pane was closed.
- Added native Zotero preference bindings plus explicit save fallbacks for Zotero 7–10.
- Added a regression test that closes and reopens a simulated preference pane.

## 0.5.1 — 2026-11-27

- Added automatic processing for newly imported DOI records.
- Preserved manual context-menu and Tools-menu processing.
- Added Crossref/DataCite metadata enrichment and multi-source lawful PDF discovery.
- Added validated local PDF attachment import and existing-PDF checks.
- Added optional manual Cloudflare/reCAPTCHA verification through an isolated real Chrome/Edge session.
- Fixed Zotero JAR loading on Windows by flattening runtime files in the XPI.
- Added project artwork, bilingual documentation, privacy notices, and GitHub release metadata.

