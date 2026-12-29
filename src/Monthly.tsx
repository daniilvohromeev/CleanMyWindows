import { useState } from "react";
import { Sheet } from "./Safety";
import { Select } from "./Controls";
import { tr, locale, duration } from "./i18n";
import { size } from "./api";
import { month, monthKey, operations, type Ledger, type Code } from "./ledger";
import type { Operation } from "./activity";
function names(): Record<Code, string> {
  return {
    smart: tr("Умная проверка"),
    scan: tr("Проверки источников"),
    map: tr("Анализ диска"),
    cleanup: tr("Очистка"),
    personal: tr("Мои файлы"),
    cache: tr("Кэш браузеров"),
    plan: tr("План действий"),
    remnants: tr("Потеряшки"),
    build: tr("Кэш проекта"),
    thumbnails: tr("Миниатюры Windows"),
    models: tr("Локальные модели"),
    disk: tr("Удаление с диска"),
    external: tr("Очистка внешнего диска"),
    recycle: tr("Корзина Windows"),
    uninstall: tr("Удаление программы"),
    startup: tr("Автозагрузка"),
    background: tr("Фоновые элементы"),
    update: tr("Обновления WinGet"),
    release: tr("Освобождение копий"),
    remote: tr("Удаление в облаке"),
    mail: "Gmail",
    archive: tr("Архивация почты"),
    mailTrash: tr("В корзину Gmail"),
    settings: tr("Обслуживание"),
    other: tr("Другие действия"),
  };
}
const difference = (value: number) =>
  (value > 0 ? "+" : value < 0 ? "−" : "") + size(Math.abs(value));
function period(key: string) {
  const [year, m] = key.split("-").map(Number);
  return new Date(year, m - 1, 1).toLocaleDateString(locale(), {
    month: "long",
    year: "numeric",
  });
}
export default function Monthly({
  ledger,
  log,
  close,
  report,
  health,
}: {
  ledger: Ledger;
  log: Operation[];
  close: () => void;
  report: (op: Operation) => void;
  health: () => void;
}) {
  const now = Date.now();
  const [key, choose] = useState(monthKey(now));
  const active = month(ledger, key);
  const previousKey = monthKey(active.start, -1);
  const prev = month(ledger, previousKey, now);
  const { total, groups } = active;
  const choices = Array.from({ length: 13 }, (_, i) =>
    monthKey(now, -i),
  ).filter((k) => month(ledger, k, now).known);
  const actions = names();
  const measure = (label: string, value: string | number, tip?: string) => (
    <div className="line dataPoint">
      <span className="text">
        <b>{label}</b>
        {tip && <small>{tip}</small>}
      </span>
      <b>{value}</b>
    </div>
  );
  return (
    <Sheet
      title={tr("Сводка по месяцам")}
      wide
      close={close}
      actions={
        <>
          <button
            className="link"
            style={{ marginRight: "auto" }}
            onClick={health}
          >
            {tr("Состояние ПК")}
          </button>
          <button className="soft" onClick={close}>
            {tr("Готово")}
          </button>
        </>
      }
    >
      <div className="tools">
        <Select
          label={tr("Месяц")}
          value={key}
          change={choose}
          options={Object.fromEntries(choices.map((k) => [k, period(k)]))}
        />
        {active.partial && <small>{tr("Неполный месяц")}</small>}
      </div>
      {!active.known ? (
        <p>{tr("Нет данных")}</p>
      ) : (
        <>
          {measure(
            tr("Размер удалённых файлов"),
            size(total.bytes),
            tr("По результатам подтверждённых действий на ПК"),
          )}
          {measure(
            tr("Изменение свободного места"),
            total.measured ? difference(total.driveChange) : tr("Нет данных"),
            tr("Замеры до и после. На разницу влияют другие приложения."),
          )}
          {measure(
            tr("За предыдущий месяц"),
            prev.known ? size(prev.total.bytes) : tr("Нет данных"),
            period(previousKey) +
              (prev.known && prev.partial ? "  " + tr("Неполный месяц") : ""),
          )}
          {prev.known &&
            measure(
              tr("Разница по удалённым файлам"),
              difference(total.bytes - prev.total.bytes),
            )}
          {(groups.release || groups.remote) && (
            <>
              <h3>{tr("Облако")}</h3>
              {groups.release &&
                measure(tr("Освобождено на ПК"), size(total.confirmed))}
              {groups.release &&
                total.requested > total.confirmed &&
                measure(
                  tr("Не подтверждено на ПК"),
                  size(total.requested - total.confirmed),
                )}
              {groups.remote &&
                measure(
                  tr("Удалено облачных файлов"),
                  total.removedOnline,
                  tr("Место на сервере после удаления не измеряется."),
                )}
            </>
          )}
          <h3>{tr("Выполненные операции")}</h3>
          {measure(
            tr("Время выполнения"),
            total.timed ? duration(total.duration) : tr("Нет данных"),
            tr("Операций с замером") +
              "  " +
              total.timed +
              tr(" из ") +
              total.count,
          )}
          {operations
            .filter((k) => !!groups[k]?.count)
            .map((code) => {
              const entry = groups[code]!;
              const last = log.find(
                (e) => e.code === code && monthKey(e.t) === key,
              );
              return (
                <div key={code} className="line dataPoint">
                  <span className="text">
                    <b>
                      {actions[code]}{" "}
                      <span className="quantity">{entry.count}</span>
                    </b>
                    <small>
                      {[
                        entry.timed ? duration(entry.duration) : "",
                        entry.failed
                          ? tr("Без подтверждения") + " " + entry.failed
                          : "",
                        entry.pending
                          ? tr("Ожидают") + " " + entry.pending
                          : "",
                      ]
                        .filter(Boolean)
                        .join("  ")}
                    </small>
                  </span>
                  {entry.bytes > 0 && <b>{size(entry.bytes)}</b>}
                  {last && (
                    <button
                      className="link"
                      onClick={() => report(last)}
                      aria-label={tr("Открыть отчёт") + " " + actions[code]}
                    >
                      {tr("Последний отчёт")}
                    </button>
                  )}
                </div>
              );
            })}
          <p>
            {tr(
              "Сводка хранится отдельно от последних 100 отчётов. Срок и очистка истории распространяются на оба списка.",
            )}
          </p>
        </>
      )}
    </Sheet>
  );
}
