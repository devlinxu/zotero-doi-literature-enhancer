/* global Zotero */
"use strict";

var DOIEnhancerPrefs = {
  prefix: "extensions.doi-literature-enhancer.",

  init() {
    const controls = [
      ["doi-enhancer-auto-process", "autoProcessNewItems", "checked"],
      ["doi-enhancer-overwrite", "overwrite", "checked"],
      ["doi-enhancer-title-lookup", "lookupIdentifiersByTitle", "checked"],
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
      const key = this.prefix + pref;
      // Zotero 7+ can persist preference-pane controls through this attribute.
      // Keep the explicit listeners below as a compatibility fallback and to
      // save HTML inputs immediately instead of waiting for focus to change.
      element.setAttribute("preference", key);
      const current = Zotero.Prefs.get(key, true);
      element[property] = property === "checked" ? Boolean(current) : String(current || "");
      if (element.dataset.doiEnhancerPrefsBound === "true") continue;
      element.dataset.doiEnhancerPrefsBound = "true";

      const save = () => Zotero.Prefs.set(key, element[property], true);
      const eventNames = property === "checked"
        ? ["command", "change"]
        : ["input", "change"];
      for (const eventName of eventNames) element.addEventListener(eventName, save);
    }
  }
};
