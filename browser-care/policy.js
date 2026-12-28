// The extension only manages ordinary web tabs in the paired profile.
export const protocol = 1;
export const host = "app.cleanmywindows.browser";
export const web = (tab) =>
  Number.isInteger(tab.id) &&
  !tab.incognito &&
  /^https?:\/\//i.test(tab.url || "");
// Exact source only. Redirects and referrers alone cannot assign ownership.
// A blob URL inherits its creator's origin. Never forward a URL or page title.
export function messengerOrigin(item, consent) {
  if (
    !consent ||
    !item ||
    item.incognito ||
    item.byExtensionId ||
    item.state !== "complete" ||
    item.danger !== "safe"
  )
    return;
  try {
    const start = new URL(item.url);
    const end = new URL(item.finalUrl);
    if (
      start.origin !== end.origin ||
      start.username ||
      start.password ||
      end.username ||
      end.password
    )
      return;
    if (item.referrer && new URL(item.referrer).origin !== start.origin) return;
    switch (start.origin) {
      case "https://web.telegram.org":
        return "telegram";
      case "https://web.whatsapp.com":
        return "whatsapp";
      case "https://discord.com":
        return "discord";
    }
  } catch {
    return;
  }
}
export const protectedTab = (t) =>
  !web(t) ||
  t.active ||
  t.pinned ||
  t.audible ||
  t.autoDiscardable === false ||
  t.status === "loading";
export function duplicates(tabs) {
  const groups = new Map();
  for (const t of tabs.filter(web)) {
    const group = groups.get(t.url) || [];
    group.push(t);
    groups.set(t.url, group);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}
export function keep(group, preferred) {
  return (
    group.find((t) => t.id === preferred) ||
    group.find(protectedTab) ||
    group
      .slice()
      .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0]
  );
}
export function eligible(t, action) {
  return !protectedTab(t) && (action !== "pause" || !t.discarded);
}
export function plan(tabs, requests, action, requireCopy = false, original) {
  const current = new Map(tabs.filter(web).map((t) => [t.id, t]));
  const wanted = original ?? new Set(requests.map((r) => r.id));
  const safe = [];
  for (const request of requests) {
    const t = current.get(request.id);
    if (
      !t ||
      !eligible(t, action) ||
      t.url !== request.url ||
      t.windowId !== request.windowId ||
      t.groupId !== request.groupId
    )
      continue;
    if (
      requireCopy &&
      !tabs.some(
        (copy) => web(copy) && copy.url === t.url && !wanted.has(copy.id),
      )
    )
      continue;
    safe.push(t);
  }
  return safe;
}
export function siteOrigin(input) {
  const text = input.trim();
  const url = new URL(text.includes("://") ? text : "https://" + text);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.hash ||
    url.search ||
    !url.hostname
  )
    throw new Error("site");
  return url.origin;
}
export function domainOverlap(left, right) {
  const a = new URL(left).hostname,
    b = new URL(right).hostname;
  // A shared suffix can represent a registrable domain. Fail conservatively
  // without reading any cookie values or introducing a remote suffix lookup.
  return (
    a === b ||
    a.endsWith("." + b) ||
    b.endsWith("." + a) ||
    a.split(".").slice(-2).join(".") === b.split(".").slice(-2).join(".")
  );
}
export function dataOperation(kind, age, site, except, now = Date.now()) {
  const periods = {
    hour: 3600000,
    day: 86400000,
    week: 604800000,
    month: 2419200000,
  };
  if (["history", "downloads"].includes(kind)) {
    if (!Object.hasOwn(periods, age) && age !== "all")
      throw new Error("period");
    return {
      options: { since: age === "all" ? 0 : now - periods[age] },
      types: { [kind]: true },
    };
  }
  const origin = siteOrigin(site);
  if (
    except
      .map(siteOrigin)
      .some(
        (u) => u === origin || (kind === "cookies" && domainOverlap(origin, u)),
      )
  )
    throw new Error("excluded");
  const types = {
    cookies: { cookies: true },
    cache: { cache: true },
    storage: {
      localStorage: true,
      indexedDB: true,
      cacheStorage: true,
      serviceWorkers: true,
    },
  };
  if (!Object.hasOwn(types, kind)) throw new Error("unsupported");
  return {
    options: { origins: [origin], originTypes: { unprotectedWeb: true } },
    types: types[kind],
  };
}
export function closedTabs(sessions) {
  return sessions.flatMap((s) => {
    const item = s.tab;
    if (
      !item ||
      item.incognito ||
      !item.sessionId ||
      typeof item.sessionId !== "string"
    )
      return [];
    try {
      const url = new URL(item.url);
      if (
        !["https:", "http:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return [];
      return [
        {
          sessionId: item.sessionId,
          url: item.url,
          title: item.title || url.hostname,
          host: url.hostname,
          time: s.lastModified,
        },
      ];
    } catch {
      return [];
    }
  });
}
export function rank(t, metrics) {
  if (t.discarded) return -1;
  const m = metrics?.[t.id];
  return !m || m.shared ? -1 : m.bytes;
}
export function allocate(processes) {
  const metrics = {};
  for (const p of Object.values(processes)) {
    const ids = [
      ...new Set((p.tasks ?? []).map((t) => t.tabId).filter(Number.isInteger)),
    ];
    for (const id of ids) {
      const r = metrics[id] ?? { bytes: 0, shared: false };
      if (
        ids.length === 1 &&
        ids[0] >= 0 &&
        p.tasks.every((t) => t.tabId === id) &&
        Number.isFinite(p.privateMemory) &&
        p.privateMemory >= 0
      )
        r.bytes += p.privateMemory;
      else r.shared = true;
      metrics[id] = r;
    }
  }
  return metrics;
}
export function isOld(tab, times, days, now = Date.now()) {
  const time = times?.[tab.id];
  return (
    web(tab) &&
    !protectedTab(tab) &&
    Number.isFinite(time) &&
    time > 0 &&
    now - time >= days * 86400000
  );
}
