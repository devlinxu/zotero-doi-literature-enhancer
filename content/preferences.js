/* global Zotero */
"use strict";

var DOIEnhancerPrefs = {
  prefix: "extensions.doi-literature-enhancer.",

  init() {
    const controls = [
      ["doi-enhancer-auto-process", "autoProcessNewItems", "checked"],
      ["doi-enhancer-overwrite", "overwrite", "checked"],
      ["doi-enhancer-skip-existing", "skipExistingPDF", "checked"],
      ["doi-enhancer-manual-cloudflare", "manualCloudflare", "checked"],
      ["doi-enhancer-openalex", "useOpenAlex", "checked"],
      ["doi-enhancer-openalex-key", "openAlexApiKey", "value"],
      ["doi-enhancer-unpaywall", "useUnpaywall", "checked"],
      ["doi-enhancer-europepmc", "useEuropePMC", "checked"],
      ["doi-enhancer-semanticscholar", "useSemanticScholar", "checked"],
      ["doi-enhancer-doaj", "useDOAJ", "checked"],
      ["doi-enhancer-email", "email", "value"]
    ];
    for (const [id, pref, property] of controls) {
      const element = document.getElementById(id);
      if (!element) continue;
      const current = Zotero.Prefs.get(this.prefix + pref, true);
      element[property] = property === "checked" ? Boolean(current) : String(current || "");
      const eventName = property === "checked" ? "command" : "change";
      element.addEventListener(eventName, () => {
        Zotero.Prefs.set(this.prefix + pref, element[property], true);
      });
    }
  }
};
