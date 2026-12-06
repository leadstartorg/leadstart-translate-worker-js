const LANG_CODES = new Set([
  "ab", "ace", "ach", "af", "sq", "alz", "am", "ar", "hy", "as", "awa", "ay",
  "az", "ban", "bm", "ba", "eu", "btx", "bts", "bbc", "be", "bem", "bn", "bew",
  "bho", "bik", "bs", "br", "bg", "bua", "yue", "ca", "ceb", "ny", "zh-cn",
  "zh-tw", "cv", "co", "crh", "hr", "cs", "da", "din", "dv", "doi", "dov",
  "nl", "dz", "eo", "et", "ee", "fj", "tl", "fi", "fr", "fr-fr", "fr-ca",
  "fy", "ff", "gaa", "gl", "lg", "ka", "de", "el", "gn", "gu", "ht", "cnh",
  "ha", "haw", "he", "hil", "hi", "hmn", "hu", "hrx", "is", "ig", "ilo", "id",
  "ga", "it", "ja", "jv", "kn", "pam", "kk", "km", "cgg", "rw", "ktu", "gom",
  "ko", "kri", "ku", "ckb", "ky", "lo", "ltg", "la", "lv", "lij", "li", "ln",
  "lt", "lmo", "luo", "lb", "mk", "mai", "mak", "mg", "ms", "ms-arab", "ml",
  "mt", "mi", "mr", "chm", "mni-mtei", "min", "lus", "mn", "my", "nr", "new",
  "ne", "nso", "no", "nus", "oc", "or", "om", "pag", "pap", "ps", "fa", "pl",
  "pt", "pt-pt", "pt-br", "pa", "pa-arab", "qu", "rom", "ro", "rn", "ru", "sm",
  "sg", "sa", "gd", "sr", "st", "crs", "shn", "sn", "scn", "szl", "sd", "si",
  "sk", "sl", "so", "es", "su", "sw", "ss", "sv", "tg", "ta", "tt", "te",
  "tet", "th", "ti", "ts", "tn", "tr", "tk", "ak", "uk", "ur", "ug", "uz",
  "vi", "cy", "xh", "yi", "yo", "yua", "zu"
]);

// Map each TLD to the exact encrypted secret name configured in Cloudflare
const TLD_TOKEN_BINDINGS = {
  org: "LEADSTART_TOKEN_ORG",
  media: "LEADSTART_TOKEN_MEDIA",
  studio: "LEADSTART_TOKEN_STUDIO",
  shop: "LEADSTART_TOKEN_SHOP",
  network: "LEADSTART_TOKEN_NETWORK",
  business: "LEADSTART_TOKEN_BUSINESS",
};

function getTokenForHost(hostname, env) {
  const match = hostname.match(/\.(org|media|studio|shop|network|business)$/);
  if (!match) return null;

  const bindingName = TLD_TOKEN_BINDINGS[match[1]];
  return bindingName ? env[bindingName] : null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const hostname = url.hostname.toLowerCase();
    const labels = hostname.split(".");

    const candidateLang = labels.length >= 3 ? labels[0] : "";
    const lang = LANG_CODES.has(candidateLang) ? candidateLang : null;
    const token = getTokenForHost(hostname, env);

    if (!lang || !token) {
      return fetch(request);
    }

    const headers = new Headers(request.headers);
    headers.set("X-Leadstart-Lang", lang);
    headers.set("X-Leadstart-Token", token);
    headers.set("X-Forwarded-Host", hostname);

    const upstreamRequest = new Request(url.toString(), {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
    });

    return fetch(upstreamRequest);
  },
};
