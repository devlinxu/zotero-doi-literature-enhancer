const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../content/core.js");

test("normalizeDOI handles DOI URLs and punctuation", () => {
  assert.equal(core.normalizeDOI(" https://doi.org/10.1000/ABC.123. "), "10.1000/abc.123");
  assert.equal(core.normalizeDOI("doi: 10.5555/a_b(2)"), "10.5555/a_b(2)");
  assert.equal(core.normalizeDOI("not a doi"), "");
});

test("PMID and title matching normalize common literature metadata variants", () => {
  assert.equal(core.normalizePMID("PMID: 39995155"), "39995155");
  assert.equal(
    core.normalizeTitle("Anti-CGRP antibodies: a study."),
    "anti cgrp antibodies a study"
  );
  assert.equal(
    core.titleSimilarity(
      "Peripherally acting anti-CGRP monoclonal antibodies attenuate cortical connectivity",
      "Peripherally acting anti CGRP monoclonal antibodies attenuate cortical connectivity."
    ),
    1
  );
});

test("strict title matching merges DOI and PMID only for an unambiguous publication", () => {
  const title = "Peripherally acting anti-CGRP monoclonal antibodies attenuate cortical resting-state connectivity in migraine patients";
  const candidates = [
    ...core.crossrefIdentifierCandidates({ message: { items: [{
      DOI: "10.1177/03331024241313377",
      title: [title],
      issued: { "date-parts": [[2025, 2]] }
    }, {
      DOI: "10.1016/j.nicl.2023.103531",
      title: ["Peripherally acting anti-CGRP monoclonal antibodies alter cortical gray matter thickness in migraine patients"],
      issued: { "date-parts": [[2023]] }
    }] } }),
    ...core.europePMCIdentifierCandidates({ resultList: { result: [{
      doi: "10.1177/03331024241313377",
      pmid: "39995155",
      title: title + ".",
      pubYear: "2025"
    }] } })
  ];
  const match = core.selectIdentifierMatch(title, candidates, "2025");
  assert.equal(match.doi, "10.1177/03331024241313377");
  assert.equal(match.pmid, "39995155");
  assert.equal(match.source, "Europe PMC");
  assert.equal(core.selectIdentifierMatch(title, candidates, "2018"), null);
});

test("short or ambiguous titles are not accepted as identifier matches", () => {
  assert.equal(core.selectIdentifierMatch("Editorial", [{
    title: "Editorial",
    doi: "10.1000/editorial",
    year: 2025
  }], 2025), null);
  assert.equal(core.selectIdentifierMatch("Migraine brain imaging study", [{
    title: "Migraine imaging study",
    doi: "10.1000/near",
    year: 2025
  }], 2025), null);
});

test("Crossref records are mapped and cleaned", () => {
  const record = core.crossrefToRecord({
    DOI: "10.1000/Test",
    title: ["<b>A useful paper</b>"],
    abstract: "<jats:p>An &amp; abstract</jats:p>",
    "container-title": ["Journal of Tests"],
    author: [{ given: "Ada", family: "Lovelace" }],
    issued: { "date-parts": [[2025, 2, 3]] },
    page: "12-20",
    link: [{ URL: "https://example.org/paper.pdf", "content-type": "application/pdf" }]
  });
  assert.equal(record.doi, "10.1000/test");
  assert.equal(record.title, "A useful paper");
  assert.equal(record.abstractNote, "An & abstract");
  assert.equal(record.date, "2025-2-3");
  assert.deepEqual(record.creators[0], {
    firstName: "Ada", lastName: "Lovelace", creatorType: "author", fieldMode: 0
  });
  assert.equal(record.links[0].url, "https://example.org/paper.pdf");
});

test("DataCite records provide metadata and content URLs", () => {
  const record = core.dataciteToRecord({ data: { attributes: {
    doi: "10.9999/DATA",
    titles: [{ title: "Dataset title" }],
    creators: [{ name: "Research Group" }],
    publicationYear: 2024,
    publisher: "Repository",
    descriptions: [{ descriptionType: "Abstract", description: "Description" }],
    contentUrl: ["https://example.org/file.pdf"]
  } } });
  assert.equal(record.title, "Dataset title");
  assert.equal(record.date, "2024");
  assert.equal(record.creators[0].fieldMode, 1);
  assert.equal(record.links[0].url, "https://example.org/file.pdf");
});

test("Europe PMC records provide PMID metadata and PDF links", () => {
  const record = core.europePMCToRecord({
    source: "MED",
    id: "39995155",
    doi: "10.1177/03331024241313377",
    title: "Matched article.",
    abstractText: "An abstract.",
    pubYear: "2025",
    journalTitle: "Cephalalgia",
    authorList: { author: [{ firstName: "Ada", lastName: "Lovelace" }] },
    fullTextUrlList: { fullTextUrl: [{ documentStyle: "pdf", url: "https://example.org/full.pdf" }] }
  });
  assert.equal(record.pmid, "39995155");
  assert.equal(record.doi, "10.1177/03331024241313377");
  assert.equal(record.url, "https://pubmed.ncbi.nlm.nih.gov/39995155/");
  assert.equal(record.links[0].contentType, "application/pdf");
  assert.equal(record.creators[0].lastName, "Lovelace");
});

test("OA resolvers are deduplicated", () => {
  const resolvers = core.resolversFromOpenAlex({
    open_access: { is_oa: true },
    best_oa_location: { pdf_url: "https://example.org/a.pdf", landing_page_url: "https://example.org/a" },
    locations: [
      { pdf_url: "https://example.org/a.pdf", landing_page_url: "https://example.org/a" },
      { landing_page_url: "https://repository.example/item", is_oa: true }
    ]
  });
  assert.equal(resolvers.length, 2);
  assert.equal(resolvers[0].accessMethod, "OpenAlex");
});

test("Cloudflare verification responses are distinguished from ordinary failures", () => {
  assert.equal(core.isCloudflareChallenge({
    status: 403,
    headers: {
      Server: "cloudflare",
      "Cf-Mitigated": "challenge",
      "Content-Type": "text/html; charset=UTF-8"
    }
  }), true);
  assert.equal(core.isCloudflareChallenge({
    status: 403,
    headers: { Server: "nginx", "Content-Type": "text/html" },
    body: "Access denied"
  }), false);
  assert.equal(core.isCloudflareChallenge({
    status: 503,
    headers: { "Content-Type": "text/html" },
    title: "Just a moment...",
    body: "Checking your browser before accessing the site"
  }), true);
  assert.equal(core.isCloudflareChallenge({
    status: 200,
    headers: { "Content-Type": "text/html" },
    body: "Complete the reCAPTCHA to continue"
  }), true);
});

test("directURLResolvers keeps only downloadable HTTP candidates", () => {
  const fn = () => {};
  const resolvers = core.directURLResolvers([
    fn,
    { pageURL: "https://example.org/article" },
    { url: "https://example.org/paper.pdf", pageURL: "https://example.org/article" },
    { url: "https://example.org/paper.pdf" },
    { url: "file:///tmp/paper.pdf" }
  ]);
  assert.deepEqual(resolvers, [{
    url: "https://example.org/paper.pdf",
    pageURL: "https://example.org/article"
  }]);
});

test("Semantic Scholar public PDF becomes a resolver", () => {
  const resolvers = core.resolversFromSemanticScholar({
    url: "https://www.semanticscholar.org/paper/123",
    openAccessPdf: { url: "https://example.org/public.pdf" }
  });
  assert.equal(resolvers.length, 1);
  assert.equal(resolvers[0].url, "https://example.org/public.pdf");
  assert.equal(core.resolversFromSemanticScholar({}).length, 0);
});

test("Europe PMC core results expose direct PDF and PMC page resolvers", () => {
  const resolvers = core.resolversFromEuropePMC({ resultList: { result: [{
    pmcid: "PMC123456",
    fullTextUrlList: { fullTextUrl: [
      { documentStyle: "pdf", url: "https://europepmc.org/articles/PMC123456/bin/paper.pdf" },
      { documentStyle: "html", url: "https://europepmc.org/article/PMC/123456" }
    ] }
  }] } });
  assert.equal(resolvers.length, 4);
  assert.equal(resolvers[0].url, "https://pmc.ncbi.nlm.nih.gov/articles/PMC123456/pdf/");
  assert.equal(resolvers[1].url, "https://europepmc.org/articles/PMC123456/bin/paper.pdf");
  assert.equal(resolvers[3].accessMethod, "PubMed Central");
});

test("Europe PMC broken render endpoints are replaced by canonical PMC PDFs", () => {
  const resolvers = core.resolversFromEuropePMC({ resultList: { result: [{
    pmcid: "PMC7171696",
    fullTextUrlList: { fullTextUrl: [
      { documentStyle: "pdf", site: "Europe_PMC", url: "https://europepmc.org/articles/PMC7171696?pdf=render" },
      { documentStyle: "html", site: "Europe_PMC", url: "https://europepmc.org/articles/PMC7171696" }
    ] }
  }] } });
  assert.equal(resolvers[0].url, "https://pmc.ncbi.nlm.nih.gov/articles/PMC7171696/pdf/");
  assert.equal(resolvers.some(resolver => /europepmc\.org\/articles\/PMC7171696\?pdf=render/i.test(resolver.url || "")), false);
});

test("upsertExtraLine preserves existing DOI unless overwrite is enabled", () => {
  assert.equal(core.upsertExtraLine("PMID: 1", "DOI", "10.1/test", false), "PMID: 1\nDOI: 10.1/test");
  assert.equal(core.upsertExtraLine("DOI: old", "DOI", "new", false), "DOI: old");
  assert.equal(core.upsertExtraLine("DOI: old", "DOI", "new", true), "DOI: new");
});
