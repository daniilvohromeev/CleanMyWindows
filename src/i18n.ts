import { useEffect, useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { en } from "./en";

type Preference = "system" | "ru" | "en";
function saved(): Preference {
  try {
    const value = localStorage.getItem("language");
    if (value === "ru" || value === "en") return value;
  } catch {}
  return "system";
}
const resolve = (id: string): "ru" | "en" =>
  /^ru([-_]|$)/i.test(id) ? "ru" : "en";
let preference = saved(),
  system = resolve(navigator.language);
export const locale = () => (preference === "system" ? system : preference);
const snapshot = () => preference + ":" + locale();
const listeners = new Set<() => void>();
function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
function update() {
  document.documentElement.lang = locale();
  for (const listener of listeners) listener();
}
update();
function choose(value: string) {
  if (value !== "system" && value !== "ru" && value !== "en") return;
  preference = value;
  try {
    localStorage.setItem("language", value);
  } catch {}
  update();
}
export function useLanguage() {
  useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    let request = 0;
    async function read() {
      const id = ++request;
      const name = isTauri()
        ? await invoke<string | null>("system_locale").catch(() => null)
        : null;
      if (id !== request) return;
      system = resolve(name || navigator.language);
      update();
    }
    void read();
    window.addEventListener("languagechange", read);
    window.addEventListener("focus", read);
    return () => {
      ++request;
      window.removeEventListener("languagechange", read);
      window.removeEventListener("focus", read);
    };
  }, []);
  return { value: preference, choose };
}
// Only call with application copy. Filenames, program names and paths stay intact.
export function tr(source: string): string {
  if (locale() === "ru") return source;
  const key = source.trim();
  if (Object.hasOwn(en, key)) return source.replace(key, () => en[key]);
  const line = source.indexOf("\n");
  if (line > 0 && Object.hasOwn(en, source.slice(0, line)))
    return en[source.slice(0, line)] + source.slice(line);
  for (const prefix of [
    "Не удалось удалить ",
    "Не удалось открыть том: ",
    "Деинсталлятор не завершил удаление (код ",
  ]) {
    if (source.startsWith(prefix))
      return (
        en[prefix.trim()] +
        " " +
        source
          .slice(prefix.length)
          .replace(/Данные сохранены\.$/, "Data has been kept.")
      );
  }
  return source;
}
const reversed = new Map(
  Object.entries(en).map(([ru, english]) => [english, ru]),
);
export function historyTitle(title: string) {
  return locale() === "ru" ? (reversed.get(title) ?? title) : tr(title);
}
// History may contain entries written in either language by an earlier session.
const parts = [
  "файлов проверено",
  "файлов",
  "из",
  "Кэш DNS очищен",
  "Найдено файлов",
  "Удалено",
  "Пропущено",
  "Удалено файлов",
  "Папок",
  "Дополнительно удалено",
  "Включить",
  "Отключить",
  "Убрать",
  "Б",
  "КБ",
  "МБ",
  "ГБ",
  "ТБ",
];
export function historyDetail(detail: string) {
  const clean = detail
    .replace(/\s*\u00b7\s*/gu, " ")
    .replace(/(\p{L}{3,}): (?=\d)/gu, "$1 ");
  const pos = clean.lastIndexOf(" ");
  if (
    pos >= 0 &&
    parts.slice(10, 13).some((k) => [k, en[k]].includes(clean.slice(pos + 1)))
  )
    return clean.slice(0, pos + 1) + historyTitle(clean.slice(pos + 1));
  const split = clean.match(
    /^(.*)( (?:Дополнительно удалено|Extra items removed) \d+)$/,
  );
  let value = split?.[2] ?? clean;
  for (const k of parts) {
    const from = locale() === "ru" ? en[k] : k;
    value = value.replace(
      new RegExp("(?<![\\p{L}])" + from + "(?![\\p{L}])", "gu"),
      locale() === "ru" ? k : en[k],
    );
  }
  return (split?.[1] ?? "") + value;
}

export function duration(ms: number) {
  const seconds = Math.round(ms / 1000);
  if (!seconds) return tr("Меньше секунды");
  if (seconds < 60) return seconds + tr(" с");
  return (
    Math.floor(seconds / 60) + " " + tr("мин") + " " + (seconds % 60) + tr(" с")
  );
}

const plurals = {
  ru: new Intl.PluralRules("ru"),
  en: new Intl.PluralRules("en"),
};
export function fileCount(n: number, copies = false) {
  const form = plurals[locale()].select(n);
  const unit = copies
    ? form === "one"
      ? tr("копия")
      : form === "few"
        ? tr("копии")
        : tr("копий")
    : form === "one"
      ? tr("файл")
      : form === "few"
        ? tr("файла")
        : tr("файлов");
  return n.toLocaleString(locale()) + " " + unit;
}
