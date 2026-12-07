const ROOT_TOKEN_BINDINGS = Object.freeze({
  "leadstart.org": "LEADSTART_TOKEN_ORG",
  "leadstart.media": "LEADSTART_TOKEN_MEDIA",
  "leadstart.studio": "LEADSTART_TOKEN_STUDIO",
  "leadstart.shop": "LEADSTART_TOKEN_SHOP",
  "leadstart.network": "LEADSTART_TOKEN_NETWORK",
  "leadstart.business": "LEADSTART_TOKEN_BUSINESS",
});

const LANG_CODES = new Set(`
ab ace ach af sq alz am ar hy as awa ay az ban bm ba eu btx
bts bbc be bem bn bew bho bik bs br bg bua yue ca ceb ny zh-cn zh-tw
cv co crh hr cs da din dv doi dov nl dz en eo et ee fj tl
fi fr fr-fr fr-ca fy ff gaa gl lg ka de el gn gu ht cnh ha haw
he hil hi hmn hu hrx is ig ilo id ga it ja jv kn pam kk km
cgg rw ktu gom ko kri ku ckb ky lo ltg la lv lij li ln lt lmo
luo lb mk mai mak mg ms ms-arab ml mt mi mr chm mni-mtei min lus mn my
nr new ne nso no nus oc or om pag pap ps fa pl pt pt-pt pt-br pa
pa-arab qu rom ro rn ru sm sg sa gd sr st crs shn sn scn szl sd
si sk sl so es su sw ss sv tg ta tt te tet th ti ts tn
tr tk ak uk ur ug uz vi cy xh yi yo yua zu
`.trim().split(/\s+/));

function languageRoute(hostname) {
  const host = hostname.toLowerCase();

  for (const [root, binding] of Object.entries(ROOT_TOKEN_BINDINGS)) {
    const suffix = "." + root;

    if (!host.endsWith(suffix)) continue;

    const lang = host.slice(0, -suffix.length);

    if (!lang || lang.includes(".") || !LANG_CODES.has(lang)) {
      return null;
    }

    return { root, lang, binding };
  }

  return null;
}

function isPrivateAdminPath(pathname) {
  return /^\/(?:wp-admin(?:\/|$)|wp-login\.php$|wp-cron\.php$|wp-json(?:\/|$)|xmlrpc\.php$)/i.test(pathname);
}

function plain(status, message, extraHeaders = {}) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);
    const route = languageRoute(incoming.hostname);

    // Leave unrelated subdomains unchanged.
    if (!route) {
      return fetch(request);
    }

    // Admin, API and authentication requests use the primary host.
    if (isPrivateAdminPath(incoming.pathname)) {
      const destination = new URL(incoming.toString());
      destination.hostname = route.root;
      destination.protocol = "https:";
      destination.port = "";

      return Response.redirect(destination.toString(), 307);
    }

    // Each WordPress installation has a separate shared secret.
    // Also accept the original .org secret name.
    const token = env[route.binding] || (
      route.root === "leadstart.org"
        ? env.LEADSTART_TOKEN
        : undefined
    );

    if (typeof token !== "string" || !token) {
      return plain(
        503,
        `Leadstart Translate: Worker secret ${route.binding} is not configured for ${route.root}.`
      );
    }

    // Fetch the actual WordPress site, not the language subdomain.
    const origin = new URL(incoming.toString());
    origin.hostname = route.root;
    origin.protocol = "https:";
    origin.port = "";

    const headers = new Headers(request.headers);

    // Strip client-supplied language and authentication signals.
    for (const header of [...headers.keys()]) {
      if (
        /^x-(?:lst|leadstart)-/i.test(header) ||
        header.toLowerCase() === "x-forwarded-host"
      ) {
        headers.delete(header);
      }
    }

    headers.delete("host");

    // These are the names expected by the LST WordPress router.
    headers.set("X-LST-Lang", route.lang);
    headers.set("X-LST-Edge-Token", token);
    headers.set("Cache-Control", "no-cache");

    const upstreamRequest = new Request(origin.toString(), {
      method: request.method,
      headers,
      body:
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : request.body,
      redirect: "manual",
    });

    let upstream;

    try {
      upstream = await fetch(upstreamRequest, {
        cf: { cacheTtl: 0 },
      });
    } catch (_) {
      return plain(
        502,
        "Leadstart Translate: origin request failed. Check DNS, TLS and primary hostname."
      );
    }

    const responseHeaders = new Headers(upstream.headers);

    responseHeaders.set("X-LST-Worker", "signed-subdomain-v1");
    responseHeaders.set("X-LST-Worker-Lang", route.lang);
    responseHeaders.set("Cache-Control", "private, no-store, max-age=0");
    responseHeaders.append("Vary", "X-LST-Lang");

    // Preserve the translated hostname during legitimate redirects.
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("Location");

      if (location) {
        const target = new URL(location, origin);

        if (target.hostname.toLowerCase() === route.root) {
          // Detect canonical redirects that would hide routing failures.
          if (
            target.pathname === origin.pathname &&
            target.search === origin.search
          ) {
            return plain(
              502,
              "Leadstart Translate: WordPress redirected the translated request to its primary hostname. Check subdomain mode, language settings and the edge token.",
              {
                "X-LST-Worker": "signed-subdomain-v1",
                "X-LST-Worker-Lang": route.lang,
              }
            );
          }

          target.hostname = incoming.hostname;
          responseHeaders.set("Location", target.toString());
        }
      }
    }

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  },
};
console.log("LST routing diagnostic", {
  hostname: incoming.hostname,
  root: route.root,
  binding: route.binding,
  primaryBindingAvailable:
    typeof env[route.binding] === "string" &&
    env[route.binding].length > 0,
  legacyBindingAvailable:
    typeof env.LEADSTART_TOKEN === "string" &&
    env.LEADSTART_TOKEN.length > 0
});
