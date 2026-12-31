import { useEffect, useMemo, useRef, useState } from "react";
import { call, size } from "./api";
import { tr, locale } from "./i18n";
import { Select, ScrollBox, ListEnd } from "./Controls";
import { Sheet } from "./Safety";
import {
  ChevronRight,
  ChevronDown,
  ShieldCheck,
  ShieldPlus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  ArrowUpRight,
  TrashRed,
} from "./Glyphs";
import {
  AccountPage,
  connectionError,
  type Profile,
  type LogRemote,
} from "./Online";
import {
  locked,
  adjustable,
  matches,
  reviewable,
  senders,
  label,
  reasons,
  senderKey,
  type Letter,
  type MailAction,
  type MailFilters,
  type MailTab,
} from "./mailRules";
import "./mail.css";

type Batch = {
  account: string;
  total?: number;
  count: number;
  skipped: number;
  more: boolean;
  checked: number;
  items: Letter[];
  stopped: boolean;
};
type Review = {
  ticket: string;
  action: MailAction;
  keys: string[];
  until: number;
};
type ResultLine = { key: string; error?: string; updated?: Letter };
type Measured = {
  files?: Letter["files"];
  key: string;
  bytes?: number;
  size?: number;
  error?: string;
};
type Preview = { body: string; truncated: boolean };
type SheetMode =
  "sizes" | "review" | "filters" | "list" | "message" | "result" | "protection";
type Props = { profile: Profile; back: () => void; log: LogRemote };
const bytes = (list: Letter[]) =>
  list.every((m) => m.size != null)
    ? size(list.reduce((n, m) => n + (m.size ?? 0), 0))
    : tr("Нет данных");
const title = (m: Letter) => m.subject || tr("Без темы");
const from = (m: Letter) =>
  m.address || m.sender || tr("Неизвестный отправитель");
const when = (m: Letter) =>
  m.date
    ? new Date(m.date).toLocaleDateString(locale(), {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : tr("Дата неизвестна");
const empty: MailFilters = {
  tab: "letters",
  query: "",
  year: "all",
  attachment: "all",
  group: "all",
};
const makeAction = (a: MailAction) =>
  a === "archive" ? tr("В архив") : tr("В корзину Gmail");
const fields = () => ({
  promo: tr("Реклама старше 6 месяцев"),
  auto: tr("Автоматические старше месяца"),
  unread: tr("Не прочитаны больше 3 месяцев"),
  archive: tr("Архив"),
  active: tr("Частые отправители"),
});
const pluralRules = {
  ru: new Intl.PluralRules("ru"),
  en: new Intl.PluralRules("en"),
};
function mailUnit(n: number) {
  const form = pluralRules[locale()].select(n);
  return form === "one"
    ? tr("письмо")
    : form === "few"
      ? tr("письма")
      : tr("писем");
}
function SenderRows({
  items,
  render,
}: {
  items: Letter[];
  render: (item: Letter, nested: boolean) => React.ReactNode;
}) {
  const [limit, more] = useState(80);
  return (
    <>
      {items.slice(0, limit).map((m) => render(m, true))}
      {items.length > limit && (
        <ListEnd cursor={limit} load={() => more(limit + 80)} />
      )}
    </>
  );
}

function Mailbox({ profile, back, log }: Props) {
  const [messages, store] = useState<Letter[]>([]),
    [progress, tell] = useState<Batch>(),
    [filters, filter] = useState(empty),
    [sort, order] = useState("date"),
    [limit, more] = useState(80);
  const [important, protect] = useState(new Set<string>()),
    [expanded, expand] = useState(new Set<string>()),
    [selected, select] = useState(new Set<string>());
  const [paging, setPaging] = useState(false);
  const [paused, pause] = useState(false);
  const [pending, setJob] = useState(""),
    [error, warn] = useState(""),
    [modal, dialog] = useState<SheetMode>(),
    [stopping, stop] = useState(false),
    [info, notice] = useState("");
  const [letter, focus] = useState<Letter>(),
    [body, display] = useState<Preview>(),
    [measure, choose] = useState<Letter[]>([]),
    [review, approve] = useState<Review>(),
    [outcome, result] = useState<ResultLine[]>([]);
  const [consent, agree] = useState(false),
    [combo, combine] = useState(false),
    [opened, mark] = useState(""),
    [edited, edit] = useState(empty);
  const running = useRef(""),
    halt = useRef(false),
    alive = useRef(true);
  const account = profile.id;
  const tabs: Record<MailTab, string> = {
    letters: tr("Письма"),
    suggestions: tr("Подборки"),
    senders: tr("Отправители"),
    subscriptions: tr("Подписки"),
    spam: tr("Спам"),
    drafts: tr("Черновики"),
    trash: tr("Корзина"),
  };
  const groupLabels: Record<string, string> = fields();
  const author = filters.tab === "senders" || filters.tab === "subscriptions";
  const spam = filters.tab === "spam",
    drafts = filters.tab === "drafts",
    trash = filters.tab === "trash",
    readOnly = drafts || trash;
  const scope = { provider: "Gmail", id: account, action: "mail" as const };
  function begin() {
    if (running.current) return "";
    const key = crypto.randomUUID();
    running.current = key;
    halt.current = false;
    stop(false);
    setJob(key);
    warn("");
    notice("");
    return key;
  }
  function end(job: string) {
    if (running.current === job) {
      running.current = "";
      if (alive.current) {
        setJob("");
        stop(false);
      }
    }
  }
  function cancel() {
    halt.current = true;
    stop(true);
    if (running.current)
      void call("online_cancel", { job: running.current }).catch(() => {});
  }
  function fail(e: unknown) {
    if (["account", "expired", "forbidden"].includes(String(e))) {
      store([]);
      select(new Set());
      tell(undefined);
      display(undefined);
      focus(undefined);
      dialog(undefined);
    }
    warn(connectionError(e));
  }
  function close() {
    if (pending) return;
    approve(undefined);
    agree(false);
    dialog(undefined);
    display(undefined);
    focus(undefined);
    warn("");
    mark("");
    combine(false);
  }
  async function scan(next: boolean, all = false) {
    const job = begin();
    if (!job) return;
    pause(false);
    setPaging(next && !all);
    if (!next) {
      store([]);
      tell(undefined);
      select(new Set());
      expand(new Set());
      more(80);
    }
    try {
      let again = next;
      let count = next ? (progress?.count ?? 0) : 0;
      do {
        const batch = await call<Batch>("mail_read", {
          account,
          more: again,
          job,
        });
        if (!alive.current || running.current !== job) break;
        if (batch.account !== account) throw "account";
        tell(batch);
        store((prev) =>
          Array.from(
            new Map([...prev, ...batch.items].map((m) => [m.key, m])).values(),
          ),
        );
        if (
          batch.stopped ||
          halt.current ||
          (batch.more && (!batch.items.length || batch.count <= count))
        ) {
          pause(true);
          break;
        }
        if (!batch.more || !all) break;
        count = batch.count;
        again = true;
      } while (alive.current);
    } catch (e) {
      if (alive.current) {
        pause(true);
        if (String(e) !== "cancelled") fail(e);
      }
    } finally {
      if (alive.current) setPaging(false);
      end(job);
    }
  }
  useEffect(() => {
    alive.current = true;
    void scan(false);
    return () => {
      alive.current = false;
      halt.current = true;
      if (running.current)
        void call("online_cancel", { job: running.current }).catch(() => {});
    };
  }, [account]);
  const tags = useMemo(() => reasons(messages), [messages]);
  const years = useMemo(
    () => [
      "all",
      ...new Set(
        messages
          .filter((m) => !!m.date)
          .map((m) => String(new Date(m.date!).getFullYear()))
          .sort()
          .reverse(),
      ),
    ],
    [messages],
  );
  const visible = useMemo(
    () =>
      messages
        .filter((m) => matches(m, filters, tags))
        .sort((a, b) => {
          if (sort === "name")
            return (
              from(a).localeCompare(from(b), locale()) ||
              title(a).localeCompare(title(b), locale())
            );
          if (sort === "size") return (b.size ?? -1) - (a.size ?? -1);
          return (b.date ?? 0) - (a.date ?? 0);
        }),
    [messages, filters, tags, sort],
  );
  const groups = useMemo(
    () =>
      [...senders(visible)].sort(([, a], [, b]) =>
        sort === "count"
          ? b.length - a.length
          : sort === "size"
            ? b.reduce((n, m) => n + (m.size ?? 0), 0) -
              a.reduce((n, m) => n + (m.size ?? 0), 0)
            : 0,
      ),
    [visible, sort],
  );
  const protectedLetter = (m: Letter) =>
    locked(m) || important.has(senderKey(m));
  const eligible = (list: Letter[]) => list.filter((m) => !protectedLetter(m));
  const active = visible.filter(
    (m) => selected.has(m.key) && !protectedLetter(m),
  );
  const hidden = selected.size - active.length;
  const actionable = (action: MailAction) =>
    reviewable(visible, selected, important, action);
  function chooseRows(list: Letter[], add: boolean) {
    const rows = eligible(list);
    select((old) => {
      const out = new Set(old);
      rows.forEach((m) => {
        if (add) out.add(m.key);
        else out.delete(m.key);
      });
      return out;
    });
  }
  function protectSender(m: Letter) {
    const id = senderKey(m);
    protect((prev) => {
      const updated = new Set(prev);
      if (updated.has(id)) updated.delete(id);
      else updated.add(id);
      return updated;
    });
    chooseRows(
      messages.filter((x) => senderKey(x) === id),
      false,
    );
  }
  function change(next: Partial<MailFilters>) {
    notice("");
    filter((f) => ({ ...f, ...next }));
    more(80);
    expand(new Set());
  }
  function switchTab(tab: MailTab) {
    change({ ...empty, tab });
    order(tab === "senders" || tab === "subscriptions" ? "count" : "date");
  }
  function show(m: Letter) {
    focus(m);
    display(undefined);
    dialog("message");
    warn("");
    agree(false);
  }
  async function contents() {
    if (!letter) return;
    const job = begin();
    if (!job) return;
    try {
      display(
        await call<Preview>("mail_preview", { account, key: letter.key, job }),
      );
    } catch (e) {
      fail(e);
    } finally {
      end(job);
    }
  }
  async function sizes() {
    const job = begin();
    if (!job) return;
    try {
      const answer = await call<Measured[]>("mail_sizes", {
        account,
        keys: measure.map((m) => m.key),
        job,
      });
      const ids = new Map(answer.map((m) => [m.key, m]));
      store((prev) =>
        prev.map((m) => {
          const changed = ids.get(m.key);
          return changed && !changed.error
            ? {
                ...m,
                files: changed.files,
                attachment: changed.bytes,
                size: changed.size ?? m.size,
              }
            : m;
        }),
      );
      const n = answer.filter((r) => r.bytes != null).length;
      notice(
        tr("Размеры вложений проверены") +
          "  " +
          n +
          tr(" из ") +
          measure.length,
      );
      dialog(undefined);
    } catch (e) {
      fail(e);
    } finally {
      end(job);
    }
  }
  async function reviewAction(action: MailAction, rows: Letter[]) {
    if (!rows.length || rows.length > 100) return;
    const job = begin();
    if (!job) return;
    try {
      const allowed = reviewable(
        visible,
        new Set(rows.map((r) => r.key)),
        important,
        action,
      );
      if (allowed.length !== rows.length) throw "changed";
      const request = await call<Review>("mail_review", {
        account,
        action,
        keys: allowed.map((m) => m.key),
      });
      if (
        request.action !== action ||
        request.keys.length !== allowed.length ||
        request.keys.some((id, i) => allowed[i].key !== id)
      )
        throw "changed";
      choose(allowed);
      approve(request);
      agree(false);
      dialog("review");
      result([]);
    } catch (e) {
      fail(e);
    } finally {
      end(job);
    }
  }
  async function apply() {
    if (!review || !consent || Date.now() > review.until) {
      warn(connectionError("changed"));
      return;
    }
    const job = begin();
    if (!job) return;
    const started = performance.now();
    try {
      const answers = await call<ResultLine[]>("mail_apply", {
        account,
        job,
        ticket: review.ticket,
      });
      const byId = new Map(answers.map((a) => [a.key, a]));
      const ordered = review.keys.map(
        (key) => byId.get(key) ?? { key, error: "unconfirmed" },
      );
      const complete = ordered.filter((a) => !a.error).length;
      log(
        scope,
        "Gmail",
        makeAction(review.action) +
          "  " +
          complete +
          tr(" из ") +
          ordered.length,
        ordered.map((r) => ({
          kind: "mail",
          status: r.error ? "unconfirmed" : "ok",
          bytes: 0,
        })),
        {
          code: review.action === "archive" ? "archive" : "mailTrash",
          elapsed: performance.now() - started,
        },
      );
      store((rows) =>
        rows.flatMap((m) => {
          const r = byId.get(m.key);
          if (!r) return [m];
          if (!r.error)
            return r.updated ? [{ ...r.updated, files: m.files }] : [];
          return ["unconfirmed", "changed"].includes(r.error) ? [] : [m];
        }),
      );
      select(
        (prev) => new Set([...prev].filter((id) => !review.keys.includes(id))),
      );
      result(ordered);
      dialog("result");
    } catch (e) {
      approve(undefined);
      dialog(undefined);
      fail(e);
    } finally {
      end(job);
    }
  }
  async function unsubscribe() {
    if (!letter?.unsubscribe || !consent) return;
    const job = begin();
    if (!job) return;
    try {
      await call("mail_subscriptions", { account, key: letter.key });
      const message = tr("Отписка ожидает подтверждения в Gmail.");
      log(scope, "Gmail", message, [
        { kind: "mail", status: "unconfirmed", bytes: 0 },
      ]);
      mark(message);
      agree(false);
    } catch (e) {
      fail(e);
    } finally {
      end(job);
    }
  }
  function toggleGroup(rows: Letter[], title: string) {
    const choices = eligible(rows),
      n = choices.filter((m) => selected.has(m.key)).length;
    return (
      <input
        type="checkbox"
        aria-label={title}
        ref={(el) => {
          if (el) el.indeterminate = n > 0 && n < choices.length;
        }}
        disabled={(!paging && !!pending) || !choices.length}
        checked={n !== 0 && n === choices.length}
        onChange={(e) => chooseRows(choices, e.target.checked)}
      />
    );
  }
  function protectControl(m: Letter) {
    if (!m.address || readOnly || spam) return null;
    const on = important.has(senderKey(m));
    const text = on
      ? tr("Снять защиту отправителя")
      : tr("Защитить отправителя");
    return (
      <button
        className="plain"
        title={text}
        aria-label={text + " " + m.address}
        aria-pressed={on}
        disabled={!!pending}
        onClick={() => protectSender(m)}
      >
        {on ? <ShieldCheck size={17} /> : <ShieldPlus size={17} />}
      </button>
    );
  }
  function row(m: Letter, nested = false) {
    const unread = label(m, "UNREAD");
    const note =
      filters.tab === "suggestions"
        ? (tags.get(m.key) ?? []).map((k) => groupLabels[k]).join(", ")
        : nested
          ? ""
          : from(m);
    return (
      <div
        className={
          "line bulkRow mailRow" +
          (nested ? " nestedMail" : "") +
          (readOnly ? " draftMail" : "")
        }
        key={m.key}
      >
        {!readOnly && (
          <input
            type="checkbox"
            aria-label={title(m)}
            disabled={(!paging && !!pending) || protectedLetter(m)}
            checked={selected.has(m.key) && !protectedLetter(m)}
            onChange={(e) => chooseRows([m], e.target.checked)}
          />
        )}
        <button
          className="text launchDetail"
          aria-label={tr("Открыть") + " " + title(m)}
          onClick={() => show(m)}
          disabled={!!pending}
          title={title(m)}
        >
          <b className={unread ? "newMail" : ""}>{title(m)}</b>
          {!!note && <small title={note}>{note}</small>}
        </button>
        <small>{when(m)}</small>
        <b>{m.size == null ? "—" : size(m.size)}</b>
        {!nested && protectControl(m)}
      </div>
    );
  }
  function senderGroup([id, rows]: [string, Letter[]]) {
    const first = rows[0],
      open = expanded.has(id);
    const latest = rows.reduce(
      (a, m) => ((m.date ?? 0) > (a.date ?? 0) ? m : a),
      first,
    );
    const link = rows.find((m) => m.unsubscribe && !protectedLetter(m));
    const name = first.sender || first.address || tr("Неизвестный отправитель");
    return (
      <div key={id} className="mailGroup">
        <div className="line bulkRow mailAuthor">
          {toggleGroup(rows, tr("Выбрать отправителя") + " " + from(first))}
          <button
            className="mailAuthorToggle"
            aria-expanded={open}
            aria-label={tr("Письма отправителя") + " " + from(first)}
            onClick={() => {
              const s = new Set(expanded);
              if (open) s.delete(id);
              else s.add(id);
              expand(s);
            }}
          >
            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <span className="text">
              <b>{name}</b>
              <small>
                {first.sender && first.address ? first.address : when(latest)}
              </small>
            </span>
          </button>
          <span className="readout">
            <b>{rows.length}</b> {mailUnit(rows.length)}
          </span>
          <b>{bytes(rows)}</b>
          {filters.tab === "subscriptions" &&
            (link ? (
              <button
                className="link"
                disabled={!!pending}
                onClick={() => {
                  focus(link);
                  mark("");
                  dialog("list");
                  agree(false);
                  combine(false);
                  choose(rows.filter((m) => !protectedLetter(m)));
                }}
              >
                {tr("Отписка")}
              </button>
            ) : (
              <small>{tr("Недоступна")}</small>
            ))}
          {protectControl(first)}
        </div>
        {open && <SenderRows items={rows} render={row} />}
      </div>
    );
  }
  const list = author
    ? groups.slice(0, limit).map(senderGroup)
    : visible.slice(0, limit).map((m) => row(m));
  const canArchive = actionable("archive"),
    canRemove = actionable(spam ? "spam" : "trash");
  function actionButton(action: MailAction, rows: Letter[], label?: string) {
    return (
      <button
        className={"soft " + (action === "archive" ? "" : "danger")}
        disabled={!rows.length || rows.length > 100 || !!pending}
        onClick={() => reviewAction(action, rows)}
      >
        {action !== "archive" && <TrashRed size={16} />}
        {label ?? makeAction(action)}
        <span className="quantity">{rows.length}</span>
      </button>
    );
  }
  const moreFilters =
    filters.year !== "all" ||
    filters.attachment !== "all" ||
    filters.group !== "all";
  const sizesFor = (active.length ? active : visible)
    .filter((m) => m.attachment == null)
    .slice(0, 100);
  const cancelButton = (
    <button className="soft" disabled={stopping} onClick={cancel}>
      {stopping ? tr("Останавливаем…") : tr("Стоп")}
    </button>
  );
  const errorText = error && (
    <small role="alert" className="warn">
      {error}
    </small>
  );
  const cancelReview = (
    <button className="soft" onClick={close}>
      {tr("Отмена")}
    </button>
  );
  const approved = review?.action;
  const retryable = measure.filter((m) =>
    outcome.some(
      (r) =>
        r.key === m.key &&
        ["network", "quota", "cancelled", "busy"].includes(r.error ?? ""),
    ),
  );
  return (
    <>
      <div className="tabs mailTabs">
        {Object.entries(tabs).map(([key, title]) => (
          <button
            key={key}
            className={filters.tab === key ? "on" : ""}
            aria-pressed={filters.tab === key}
            onClick={() => switchTab(key as MailTab)}
          >
            {title}
          </button>
        ))}
        <button className="link" disabled={!!pending} onClick={back}>
          {tr("Аккаунты")}
        </button>
      </div>
      <div className="tools mailTools">
        {!readOnly ? (
          <label>
            {toggleGroup(visible, tr("Выбрать доступные письма"))}
            {tabs[filters.tab]}{" "}
            <span className="quantity">
              {author ? groups.length : visible.length}
            </span>
          </label>
        ) : (
          <b>
            {tabs[filters.tab]}{" "}
            <span className="quantity">{visible.length}</span>
          </b>
        )}
        <label className="search">
          <Search size={16} />
          <input
            aria-label={tr("Тема или отправитель")}
            placeholder={tr("Тема или отправитель")}
            value={filters.query}
            onChange={(e) => change({ query: e.target.value })}
          />
        </label>
        <button
          className={"soft iconKey" + (moreFilters ? " on" : "")}
          aria-label={tr("Фильтры писем")}
          title={tr("Фильтры писем")}
          onClick={() => {
            edit(filters);
            dialog("filters");
          }}
          disabled={!!pending}
        >
          <SlidersHorizontal size={16} />
        </button>
        <Select
          label={tr("Сортировка")}
          options={{
            date: tr("По дате"),
            name: tr("По имени"),
            size: tr("По размеру"),
            ...(author ? { count: tr("По числу писем") } : {}),
          }}
          value={sort}
          change={order}
        />
        <button
          className="soft iconKey"
          aria-label={tr("Проверить снова")}
          title={tr("Проверить снова")}
          onClick={() => scan(false)}
          disabled={!!pending || !!selected.size}
        >
          <RefreshCw className={pending && !modal ? "spin" : ""} size={17} />
        </button>
      </div>
      {drafts && (
        <small>
          {tr(
            "Черновики доступны только для просмотра. Окончательное удаление черновика в Gmail необратимо.",
          )}
        </small>
      )}
      {trash && (
        <small>
          {tr(
            "Письма в корзине выбранного аккаунта доступны только для просмотра. Очистка корзины Windows их не затрагивает.",
          )}
        </small>
      )}
      {spam && (
        <small>
          {tr("Показаны только письма, которые Gmail уже пометил как спам.")}
        </small>
      )}
      {filters.tab === "suggestions" && (
        <small>
          {tr(
            "Частыми считаются отправители с пятью письмами за 30 дней. Письмо учитывается один раз, даже если причин несколько.",
          )}
        </small>
      )}
      {moreFilters && (
        <button
          className="link"
          onClick={() =>
            change({ group: "all", year: "all", attachment: "all" })
          }
        >
          {tr("Сбросить фильтры писем")}
        </button>
      )}
      {info && <small role="status">{info}</small>}
      {!modal && errorText}
      <ScrollBox
        label={tabs[filters.tab]}
        key={
          filters.tab +
          filters.group +
          filters.query +
          filters.year +
          filters.attachment
        }
      >
        {!list.length && (
          <div className="empty" role="status">
            {pending ? tr("Получаем сведения…") : tr("Совпадений нет")}
          </div>
        )}
        {list}
        {(author ? groups.length : visible.length) > limit ? (
          <ListEnd cursor={limit} load={() => more(limit + 80)} />
        ) : (
          progress?.more &&
          !pending &&
          !paused &&
          !modal &&
          !error && (
            <ListEnd
              cursor={progress.count}
              distance={120}
              onScrollOnly={
                filters.tab !== "letters" ||
                (messages.length > 0 && !visible.length) ||
                moreFilters ||
                !!filters.query.trim()
              }
              load={() => void scan(true)}
            />
          )
        )}
      </ScrollBox>
      <div className="tools mailProgress">
        <small role="status" className="mailCounts">
          <span>
            {tr("Проверено писем")} <b>{progress?.count ?? 0}</b>
          </span>
          {progress?.more && progress.total != null ? (
            <span>
              {tr("Примерно осталось")}{" "}
              <b>
                {Math.max(
                  0,
                  progress.total - progress.count - progress.skipped,
                )}
              </b>
            </span>
          ) : null}
          {!!progress?.skipped && (
            <span>
              {tr("Пропущено ")}
              <b>{progress.skipped}</b>
            </span>
          )}
        </small>
        {important.size > 0 && (
          <button className="link" onClick={() => dialog("protection")}>
            {tr("Защита отправителей")}{" "}
            <span className="quantity">{important.size}</span>
          </button>
        )}
        {sizesFor.length > 0 && (
          <button
            className="link"
            disabled={!!pending}
            onClick={() => {
              choose(sizesFor);
              dialog("sizes");
            }}
          >
            {tr("Размеры вложений")}
          </button>
        )}
        {!!pending && !modal
          ? cancelButton
          : progress?.more && (
              <>
                {paused && (
                  <button
                    className="link"
                    disabled={!!pending}
                    onClick={() => scan(true)}
                  >
                    {error ? tr("Повторить") : tr("Продолжить")}
                  </button>
                )}
                <button
                  className="soft"
                  disabled={!!pending}
                  onClick={() => scan(true, true)}
                >
                  {tr("Проверить все")}
                </button>
              </>
            )}
      </div>
      {!!selected.size && (
        <footer className="mailFooter">
          <div>
            <b>
              {tr("Выбрано")} <span className="quantity">{active.length}</span>
            </b>
            {hidden > 0 && (
              <small>
                {tr("Скрыто фильтром")}{" "}
                <span className="quantity">{hidden}</span>
              </small>
            )}
            <button className="link" onClick={() => select(new Set())}>
              {tr("Снять выбор")}
            </button>
          </div>
          {!readOnly &&
            !spam &&
            canArchive.length > 0 &&
            actionButton("archive", canArchive)}
          {!readOnly &&
            canRemove.length > 0 &&
            actionButton(spam ? "spam" : "trash", canRemove)}
          {active.length > 100 && (
            <small>{tr("Выберите до 100 писем за один раз.")}</small>
          )}
        </footer>
      )}
      {modal === "filters" && (
        <Sheet
          title={tr("Фильтры писем")}
          close={close}
          actions={
            <>
              <button
                className="link"
                style={{ marginRight: "auto" }}
                onClick={() => edit({ ...empty, tab: filters.tab })}
              >
                {tr("Сбросить")}
              </button>
              {cancelReview}
              <button
                className="soft accent"
                onClick={() => {
                  change(edited);
                  close();
                }}
              >
                {tr("Применить")}
              </button>
            </>
          }
        >
          {!readOnly && !spam && (
            <div className="line">
              <b>{tr("Показывать")}</b>
              <Select
                label={tr("Подборка писем")}
                value={edited.group}
                change={(group) => edit({ ...edited, group })}
                options={{
                  all: tr("Все"),
                  ...(filters.tab === "suggestions"
                    ? groupLabels
                    : filters.tab === "subscriptions"
                      ? {
                          unread: tr("Непрочитанные"),
                          active: tr("За 30 дней"),
                          bulk: tr("Массовые"),
                          inbox: tr("Входящие"),
                        }
                      : {
                          unread: tr("Непрочитанные"),
                          promo: tr("Промоакции"),
                          updates: tr("Оповещения"),
                          auto: tr("Без ответа"),
                          inbox: tr("Входящие"),
                        }),
                }}
              />
            </div>
          )}
          <div className="line">
            <b>{tr("Год получения")}</b>
            <Select
              label={tr("Год получения")}
              value={edited.year}
              options={Object.fromEntries(
                years.map((k) => [k, k === "all" ? tr("Все годы") : k]),
              )}
              change={(year) => edit({ ...edited, year })}
            />
          </div>
          <div className="line">
            <b>{tr("Вложения")}</b>
            <Select
              label={tr("Размеры вложений")}
              value={edited.attachment}
              options={{
                all: tr("Все"),
                unknown: tr("Не проверены"),
                none: tr("Без вложений"),
                small: tr("Меньше 1 МБ"),
                medium: tr("От 1 до 10 МБ"),
                large: tr("От 10 МБ"),
              }}
              change={(attachment) => edit({ ...edited, attachment })}
            />
          </div>
          <p>
            {tr(
              "Размеры доступны после отдельной проверки. Письма с неизвестным размером не входят в диапазоны.",
            )}
          </p>
        </Sheet>
      )}
      {modal === "protection" && (
        <Sheet title={tr("Защита отправителей")} close={close}>
          <p>
            {tr(
              "Защита действует до выхода из этого раздела и не меняет ярлыки Gmail.",
            )}
          </p>
          {[...important].map((s) => (
            <div key={s} className="line">
              <span className="text">
                <b>{s}</b>
              </span>
              <button
                className="link"
                onClick={() =>
                  protect((prev) => {
                    const out = new Set(prev);
                    out.delete(s);
                    return out;
                  })
                }
              >
                {tr("Снять защиту")}
              </button>
            </div>
          ))}
        </Sheet>
      )}
      {modal === "sizes" && (
        <Sheet
          title={tr("Размеры вложений")}
          busy={!!pending}
          close={close}
          actions={
            pending ? (
              cancelButton
            ) : (
              <>
                {cancelReview}
                <button className="soft accent" onClick={sizes}>
                  {tr("Проверить размеры")}{" "}
                  <span className="quantity">{measure.length}</span>
                </button>
              </>
            )
          }
        >
          <p>
            {active.length
              ? tr("Проверим выделенные письма в текущем списке.")
              : tr(
                  "Проверим до 100 видимых писем за один раз. Для меньшей выборки отметьте нужные письма.",
                )}
          </p>
          <p>
            {tr(
              "Google запросит разрешение на чтение почты. Получим названия и размеры вложений без текста письма и содержимого файлов.",
            )}
          </p>
          {errorText}
        </Sheet>
      )}
      {modal === "message" && letter && (
        <Sheet
          title={tr("Просмотр письма")}
          close={close}
          wide
          busy={!!pending}
          actions={
            pending ? (
              cancelButton
            ) : (
              <>
                {!body && (
                  <button className="soft" onClick={contents}>
                    {tr("Прочитать текст")}
                  </button>
                )}
                <button className="soft accent" onClick={close}>
                  {tr("Готово")}
                </button>
              </>
            )
          }
        >
          <h3 className="accountText">{title(letter)}</h3>
          <p className="accountText">
            {from(letter)} <span className="readout">{when(letter)}</span>
          </p>
          {body ? (
            <>
              <div className="mailBody selectable">{body.body}</div>
              {body.truncated && <small>{tr("Показано начало письма.")}</small>}
            </>
          ) : (
            <>
              <div className="line mailFact">
                <small>{tr("Размер письма")}</small>
                <b>
                  {letter.size == null ? tr("Нет данных") : size(letter.size)}
                </b>
              </div>
              {letter.files?.length === 1 ? null : (
                <div className="line mailFact">
                  <small>{tr("Вложения")}</small>
                  <b>
                    {letter.attachment == null
                      ? tr("Не проверены")
                      : letter.attachment
                        ? size(letter.attachment)
                        : tr("Без вложений")}
                  </b>
                </div>
              )}
              {letter.files?.map((file, i) => (
                <div className="line attachmentMeta" key={i}>
                  <span className="text">
                    <b className="selectable">
                      {file.name || tr("Без названия")}
                    </b>
                  </span>
                  <span>
                    {file.bytes == null ? tr("Нет данных") : size(file.bytes)}
                  </span>
                </div>
              ))}
              {letter.files?.length === 100 && (
                <small>{tr("Показаны первые 100 вложений")}</small>
              )}
              {!!tags.get(letter.key)?.length && (
                <p>
                  {tags
                    .get(letter.key)!
                    .map((t) => groupLabels[t])
                    .join(", ")}
                </p>
              )}
              <p>
                {tr(
                  "Чтобы прочитать это письмо, подтвердите доступ к чтению в браузере. Покажем только текст. Картинки, ссылки и вложения не открываются.",
                )}
              </p>
            </>
          )}
          {errorText}
        </Sheet>
      )}
      {modal === "list" && letter && (
        <Sheet
          title={tr("Отписка")}
          close={close}
          wide
          busy={!!pending}
          actions={
            pending ? (
              cancelButton
            ) : opened ? (
              <>
                <button className="soft" onClick={close}>
                  {tr("Готово")}
                </button>
                {combo &&
                  measure.filter((m) => adjustable(m, "archive")).length > 0 &&
                  actionButton(
                    "archive",
                    measure.filter((m) => adjustable(m, "archive")),
                  )}
                {combo && actionButton("trash", measure)}
              </>
            ) : (
              <>
                {cancelReview}
                <button
                  className="soft accent"
                  disabled={!consent}
                  onClick={unsubscribe}
                >
                  {tr("Открыть в Gmail")}
                  <ArrowUpRight size={16} />
                </button>
              </>
            )
          }
        >
          <b className="accountText">{from(letter)}</b>
          {opened ? (
            <p>{opened}</p>
          ) : (
            <>
              <p>
                {tr(
                  "В заголовках есть сведения об отписке. Откроем письмо в Gmail. Проверьте отправителя и подтвердите отписку там. Ссылки из письма приложение не открывает.",
                )}
              </p>
              <label className="reviewConsent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => agree(e.target.checked)}
                />
                {tr("Перейти к письму в браузере")}
              </label>
              <label className="reviewConsent">
                <input
                  type="checkbox"
                  checked={combo}
                  onChange={(e) => combine(e.target.checked)}
                />
                {tr(
                  "Затем проверить письма отправителя для архива или корзины",
                )}
              </label>
            </>
          )}
          {errorText}
        </Sheet>
      )}
      {modal === "review" && review && (
        <Sheet
          title={
            review.action === "archive"
              ? tr("Архивировать письма?")
              : tr("Переместить в корзину Gmail?")
          }
          close={close}
          busy={!!pending}
          wide
          actions={
            pending ? (
              cancelButton
            ) : (
              <>
                {cancelReview}
                <button
                  className={
                    "soft " +
                    (review.action === "archive" ? "accent" : "danger")
                  }
                  disabled={!consent}
                  onClick={apply}
                >
                  {makeAction(review.action)}{" "}
                  <span className="quantity">{review.keys.length}</span>
                </button>
              </>
            )
          }
        >
          <p className="accountText">{profile.label}</p>
          <p>
            {review.action === "archive"
              ? tr(
                  "Письма исчезнут из «Входящих» и останутся в ящике. Размер почты не изменится.",
                )
              : tr(
                  "Письма переместятся в корзину этого аккаунта на всех устройствах. Корзина не будет очищена.",
                )}
          </p>
          {!!hidden && (
            <p>
              {tr("Скрытые фильтром письма пропущены")}{" "}
              <span className="quantity">{hidden}</span>
            </p>
          )}
          {opened && <p>{opened}</p>}
          <label className="reviewConsent">
            <input
              type="checkbox"
              disabled={!!pending}
              checked={consent}
              onChange={(e) => agree(e.target.checked)}
            />
            {tr(
              "Подтверждаю выбор. Google запросит доступ к изменению почты. Отправки писем не будет.",
            )}
          </label>
          {errorText}
          {measure.map((m) => (
            <div key={m.key} className="line">
              <span className="text">
                <b title={title(m)}>{title(m)}</b>
                <small>{from(m)}</small>
              </span>
              <small>{when(m)}</small>
            </div>
          ))}
        </Sheet>
      )}
      {modal === "result" && approved && (
        <Sheet
          title={tr("Результат изменений")}
          close={close}
          wide
          actions={
            <>
              {!!retryable.length &&
                actionButton(approved, retryable, tr("Проверить повторно"))}
              <button className="soft accent" onClick={close}>
                {tr("Готово")}
              </button>
            </>
          }
        >
          <p>
            {makeAction(approved)}{" "}
            <b>
              {outcome.filter((r) => !r.error).length}
              {tr(" из ")}
              {outcome.length}
            </b>
          </p>
          {opened && <p>{opened}</p>}
          {outcome.map((r, i) => (
            <div className="line mailResult" key={r.key}>
              <span className="text">
                <b>{title(measure[i])}</b>
                <small>{from(measure[i])}</small>
              </span>
              <small>
                {r.error ? connectionError(r.error) : tr("Выполнено")}
              </small>
            </div>
          ))}
          {errorText}
        </Sheet>
      )}
    </>
  );
}
export default function Gmail({ log }: { log: LogRemote }) {
  return (
    <AccountPage
      mail
      log={log}
      mailbox={(profile, back) => (
        <Mailbox key={profile.id} profile={profile} back={back} log={log} />
      )}
    />
  );
}
