import {
  host,
  protocol,
  web,
  plan,
  eligible,
  duplicates,
  keep,
  allocate,
  closedTabs,
  isOld,
  rank,
  dataOperation,
  siteOrigin,
} from "./policy.js";

const ru = chrome.i18n.getUILanguage().toLowerCase().startsWith("ru");
const t = (ruText, enText) => (ru ? ruText : enText);
document.documentElement.lang = ru ? "ru" : "en";
const root = document.querySelector("#screen"),
  nav = document.querySelector("#views"),
  banner = document.querySelector("#status");
const notify = (text) => {
  banner.textContent = text;
};
function el(type, text, cls) {
  const node = document.createElement(type);
  if (text != null) node.textContent = String(text);
  if (cls) node.className = cls;
  return node;
}
function box(cls, ...children) {
  const node = el("div", null, cls);
  node.append(...children);
  return node;
}
function button(label, action, cls, disabled = false) {
  const b = el("button", label, cls);
  b.type = "button";
  b.disabled = disabled;
  b.onclick = async () => {
    try {
      await action();
    } catch {
      notify(
        t(
          "Действие недоступно. Проверьте разрешения браузера.",
          "Action unavailable. Check your browser permissions.",
        ),
      );
    }
  };
  return b;
}
function input(type, label, initial = "") {
  const node = el("input");
  node.type = type;
  node.placeholder = label;
  node.setAttribute("aria-label", label);
  node.value = initial;
  return node;
}
function select(label, values, key, update) {
  const node = el("select");
  node.setAttribute("aria-label", label);
  for (const [k, v] of Object.entries(values)) {
    const option = el("option", v);
    option.value = k;
    node.append(option);
  }
  node.value = key;
  node.onchange = () => update(node.value);
  return node;
}
function confirmAction(title, message, details, accept, tone = "danger") {
  const dlg = document.getElementById("review");
  dlg.querySelector("h2").textContent = title;
  dlg.querySelector("p").textContent = message;
  dlg.querySelector("#details").textContent = details;
  return new Promise((resolve) => {
    const cancel = button(t("Отмена", "Cancel"), () => dlg.close("cancel"));
    dlg.querySelector("#actions").replaceChildren(
      cancel,
      button(accept, () => dlg.close("ok"), tone),
    );
    dlg.returnValue = "cancel";
    dlg.onclose = () => resolve(dlg.returnValue === "ok");
    dlg.showModal();
    cancel.focus();
  });
}
const allowed = async (...permissions) =>
  chrome.permissions.contains({ permissions });
const request = async (...permissions) =>
  (await allowed(...permissions)) ||
  chrome.permissions.request({ permissions });
const send = async (data) =>
  chrome.runtime.sendNativeMessage(host, { protocol, ...data });
const profile = async () =>
  chrome.storage.local.get(["pair", "watchDownloads", "watchMessengers"]);
const browser = navigator.userAgent.includes("Edg/") ? "Edge" : "Chrome";
document.querySelector("header span").textContent =
  browser === "Edge" ? "Microsoft Edge" : "Google Chrome";
let view = "tabs",
  revision = 0,
  search = "",
  mode = "all",
  order = "recent",
  group = "window";
let checked = new Set(),
  preferred = new Map();
const views = {
  tabs: t("Вкладки", "Tabs"),
  history: t("История", "History"),
  sites: t("Данные сайтов", "Site data"),
  settings: t("Настройки браузера", "Browser settings"),
  link: t("Связь с приложением", "Desktop link"),
};
const messages = {
  offline: t(
    "Откройте CleanMyWindows на этом компьютере.",
    "Open CleanMyWindows on this computer.",
  ),
  mismatch: t(
    "Версии приложения и расширения не совпадают.",
    "The app and extension versions are incompatible.",
  ),
  denied: t(
    "Код недействителен. Запросите новый код в приложении.",
    "Invalid code. Request another code in the app.",
  ),
  unavailable: t(
    "Связь не настроена. Откройте CleanMyWindows и подготовьте расширение.",
    "Connection unavailable. Set up the extension in CleanMyWindows.",
  ),
  paired: t("Профиль подключён.", "Profile connected."),
};
const warning = t(
  "Используется текущий профиль. Браузер может синхронизировать изменения с другими устройствами.",
  "This affects the current profile. Your browser may sync changes across devices.",
);
async function signal(tabs = []) {
  const { pair } = await profile();
  if (!pair || !(await allowed("nativeMessaging"))) return;
  const counts = {
    open: tabs.length,
    paused: tabs.filter((t) => t.discarded).length,
    duplicates: duplicates(tabs).reduce((n, g) => n + g.length - 1, 0),
  };
  try {
    const response = await send({
      action: "summary",
      pair,
      browser,
      ...counts,
    });
    if (response.status === "denied")
      await chrome.storage.local.remove([
        "pair",
        "watchDownloads",
        "watchMessengers",
      ]);
  } catch {
    /* The extension stays usable on its own. */
  }
}
function titleOf(tab) {
  return tab.title || new URL(tab.url).hostname;
}
async function tabAction(items, action, requireCopy) {
  if (!items.length) return;
  const pause = action === "pause";
  const label = pause
    ? t("Приостановить", "Pause")
    : t("Закрыть вкладки", "Close tabs");
  const confirm = await confirmAction(
    label,
    t(
      "Несохранённый ввод может пропасть. Активные, закреплённые, воспроизводящие звук и защищённые вкладки останутся открыты.",
      "Unsaved input may be lost. Active, pinned, audible and protected tabs will stay open.",
    ),
    items
      .map((tab) => titleOf(tab) + "  " + new URL(tab.url).hostname)
      .join("\n"),
    label,
  );
  if (!confirm) return;
  let changed = 0;
  const original = new Set(items.map((t) => t.id));
  for (const item of items) {
    const current = await chrome.tabs.query({});
    const valid = plan(current, [item], action, requireCopy, original);
    const chosen = valid.find((t) => t.id === item.id);
    if (!chosen || !original.has(chosen.id)) continue;
    try {
      if (pause) {
        const result = await chrome.tabs.discard(chosen.id);
        if (!result?.discarded) continue;
      } else await chrome.tabs.remove(chosen.id);
      changed++;
    } catch {
      /* An intervening close or move is a skip. */
    }
  }
  checked.clear();
  notify(
    t("Выполнено ", "Completed ") + changed + t(" из ", " of ") + items.length,
  );
  await render();
}
async function visit(tab) {
  const current = await chrome.tabs.get(tab.id);
  if (
    !web(current) ||
    current.url !== tab.url ||
    current.windowId !== tab.windowId
  )
    return render();
  await chrome.windows.update(tab.windowId, { focused: true });
  await chrome.tabs.update(tab.id, { active: true });
}
async function tabPage(ticket) {
  if (!(await allowed("tabs"))) {
    if (ticket !== revision) return;
    root.append(
      el(
        "p",
        t(
          "Разрешите посмотреть вкладки этого профиля. Адреса и заголовки остаются в браузере. Приватные окна исключены.",
          "Review tabs for this profile. URLs and titles stay in the browser. Private windows are excluded.",
        ),
      ),
      button(
        t("Разрешить доступ к вкладкам", "Allow tab access"),
        async () => {
          if (await request("tabs", "tabGroups")) {
            await chrome.storage.local.set({ watchTabs: true });
            render();
          }
        },
        "primary",
      ),
    );
    return;
  }
  const tabs = (await chrome.tabs.query({})).filter(web);
  const windowNames = new Map(
    [...new Set(tabs.map((tab) => tab.windowId))].map((id, i) => [id, i + 1]),
  );
  const session = await chrome.storage.session.get(null),
    times = {};
  for (const tab of tabs) times[tab.id] = session["opened" + tab.id];
  let groups = [],
    metrics = null;
  try {
    if (await allowed("tabGroups")) groups = await chrome.tabGroups.query({});
  } catch {}
  const processApi = !!chrome.processes?.getProcessInfo;
  let monitoring = false;
  try {
    monitoring = processApi && (await allowed("processes"));
    if (monitoring) {
      const current = allocate(await chrome.processes.getProcessInfo([], true));
      if (tabs.some((tab) => !tab.discarded && current[tab.id]))
        metrics = current;
    }
  } catch {}
  if (!metrics && order === "memory") order = "recent";
  if (ticket !== revision) return;
  void signal(tabs);
  const copies = duplicates(tabs),
    duplicateIds = new Set(copies.flat().map((t) => t.id));
  const searchField = input(
    "search",
    t("Название или домен", "Title or domain"),
    search,
  );
  const list = box("list"),
    actions = box("tools");
  const modeSelect = select(
    t("Отбор вкладок", "Filter tabs"),
    {
      all: t("Все вкладки", "All tabs"),
      duplicates: t("Дубликаты", "Duplicates"),
      old: t("Старше суток", "Older than a day"),
      week: t("Старше недели", "Older than a week"),
      paused: t("Приостановленные", "Paused"),
    },
    mode,
    (v) => {
      mode = v;
      checked.clear();
      draw();
    },
  );
  const groupSelect = select(
    t("Группировка", "Group by"),
    {
      window: t("По окнам", "Windows"),
      domain: t("По доменам", "Domains"),
      group: t("По группам", "Groups"),
    },
    group,
    (v) => {
      group = v;
      draw();
    },
  );
  const sort = select(
    t("Порядок", "Order"),
    {
      recent: t("По активности", "Activity"),
      name: t("По названию", "Title"),
      ...(metrics ? { memory: t("По памяти", "Memory") } : {}),
    },
    order,
    (v) => {
      order = v;
      draw();
    },
  );
  searchField.oninput = () => {
    search = searchField.value;
    draw();
  };
  root.append(
    box(
      "tools",
      searchField,
      modeSelect,
      groupSelect,
      sort,
      button(t("Обновить", "Refresh"), render),
    ),
    actions,
    list,
    el(
      "p",
      metrics
        ? t(
            "Память общих процессов не приписывается отдельным вкладкам.",
            "Shared process memory is not assigned to individual tabs.",
          )
        : t(
            "Нет измерений памяти по вкладкам. Активность показывает время последнего обращения.",
            "No per-tab memory measurements are available. Activity uses last access time.",
          ),
    ),
    el(
      "small",
      t(
        "Возраст известен только для вкладок, открытых после разрешения наблюдения в этом сеансе.",
        "Age is known only for tabs opened since observation was enabled for this session.",
      ),
    ),
  );
  if (processApi && !monitoring) {
    root.append(
      button(t("Измерить память вкладок", "Measure tab memory"), async () => {
        if (await request("processes")) await render();
      }),
    );
  }
  function draw() {
    const visible = tabs.filter((tab) => {
      if (
        ![titleOf(tab), new URL(tab.url).hostname]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase())
      )
        return false;
      return (
        mode === "all" ||
        (mode === "paused" && tab.discarded) ||
        (mode === "duplicates" && duplicateIds.has(tab.id)) ||
        (["old", "week"].includes(mode) &&
          isOld(tab, times, mode === "old" ? 1 : 7))
      );
    });
    const marked = visible.filter((tab) => checked.has(tab.id));
    const protect = new Set(
      copies.map((g) => keep(g, preferred.get(g[0].url)).id),
    );
    const safe = (action) =>
      marked.filter(
        (tab) =>
          eligible(tab, action) &&
          !(mode === "duplicates" && protect.has(tab.id)),
      );
    const pause = safe("pause"),
      close = safe("close");
    actions.replaceChildren(
      el("b", t("Вкладки ", "Tabs ") + visible.length),
      button(
        t("Приостановить", "Pause") + (pause.length ? "  " + pause.length : ""),
        () => tabAction(pause, "pause", mode === "duplicates"),
        "",
        !pause.length,
      ),
      button(
        t("Закрыть", "Close") + (close.length ? "  " + close.length : ""),
        () => tabAction(close, "close", mode === "duplicates"),
        "",
        !close.length,
      ),
    );
    if (mode === "duplicates")
      actions.append(
        button(t("Выбрать лишние", "Select extras"), () => {
          checked = new Set(
            visible
              .filter((tab) => !protect.has(tab.id) && eligible(tab, "close"))
              .map((t) => t.id),
          );
          draw();
        }),
      );
    if (checked.size)
      actions.append(
        button(t("Снять выбор", "Clear selection"), () => {
          checked.clear();
          draw();
        }),
      );
    const section = new Map();
    for (const tab of visible) {
      const label =
        mode === "duplicates"
          ? tab.url
          : group === "window"
            ? t("Окно ", "Window ") + windowNames.get(tab.windowId)
            : group === "domain"
              ? new URL(tab.url).hostname
              : groups.find((g) => g.id === tab.groupId)?.title ||
                t("Без группы", "Ungrouped");
      const sectionKey =
        mode !== "duplicates" && group === "group"
          ? String(tab.groupId) + "@" + tab.windowId
          : label;
      const a = section.get(sectionKey) ?? { label, rows: [] };
      a.rows.push(tab);
      section.set(sectionKey, a);
    }
    list.replaceChildren();
    if (!visible.length)
      list.append(el("p", t("Нет подходящих вкладок", "No matching tabs")));
    for (const { label: k, rows } of section.values()) {
      const header = el("h3");
      const heading = el(
        "span",
        mode === "duplicates" ? new URL(k).hostname : k,
      );
      if (mode === "duplicates") heading.title = k;
      header.append(heading);
      const oneWindow =
        mode !== "duplicates" && group === "window" && windowNames.size === 1;
      if (!oneWindow) list.append(header);
      const candidates = rows.filter(
        (tab) =>
          eligible(tab, "close") &&
          (mode !== "duplicates" || !protect.has(tab.id)),
      );
      if (candidates.length > 1)
        (oneWindow ? actions : header).append(
          button(
            oneWindow
              ? t("Выбрать доступные", "Select eligible")
              : t("Выбрать группу", "Select group"),
            () => {
              candidates.forEach((tab) => checked.add(tab.id));
              draw();
            },
          ),
        );
      rows.sort((a, b) =>
        order === "name"
          ? titleOf(a).localeCompare(titleOf(b))
          : order === "memory"
            ? rank(b, metrics) - rank(a, metrics)
            : (b.lastAccessed || 0) - (a.lastAccessed || 0),
      );
      for (const tab of rows) {
        const cb = input("checkbox", titleOf(tab));
        cb.disabled =
          !eligible(tab, "close") ||
          (mode === "duplicates" && protect.has(tab.id));
        cb.checked = checked.has(tab.id) && !cb.disabled;
        cb.onchange = () => {
          if (cb.checked) checked.add(tab.id);
          else checked.delete(tab.id);
          draw();
          list
            .querySelector('[data-id="' + tab.id + '"] input')
            ?.focus({ preventScroll: true });
        };
        const jump = button("", () => visit(tab), "jump");
        const state = tab.active
          ? t("Активная", "Active")
          : tab.pinned
            ? t("Закреплена", "Pinned")
            : tab.audible
              ? t("Воспроизводит звук", "Playing audio")
              : tab.discarded
                ? t("Приостановлена", "Paused")
                : tab.lastAccessed
                  ? new Date(tab.lastAccessed).toLocaleString()
                  : t("Время неизвестно", "Time unknown");
        const host = new URL(tab.url).hostname;
        const sub = el("small", null, "tabMeta");
        if (host !== titleOf(tab) && host !== k) sub.append(el("span", host));
        sub.append(el("span", state));
        jump.append(el("b", titleOf(tab)), sub);
        jump.title = t("Перейти к вкладке", "Switch to tab");
        const row = box("row", cb, jump);
        row.dataset.id = String(tab.id);
        if (!tab.discarded && metrics?.[tab.id])
          row.append(
            el(
              "small",
              metrics[tab.id].shared
                ? t("Общий процесс", "Shared process")
                : Math.ceil(metrics[tab.id].bytes / 1048576) + t(" МБ", " MB"),
            ),
          );
        if (mode === "duplicates") {
          if (protect.has(tab.id))
            row.append(el("small", t("Останется", "Keep")));
          else
            row.append(
              button(t("Оставить эту", "Keep this one"), () => {
                preferred.set(tab.url, tab.id);
                checked.delete(tab.id);
                draw();
              }),
            );
        }
        if (tab.discarded)
          row.append(button(t("Вернуть", "Resume"), () => visit(tab)));
        list.append(row);
      }
    }
  }
  draw();
}
async function dataPage(ticket) {
  const sites = view === "sites";
  const { exceptions = [] } = await chrome.storage.local.get("exceptions");
  if (ticket !== revision) return;
  const target = input("text", t("Адрес сайта", "Site address"));
  const categories = sites
    ? {
        cache: t("Кэш сайта", "Site cache"),
        storage: t("Локальные данные сайта", "Site storage"),
        cookies: t("Файлы cookie", "Cookies"),
      }
    : {
        history: t("История посещений", "Browsing history"),
        downloads: t("Журнал загрузок", "Download history"),
      };
  let kind = Object.keys(categories)[0],
    age = "hour";
  const explanation = el("p");
  function describe() {
    explanation.textContent = {
      history: t(
        "Убираются записи о посещениях за выбранный период. Закладки и открытые вкладки сохранятся.",
        "Removes visits from the selected period. Bookmarks and open tabs stay in place.",
      ),
      downloads: t(
        "Будут удалены записи журнала за выбранное время. Скачанные файлы останутся на диске.",
        "Removes download records for the selected period. Downloaded files remain on disk.",
      ),
      cache: t(
        "Удалится только веб-кэш выбранного сайта.",
        "Removes only the selected site’s web cache.",
      ),
      storage: t(
        "Удалятся локальные базы сайта и его автономные данные. Сохраните изменения перед очисткой.",
        "Site storage and offline data will be removed. Save your changes first.",
      ),
      cookies: t(
        "Браузер удалит cookie всего регистрируемого домена, включая поддомены. Возможен выход из аккаунтов.",
        "The browser removes cookies for the whole registrable domain, including subdomains. You may be signed out.",
      ),
    }[kind];
  }
  describe();
  const kinds = select(t("Что очистить", "Clear"), categories, kind, (v) => {
    kind = v;
    describe();
  });
  const ages = select(
    t("Период", "Time range"),
    {
      hour: t("Последний час", "Last hour"),
      day: t("Сутки", "Day"),
      week: t("Неделя", "Week"),
      month: t("Четыре недели", "Four weeks"),
      all: t("Всё время", "All time"),
    },
    age,
    (v) => (age = v),
  );
  const review = button(
    t("Проверить выбор", "Review selection"),
    async () => {
      let operation;
      const reviewed = { kind, age, origin: target.value };
      try {
        operation = dataOperation(kind, age, target.value, exceptions);
      } catch (e) {
        notify(
          e.message === "excluded"
            ? t(
                "Выбранный сайт защищён правилом.",
                "The site is covered by an exclusion.",
              )
            : t(
                "Укажите один адрес HTTPS или HTTP без пути.",
                "Enter a single HTTPS or HTTP origin without a path.",
              ),
        );
        return;
      }
      if (!(await request("browsingData"))) return;
      if (
        ticket !== revision ||
        reviewed.kind !== kind ||
        reviewed.age !== age ||
        reviewed.origin !== target.value
      )
        return;
      const scope = sites
        ? operation.options.origins[0]
        : ages.selectedOptions[0].textContent;
      if (
        !(await confirmAction(
          categories[kind],
          warning,
          scope + "\n" + explanation.textContent,
          t("Очистить", "Clear"),
        ))
      )
        return;
      const current = await chrome.storage.local.get("exceptions");
      if (
        sites &&
        JSON.stringify(current.exceptions || []) !== JSON.stringify(exceptions)
      ) {
        notify(
          t(
            "Исключения изменились. Проверьте выбор заново.",
            "Exclusions changed. Review again.",
          ),
        );
        await render();
        return;
      }
      if (!sites)
        operation = dataOperation(reviewed.kind, reviewed.age, "", []);
      await chrome.browsingData.remove(operation.options, operation.types);
      notify(
        t(
          "Браузер завершил запрос очистки.",
          "The browser completed the cleanup request.",
        ),
      );
    },
    "primary",
  );
  root.append(
    el("p", warning),
    box("tools", kinds, sites ? target : ages, review),
    explanation,
  );
  if (sites) {
    root.append(
      el("h3", t("Исключения сайтов", "Excluded sites")),
      el(
        "p",
        t(
          "Исключения действуют только на данные сайтов. При возможном совпадении домена очистка cookie блокируется.",
          "Exclusions apply to site data only. Cookie removal is blocked if domains may overlap.",
        ),
      ),
    );
    const block = button(
      t("Защитить указанный сайт", "Protect entered site"),
      async () => {
        let origin;
        try {
          origin = siteOrigin(target.value);
        } catch {
          notify(t("Проверьте адрес сайта", "Check the site address"));
          return;
        }
        await chrome.storage.local.set({
          exceptions: [...new Set([...exceptions, origin])],
        });
        render();
      },
    );
    root.append(block);
    for (const entry of exceptions)
      root.append(
        box(
          "row",
          el("span", entry),
          button(t("Снять защиту", "Unprotect"), async () => {
            await chrome.storage.local.set({
              exceptions: exceptions.filter((s) => s !== entry),
            });
            render();
          }),
        ),
      );
  }
}
function settings() {
  root.append(
    el(
      "p",
      t(
        "Браузер управляет поисковыми запросами, формами и восстановлением сеанса. CleanMyWindows не читает содержимое полей.",
        "Your browser manages searches, forms and session restore. CleanMyWindows does not read form contents.",
      ),
    ),
  );
  const scheme = browser === "Edge" ? "edge://" : "chrome://";
  for (const [name, path] of [
    [t("История в этом профиле", "History in this profile"), "history/"],
    [t("Поисковая система", "Search engine"), "settings/search"],
    [
      t("Автозаполнение", "Autofill"),
      browser === "Edge" ? "settings/profiles" : "settings/addresses",
    ],
    [
      t("Восстановление прошлого сеанса", "Session restore"),
      browser === "Edge" ? "settings/startHomeNTP" : "settings/onStartup",
    ],
    [
      t("Синхронизация профиля", "Profile sync"),
      browser === "Edge" ? "settings/profiles/sync" : "settings/syncSetup",
    ],
    [
      t("История поиска в аккаунте", "Search history in your account"),
      browser === "Edge"
        ? "https://www.bing.com/profile/history"
        : "https://myactivity.google.com/product/search",
    ],
  ]) {
    const url = path.startsWith("https:") ? path : scheme + path;
    const target = button(
      name,
      async () => chrome.tabs.create({ url }),
      "browserRoute",
    );
    target.title = t("Открыть в браузере", "Open in browser");
    root.append(target);
  }
  const recent = el("section");
  recent.id = "recentTabs";
  const toggle = button(t("Показать", "Show"), async () => {
    if (recent.childElementCount) {
      recent.replaceChildren();
      toggle.textContent = t("Показать", "Show");
      return;
    }
    if (!(await request("sessions", "tabs"))) return;
    if (!chrome.sessions?.getRecentlyClosed)
      return notify(
        t(
          "Браузер не предоставляет закрытые вкладки.",
          "This browser does not expose closed tabs.",
        ),
      );
    await redraw();
  });
  async function redraw() {
    const items = closedTabs(
      await chrome.sessions.getRecentlyClosed({ maxResults: 25 }),
    );
    if (!recent.isConnected) return;
    const reopen = t("Восстановить", "Restore");
    recent.replaceChildren();
    toggle.textContent = t("Скрыть", "Hide");
    if (!items.length)
      recent.append(
        el(
          "p",
          t(
            "Среди последних закрытий отдельных веб-вкладок нет.",
            "No individual web tabs among the recent closures.",
          ),
        ),
      );
    for (const item of items) {
      const description = el("span");
      description.append(el("b", item.title), el("small", item.host));
      recent.append(
        box(
          "row",
          description,
          button(reopen, async () => {
            if (
              !(await confirmAction(
                t("Восстановить вкладку?", "Restore this tab?"),
                t(
                  "Браузер откроет страницу снова. Другие вкладки останутся открыты.",
                  "The browser will reopen this page and keep other tabs open.",
                ),
                item.title + "\n" + item.host,
                reopen,
                "primary",
              ))
            )
              return;
            if (!(await allowed("sessions", "tabs"))) return render();
            const latest = closedTabs(
              await chrome.sessions.getRecentlyClosed({ maxResults: 25 }),
            );
            if (
              latest.some(
                (entry) =>
                  entry.sessionId === item.sessionId &&
                  entry.url === item.url &&
                  entry.time === item.time,
              )
            ) {
              await chrome.sessions.restore(item.sessionId);
            } else
              notify(
                t(
                  "Список закрытых вкладок изменился.",
                  "The list of closed tabs has changed.",
                ),
              );
            await redraw();
          }),
        ),
      );
    }
  }
  root.append(
    box(
      "row",
      el("span", t("Недавно закрытые вкладки", "Recently closed tabs")),
      toggle,
    ),
    recent,
    el(
      "small",
      t(
        "Обычная очистка не меняет параметры запуска и не закрывает вкладки.",
        "Ordinary cleanup does not change startup preferences or close tabs.",
      ),
    ),
  );
}
async function link(ticket) {
  const { pair, watchDownloads, watchMessengers } = await profile();
  if (ticket !== revision) return;
  const code = input("text", t("Код из приложения", "Pairing code"));
  code.autocomplete = "off";
  code.maxLength = 8;
  root.append(
    el(
      "p",
      t(
        "Для связи откройте «Приватность» в CleanMyWindows. Приложение получает только количество вкладок и состояние соединения.",
        "Open Privacy in CleanMyWindows to pair this profile. The app receives only counts and connection status.",
      ),
    ),
  );
  const pairButton = button(
    t("Подключить профиль", "Pair profile"),
    async () => {
      if (!/^\d{8}$/.test(code.value)) return notify(messages.denied);
      if (!(await request("nativeMessaging"))) return;
      try {
        const reply = await send({ action: "pair", code: code.value, browser });
        if (reply.status === "paired" && reply.pair) {
          await chrome.storage.local.set({ pair: reply.pair });
          notify(messages.paired);
          render();
        } else notify(messages[reply.status] || messages.unavailable);
      } catch {
        notify(messages.unavailable);
      }
    },
    "primary",
  );
  root.append(box("tools", code, pairButton));
  if (pair) {
    const cb = input(
      "checkbox",
      t("Подтверждать загрузки", "Confirm downloads"),
    );
    cb.checked = !!watchDownloads;
    cb.onchange = async () => {
      if (cb.checked && !(await request("downloads"))) {
        cb.checked = false;
        return;
      }
      await chrome.storage.local.set({
        watchDownloads: cb.checked,
        ...(!cb.checked ? { watchMessengers: false } : {}),
      });
      messenger.disabled = !cb.checked;
      if (!cb.checked) messenger.checked = false;
    };
    const label = el("label");
    label.append(
      cb,
      t(
        "Подтверждать источник новых загрузок",
        "Confirm the origin of new downloads",
      ),
    );
    root.append(label);
    root.append(
      el(
        "p",
        t(
          "Только при включённой опции локальное приложение получает путь и размер новой загрузки. Сохраняется отпечаток файла без адреса сайта.",
          "When enabled, the local app receives the path and size of each new download. It stores a file fingerprint without the website address.",
        ),
      ),
    );
    const messenger = input(
      "checkbox",
      t("Различать веб-мессенджеры", "Identify web messengers"),
    );
    messenger.disabled = !watchDownloads;
    messenger.checked = !!watchDownloads && !!watchMessengers;
    messenger.onchange = async () => {
      const settings = await profile();
      if (!settings.watchDownloads || settings.pair !== pair) {
        messenger.checked = false;
        return;
      }
      await chrome.storage.local.set({ watchMessengers: messenger.checked });
    };
    const source = el("label");
    source.append(
      messenger,
      t(
        "Различать загрузки из веб-мессенджеров",
        "Identify downloads from web messengers",
      ),
    );
    root.append(
      source,
      el(
        "p",
        t(
          "Для Telegram Web, WhatsApp Web и Discord расширение сверит источник файла и передаст только название сервиса вместе с отпечатком загрузки. Ссылки и сообщения останутся в браузере.",
          "For Telegram Web, WhatsApp Web and Discord, the extension checks the file origin locally and adds only the service name to the receipt. Links and messages stay in your browser.",
        ),
      ),
    );
    root.append(
      button(t("Отключить профиль", "Disconnect profile"), async () => {
        try {
          await send({ action: "unpair", pair, browser });
        } catch {}
        await chrome.storage.local.remove([
          "pair",
          "watchDownloads",
          "watchMessengers",
        ]);
        await chrome.permissions.remove({
          permissions: ["downloads", "nativeMessaging"],
        });
        notify("");
        render();
      }),
    );
    try {
      const response = await send({ action: "check", pair, browser });
      if (ticket === revision)
        notify(messages[response.status] || messages.unavailable);
    } catch {
      notify(messages.unavailable);
    }
  }
  root.append(el("h3", t("Разрешения расширения", "Extension permissions")));
  root.append(
    button(
      t("Отозвать дополнительные разрешения", "Revoke optional permissions"),
      async () => {
        if (
          !(await confirmAction(
            t("Сбросить разрешения?", "Reset permissions?"),
            t(
              "Списки вкладок и история посещений в браузере не меняются.",
              "Browser tabs and history will not change.",
            ),
            "",
            t("Отозвать", "Revoke"),
          ))
        )
          return;
        if (pair && (await allowed("nativeMessaging"))) {
          try {
            await send({ action: "unpair", pair, browser });
          } catch {}
        }
        await chrome.permissions.remove({
          permissions: [
            "tabs",
            "sessions",
            ...(chrome.processes ? ["processes"] : []),
            "tabGroups",
            "downloads",
            "browsingData",
            "nativeMessaging",
          ],
        });
        await chrome.storage.local.remove([
          "pair",
          "watchDownloads",
          "watchMessengers",
          "watchTabs",
        ]);
        await chrome.storage.session.clear();
        notify("");
        render();
      },
    ),
  );
}
async function render() {
  const ticket = ++revision;
  nav.replaceChildren();
  root.replaceChildren();
  for (const [key, name] of Object.entries(views)) {
    const b = button(name, () => {
      checked.clear();
      preferred.clear();
      view = key;
      notify("");
      return render();
    });
    b.setAttribute("aria-pressed", String(key === view));
    nav.append(b);
  }
  try {
    if (view === "tabs") await tabPage(ticket);
    else if (view === "link") await link(ticket);
    else if (view === "settings") settings();
    else await dataPage(ticket);
  } catch {
    notify(
      t(
        "Обновите страницу и проверьте доступ.",
        "Reload the page and check permissions.",
      ),
    );
  }
}
let timer;
function changed() {
  if (view !== "tabs" || document.querySelector("dialog[open]")) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (
      view === "tabs" &&
      !document.querySelector("dialog[open]") &&
      document.activeElement?.type !== "search"
    )
      render();
  }, 400);
}
if (chrome.extension.inIncognitoContext)
  root.textContent = t(
    "Приватные окна не поддерживаются",
    "Private windows are excluded",
  );
else {
  for (const event of [
    chrome.tabs.onRemoved,
    chrome.tabs.onCreated,
    chrome.tabs.onMoved,
    chrome.tabs.onUpdated,
    chrome.tabs.onAttached,
    chrome.tabs.onActivated,
  ])
    event.addListener(changed);
  render();
}
