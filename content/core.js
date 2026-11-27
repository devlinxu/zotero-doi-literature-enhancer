/* Pure data conversion helpers. This file is also exercised by the Node test suite. */
(function (global) {
  "use strict";

  function normalizeDOI(value) {
    if (!value) return "";
    let text = String(value).trim();
    try {
      text = decodeURIComponent(text);
    }
    catch (_) {}
    text = text
      .replace(/^doi\s*:\s*/i, "")
      .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
      .replace(/^urn:doi:/i, "")
      .trim();
    const match = text.match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
    if (!match) return "";
    return match[0].replace(/[\s\u00A0]+/g, "").replace(/[.,;:]+$/, "").toLowerCase();
  }

  function first(value) {
    if (Array.isArray(value)) return value.length ? value[0] : "";
    return value == null ? "" : value;
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/<\/?(?:jats:)?[^>]+>/gi, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
      .replace(/\s+/g, " ")
      .trim();
  }

  function datePartsToString(value) {
    const parts = value?.["date-parts"]?.[0] || value;
    if (!Array.isArray(parts) || !parts.length) return "";
    return parts.filter(Boolean).join("-");
  }

  function splitName(literal) {
    const text = cleanText(literal);
    if (!text) return { firstName: "", lastName: "", fieldMode: 1 };
    const comma = text.indexOf(",");
    if (comma !== -1) {
      return {
        firstName: text.slice(comma + 1).trim(),
        lastName: text.slice(0, comma).trim(),
        fieldMode: 0
      };
    }
    return { firstName: "", lastName: text, fieldMode: 1 };
  }

  function crossrefCreators(message) {
    const creators = [];
    const add = (person, creatorType) => {
      if (!person) return;
      if (person.family || person.given) {
        creators.push({
          firstName: cleanText(person.given),
          lastName: cleanText(person.family || person.name),
          creatorType,
          fieldMode: person.family ? 0 : 1
        });
      }
      else if (person.name) {
        creators.push({ ...splitName(person.name), creatorType });
      }
    };
    (message.author || []).forEach(person => add(person, "author"));
    (message.editor || []).forEach(person => add(person, "editor"));
    return creators.filter(person => person.firstName || person.lastName);
  }

  function crossrefToRecord(message) {
    message = message || {};
    const issued = message["published-print"] || message["published-online"] || message.issued || message.created;
    const links = (message.link || []).map(link => ({
      url: link.URL || link.url || "",
      contentType: link["content-type"] || "",
      intendedApplication: link["intended-application"] || ""
    })).filter(link => link.url);
    return {
      source: "Crossref",
      doi: normalizeDOI(message.DOI),
      title: cleanText(first(message.title)),
      shortTitle: cleanText(first(message["short-title"])),
      abstractNote: cleanText(message.abstract),
      publicationTitle: cleanText(first(message["container-title"])),
      journalAbbreviation: cleanText(first(message["short-container-title"])),
      volume: cleanText(message.volume),
      issue: cleanText(message.issue),
      pages: cleanText(message.page || message["article-number"]),
      date: datePartsToString(issued),
      publisher: cleanText(message.publisher),
      place: cleanText(message["publisher-location"]),
      language: cleanText(message.language),
      ISSN: cleanText(first(message.ISSN)),
      ISBN: cleanText(first(message.ISBN)),
      url: cleanText(message.URL),
      rights: cleanText(first(message.license)?.URL || first(message.license)?.url),
      archiveLocation: cleanText(message["archive"]),
      creators: crossrefCreators(message),
      links
    };
  }

  function dataciteCreators(attributes) {
    return (attributes.creators || []).map(person => {
      if (person.familyName || person.givenName) {
        return {
          firstName: cleanText(person.givenName),
          lastName: cleanText(person.familyName || person.name),
          creatorType: "author",
          fieldMode: person.familyName ? 0 : 1
        };
      }
      return { ...splitName(person.name), creatorType: "author" };
    }).filter(person => person.firstName || person.lastName);
  }

  function dataciteToRecord(payload) {
    const attributes = payload?.data?.attributes || payload?.attributes || {};
    const descriptions = attributes.descriptions || [];
    const abstract = descriptions.find(entry => /abstract/i.test(entry.descriptionType || "")) || descriptions[0];
    const container = attributes.container || {};
    const dates = attributes.dates || [];
    const issued = dates.find(entry => /issued|available|published/i.test(entry.dateType || ""));
    const identifiers = attributes.identifiers || [];
    const related = attributes.relatedIdentifiers || [];
    const contentUrls = [
      ...(attributes.contentUrl || []),
      ...identifiers.filter(entry => /url/i.test(entry.identifierType || "")).map(entry => entry.identifier),
      ...related.filter(entry => /haspart|isidenticalto|issupplementto/i.test(entry.relationType || ""))
        .map(entry => entry.relatedIdentifier)
    ].filter(Boolean);
    return {
      source: "DataCite",
      doi: normalizeDOI(attributes.doi || attributes.url),
      title: cleanText(first(attributes.titles)?.title || first(attributes.titles)),
      abstractNote: cleanText(abstract?.description),
      publicationTitle: cleanText(container.title || first(attributes.publisher)?.name),
      volume: cleanText(container.volume),
      issue: cleanText(container.issue),
      pages: cleanText(container.firstPage && container.lastPage
        ? container.firstPage + "-" + container.lastPage
        : container.firstPage),
      date: cleanText(issued?.date || attributes.published || attributes.publicationYear),
      publisher: cleanText(attributes.publisher?.name || attributes.publisher),
      language: cleanText(attributes.language),
      url: cleanText(attributes.url),
      rights: cleanText(first(attributes.rightsList)?.rights),
      creators: dataciteCreators(attributes),
      links: contentUrls.map(url => ({ url, contentType: "", intendedApplication: "" }))
    };
  }

  function dedupeResolvers(resolvers) {
    const seen = new Set();
    return (resolvers || []).filter(resolver => {
      if (!resolver || typeof resolver === "function") return Boolean(resolver);
      const key = String(resolver.url || resolver.pageURL || "").trim().replace(/^http:/i, "https:");
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function headerValue(headers, name) {
    if (!headers) return "";
    const target = String(name || "").toLowerCase();
    if (typeof headers.get === "function") {
      return String(headers.get(name) || headers.get(target) || "");
    }
    const key = Object.keys(headers).find(entry => entry.toLowerCase() === target);
    return key ? String(headers[key] || "") : "";
  }

  function isCloudflareChallenge(response) {
    response = response || {};
    const status = Number(response.status || 0);
    const headers = response.headers || {};
    const server = headerValue(headers, "server").toLowerCase();
    const mitigated = headerValue(headers, "cf-mitigated").toLowerCase();
    const ray = headerValue(headers, "cf-ray");
    const contentType = headerValue(headers, "content-type").toLowerCase();
    const text = [response.url, response.title, response.body]
      .map(value => String(value || "").toLowerCase())
      .join("\n");
    const explicitSignal = mitigated === "challenge" || [
      "cf-turnstile",
      "cloudflare",
      "checking your browser",
      "verify you are human",
      "recaptcha",
      "are you a robot",
      "unusual traffic",
      "just a moment",
      "challenge-platform"
    ].some(needle => text.includes(needle));
    const cloudflareHeaders = server.includes("cloudflare") || Boolean(ray);
    const challengeStatus = [403, 429, 503].includes(status);
    const htmlChallenge = !contentType || contentType.includes("text/html");
    return explicitSignal || (cloudflareHeaders && challengeStatus && htmlChallenge);
  }

  function directURLResolvers(resolvers) {
    return dedupeResolvers((resolvers || []).filter(resolver =>
      resolver && typeof resolver !== "function" && /^https?:\/\//i.test(String(resolver.url || ""))
    ));
  }

  function resolversFromOpenAlex(payload) {
    const work = payload || {};
    const locations = [work.best_oa_location, work.primary_location, ...(work.locations || [])].filter(Boolean);
    return dedupeResolvers(locations.flatMap(location => {
      const result = [];
      if (location.pdf_url) {
        result.push({
          url: location.pdf_url,
          pageURL: location.landing_page_url || undefined,
          articleVersion: location.version || "publishedVersion",
          accessMethod: "OpenAlex"
        });
      }
      else if (location.landing_page_url && (location.is_oa || work.open_access?.is_oa)) {
        result.push({
          pageURL: location.landing_page_url,
          articleVersion: location.version || "publishedVersion",
          accessMethod: "OpenAlex"
        });
      }
      return result;
    }));
  }

  function resolversFromUnpaywall(payload) {
    const work = payload || {};
    const locations = [work.best_oa_location, ...(work.oa_locations || [])].filter(Boolean);
    return dedupeResolvers(locations.map(location => ({
      url: location.url_for_pdf || undefined,
      pageURL: location.url_for_landing_page || undefined,
      articleVersion: location.version || "publishedVersion",
      accessMethod: "Unpaywall"
    })));
  }

  function resolversFromSemanticScholar(payload) {
    const pdf = payload?.openAccessPdf;
    if (!pdf?.url) return [];
    return [{
      url: pdf.url,
      pageURL: payload.url || undefined,
      articleVersion: "publishedVersion",
      accessMethod: "Semantic Scholar"
    }];
  }

  function resolversFromEuropePMC(payload) {
    const results = payload?.resultList?.result || [];
    const resolvers = [];
    for (const result of results) {
      const pmcid = cleanText(result?.pmcid).toUpperCase();
      if (pmcid) {
        const pageURL = "https://pmc.ncbi.nlm.nih.gov/articles/" + pmcid + "/";
        resolvers.push({
          url: pageURL + "pdf/",
          pageURL,
          articleVersion: "acceptedVersion",
          accessMethod: "PubMed Central"
        });
      }
      const fullTextURLs = result?.fullTextUrlList?.fullTextUrl || [];
      for (const entry of fullTextURLs) {
        if (!entry?.url) continue;
        if (/pdf/i.test(entry.documentStyle || "") || /\.pdf(?:$|[?#])/i.test(entry.url)) {
          // Europe PMC's render endpoint can advertise a PDF but return a 500 JSON
          // error for some author manuscripts. Prefer PMC's canonical /pdf/ route.
          if (pmcid && /^https?:\/\/(?:www\.)?europepmc\.org\/articles\/PMC\d+\?pdf=render(?:$|&)/i.test(entry.url)) {
            continue;
          }
          resolvers.push({
            url: entry.url,
            articleVersion: "publishedVersion",
            accessMethod: "Europe PMC"
          });
        }
        else if (/html/i.test(entry.documentStyle || "")) {
          resolvers.push({
            pageURL: entry.url,
            articleVersion: "publishedVersion",
            accessMethod: "Europe PMC"
          });
        }
      }
      if (pmcid) {
        resolvers.push({
          pageURL: "https://pmc.ncbi.nlm.nih.gov/articles/" + pmcid + "/",
          articleVersion: "publishedVersion",
          accessMethod: "PubMed Central"
        });
      }
    }
    return dedupeResolvers(resolvers);
  }

  function upsertExtraLine(extra, label, value, overwrite) {
    const lines = String(extra || "").split(/\r?\n/).filter((line, index, all) => line || index < all.length - 1);
    const pattern = new RegExp("^\\s*" + label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*:", "i");
    const index = lines.findIndex(line => pattern.test(line));
    if (index === -1) lines.push(label + ": " + value);
    else if (overwrite) lines[index] = label + ": " + value;
    return lines.join("\n").trim();
  }

  const api = {
    normalizeDOI,
    cleanText,
    datePartsToString,
    crossrefToRecord,
    dataciteToRecord,
    dedupeResolvers,
    headerValue,
    isCloudflareChallenge,
    directURLResolvers,
    resolversFromOpenAlex,
    resolversFromUnpaywall,
    resolversFromSemanticScholar,
    resolversFromEuropePMC,
    upsertExtraLine
  };

  global.DOIEnhancerCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
