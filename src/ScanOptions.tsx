import { useState } from "react";
import { ChevronRight, ShieldCheck } from "./Glyphs";
import { tr, locale } from "./i18n";
import { groupFor, kinds, type Item, type Report } from "./api";
import { Sheet } from "./Safety";
import { Gem } from "./Scene";
import catalog from "./rules.json";

export const modules = ["clean", "privacy", "speed", "apps", "files"];
function parts(k: string, quick: boolean) {
  if (k === "files")
    return quick
      ? ["downloads"]
      : ["downloads", "documents", "desktop", "pictures", "music", "videos"];
  return [
    ...(k === "clean" ? ["mail", "bins"] : []),
    ...new Set(
      catalog.rules.filter((r) => groupFor(r.kind) === k).map((r) => r.kind),
    ),
  ];
}
export function inactive(blocked: string[], key: string, quick: boolean) {
  if (blocked.includes(key)) return true;
  const keys = parts(key, quick);
  return keys.length > 0 && keys.every((k) => blocked.includes(k));
}
export function ScanOptions({
  quick,
  names,
  disabled,
  winGet,
  save,
  close,
}: {
  quick: boolean;
  names: Record<string, string>;
  disabled: string[];
  winGet: boolean;
  save: (blocked: string[], winget: boolean) => void;
  close: () => void;
}) {
  const [blocked, set] = useState(disabled);
  const [remote, enable] = useState(winGet);
  const [open, expand] = useState("");
  const active = (k: string) => !inactive(blocked, k, quick);
  const toggle = (key: string, children: string[] = []) => {
    const next = new Set(blocked);
    if (active(key)) next.add(key);
    else {
      next.delete(key);
      if (children.every((c) => next.has(c)))
        children.forEach((c) => next.delete(c));
    }
    set([...next]);
  };
  return (
    <Sheet
      title={tr("Состав проверки")}
      wide
      close={close}
      actions={
        <>
          <button className="soft" onClick={close}>
            {tr("Отмена")}
          </button>
          <button
            className="soft accent"
            disabled={!modules.some(active)}
            onClick={() => save(blocked, remote)}
          >
            {tr("Сохранить")}
          </button>
        </>
      }
    >
      <p>
        {quick
          ? tr("Быстрая проверка. В личных папках проверим только загрузки.")
          : tr("Полная проверка. Раскройте раздел, чтобы выбрать источники.")}
      </p>
      <div className="sourceList">
        {modules.map((k) => {
          const children = parts(k, quick);
          const count = children.filter(active).length;
          const label = names[k];
          const visible = open === k;
          return (
            <div key={k}>
              <div className="line">
                <input
                  type="checkbox"
                  checked={active(k)}
                  onChange={() => toggle(k, children)}
                  aria-label={label}
                />
                <Gem name={k} />
                <button
                  className="sourceToggle"
                  aria-expanded={visible}
                  aria-label={tr("Источники") + " " + label}
                  onClick={() => expand(visible ? "" : k)}
                >
                  <span className="text">
                    <b>{label}</b>
                    <small>
                      {!active(k)
                        ? tr("Отключено")
                        : children.length
                          ? count + tr(" из ") + children.length
                          : k === "speed"
                            ? tr("Проверка автозагрузки")
                            : remote
                              ? tr("Обновления WinGet")
                              : tr("Без запроса к WinGet")}
                    </small>
                  </span>
                  <ChevronRight className={visible ? "turned" : ""} size={16} />
                </button>
              </div>
              {visible && (
                <div className="sourceDetail">
                  {children.length > 0 ? (
                    children.map((key) => (
                      <label key={key} className="sourceOption">
                        <input
                          type="checkbox"
                          disabled={blocked.includes(k)}
                          checked={active(key) && !blocked.includes(k)}
                          onChange={() => toggle(key)}
                        />
                        {key === "mail"
                          ? tr("Вложения почты")
                          : key === "bins"
                            ? tr("Корзина Windows")
                            : kinds[key] || key}
                        {key.startsWith("rotation_") ? " " + tr("Журналы") : ""}
                      </label>
                    ))
                  ) : k === "apps" ? (
                    <label className="sourceOption full">
                      <input
                        type="checkbox"
                        checked={remote && active(k)}
                        disabled={!active(k)}
                        onChange={() => enable(!remote)}
                      />
                      {tr("Запрашивать обновления у WinGet")}
                    </label>
                  ) : (
                    <small className="full">
                      {tr(
                        "Подсветим записи запуска с отсутствующей программой. Отключение требует выбора в плане.",
                      )}
                    </small>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <small>
        {tr("Изменения вступят в силу при следующей проверке этого типа.")}
      </small>
    </Sheet>
  );
}

export function ResetScan({
  close,
  proceed,
}: {
  close: () => void;
  proceed: () => void;
}) {
  return (
    <Sheet
      title={tr("Начать новую проверку?")}
      close={close}
      actions={
        <>
          <button className="soft" onClick={close}>
            {tr("Сохранить выбор")}
          </button>
          <button className="soft accent" onClick={proceed}>
            {tr("Начать заново")}
          </button>
        </>
      }
    >
      <p>
        {tr(
          "В текущей проверке есть несохранённый выбор. После новой проверки список и план будут составлены заново.",
        )}
      </p>
    </Sheet>
  );
}

export function scopeState(r: Report | undefined, k: string) {
  if (!r) return;
  if (inactive(r.disabled || [], k, !!r.quick)) return tr("Отключено");
  const rows = (r.coverage ?? []).filter(
    (row) =>
      groupFor(row.kind) === k &&
      !["deferred", "disabled", "absent", "excluded"].includes(row.status),
  );
  if (!rows.length) return;
  if (rows.every((row) => row.status === "denied")) return tr("Нет доступа");
  if (rows.every((row) => ["unavailable", "unrecognized"].includes(row.status)))
    return tr("Нет данных");
  if (rows.some((row) => row.status !== "complete"))
    return tr("Проверено частично");
  if (!rows.some((row) => row.candidates ?? row.checked))
    return tr("Ничего не найдено");
}
export function ScanLimit({
  report,
  more,
}: {
  report: Report;
  more?: () => void;
}) {
  if (!report.limited) return null;
  return (
    <div className="scanLimit" role="status">
      <small>
        {tr("Неполный результат")} {tr("В списке")}{" "}
        {report.files.length.toLocaleString(locale())}
      </small>
      {more && (
        <button className="link" onClick={more}>
          {tr("Продолжить проверку")}
        </button>
      )}
    </div>
  );
}
export function RuleInfo({ item }: { item: Item }) {
  const path = item.path.toLowerCase().replaceAll("\\", "/");
  const policy = catalog.rules.find(
    (r) =>
      r.kind === item.kind && path.includes("/" + r.folder.toLowerCase() + "/"),
  );
  if (!policy) return null;
  return (
    <div className="ruleInfo">
      <b>
        <ShieldCheck size={16} />
        {policy.owner} {tr("Правила")} {catalog.version}
      </b>
      <small>
        {tr("Основание")} {policy.folder}{" "}
        {item.profile ? " / " + item.profile : ""}
      </small>
      {policy.process && (
        <small>
          {tr("Очистка блокируется во время работы")} {policy.process}
        </small>
      )}
      <small>
        {tr("Под защитой")} {policy.protected.join(", ")}
      </small>
      <small>
        {tr("Схема папок")} {policy.schema}{" "}
        {tr("Совпадение по пути. Версия программы не проверялась.")}
      </small>
    </div>
  );
}
