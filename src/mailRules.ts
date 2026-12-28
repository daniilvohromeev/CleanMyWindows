export type Letter = {
  key: string;
  subject: string;
  address: string;
  sender: string;
  labels: string[];
  size?: number | null;
  date?: number | null;
  attachment?: number | null;
  files?: { name: string; bytes?: number | null }[];
  subscription: boolean;
  automated: boolean;
  bulk: boolean;
  unsubscribe: boolean;
  verified: boolean;
};
export type MailAction = "archive" | "trash" | "spam";
export type MailTab =
  | "letters"
  | "suggestions"
  | "senders"
  | "subscriptions"
  | "spam"
  | "drafts"
  | "trash";
export type MailFilters = {
  year: string;
  attachment: string;
  group: string;
  query: string;
  tab: MailTab;
};
const day = 86400000;
export const senderKey = (m: Letter) => m.address || m.key;
export function monthCutoff(time: number, n: number) {
  const d = new Date(time);
  const date = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - n);
  d.setDate(
    Math.min(date, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()),
  );
  return d.getTime();
}
export const label = (m: Letter, name: string) => m.labels.includes(name);
export function locked(m: Letter) {
  return (
    !m.verified ||
    ["IMPORTANT", "DRAFT", "STARRED", "SENT", "TRASH"].some((k) => label(m, k))
  );
}
export function adjustable(m: Letter, action: MailAction) {
  if (locked(m)) return false;
  return action === "archive"
    ? label(m, "INBOX") && !label(m, "SPAM")
    : action === "spam"
      ? label(m, "SPAM") && !label(m, "INBOX")
      : !label(m, "SPAM");
}
export function senders(messages: Letter[]) {
  const groups = new Map<string, Letter[]>();
  for (const letter of messages) {
    const key = senderKey(letter);
    const rows = groups.get(key) ?? [];
    rows.push(letter);
    groups.set(key, rows);
  }
  return groups;
}
const regular = (m: Letter) =>
  !["SPAM", "TRASH", "SENT", "DRAFT"].some((k) => label(m, k));
export function reasons(list: Letter[], now = Date.now()) {
  const limit1 = monthCutoff(now, 1),
    limit3 = monthCutoff(now, 3),
    limit6 = monthCutoff(now, 6);
  const active = new Map<string, number>();
  for (const item of list)
    if (
      regular(item) &&
      item.date &&
      item.date >= now - 30 * day &&
      item.date <= now &&
      item.address
    ) {
      active.set(item.address, (active.get(item.address) ?? 0) + 1);
    }
  return new Map(
    list.map((m) => {
      const tags: string[] = [];
      if (regular(m) && !locked(m)) {
        if (label(m, "CATEGORY_PROMOTIONS") && m.date && m.date < limit6)
          tags.push("promo");
        if (m.automated && m.date && m.date < limit1) tags.push("auto");
        if (label(m, "UNREAD") && m.date && m.date < limit3)
          tags.push("unread");
        if (!label(m, "INBOX")) tags.push("archive");
        if ((active.get(m.address) ?? 0) >= 5) tags.push("active");
      }
      return [m.key, tags];
    }),
  );
}
export function attachmentBucket(m: Letter) {
  if (m.attachment == null) return "unknown";
  if (!m.attachment) return "none";
  return m.attachment < 1024 ** 2
    ? "small"
    : m.attachment < 10 * 1024 ** 2
      ? "medium"
      : "large";
}
export function matches(
  m: Letter,
  f: MailFilters,
  tags: Map<string, string[]>,
  now = Date.now(),
) {
  if (
    f.year !== "all" &&
    (!m.date || String(new Date(m.date).getFullYear()) !== f.year)
  )
    return false;
  if (f.attachment !== "all" && f.attachment !== attachmentBucket(m))
    return false;
  if (
    ![m.address, m.sender, m.subject, ...(m.files?.map((f) => f.name) ?? [])]
      .join(" ")
      .toLowerCase()
      .includes(f.query.trim().toLowerCase())
  )
    return false;
  if (f.tab === "trash") return label(m, "TRASH");
  if (label(m, "TRASH")) return false;
  if (f.tab === "spam")
    return label(m, "SPAM") && !label(m, "DRAFT") && !label(m, "INBOX");
  if (f.tab === "drafts") return label(m, "DRAFT");
  if (!regular(m)) return false;
  if (f.tab === "suggestions") {
    const reasons = tags.get(m.key) ?? [];
    return f.group === "all" ? reasons.length > 0 : reasons.includes(f.group);
  }
  if (f.tab === "subscriptions" && !m.subscription) return false;
  return (
    f.group === "all" ||
    (f.group === "unread" && label(m, "UNREAD")) ||
    (f.group === "promo" && label(m, "CATEGORY_PROMOTIONS")) ||
    (f.group === "updates" && label(m, "CATEGORY_UPDATES")) ||
    (f.group === "auto" && m.automated) ||
    (f.group === "active" && m.date != null && m.date >= now - 30 * day) ||
    (f.group === "bulk" && m.bulk) ||
    (f.group === "inbox" && label(m, "INBOX"))
  );
}
export function reviewable(
  list: Letter[],
  selected: Set<string>,
  protectedSenders: Set<string>,
  action: MailAction,
) {
  return [
    ...new Map(
      list
        .filter(
          (m) =>
            selected.has(m.key) &&
            !protectedSenders.has(senderKey(m)) &&
            adjustable(m, action),
        )
        .map((m) => [m.key, m]),
    ).values(),
  ];
}
