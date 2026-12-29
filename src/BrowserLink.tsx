import { showLocation } from "./Locations";
import { useEffect, useState } from "react";
import { call, date } from "./api";
import { ScrollBox } from "./Controls";
import { FolderOpen, RefreshCw } from "./Glyphs";
import { tr } from "./i18n";
import { Sheet } from "./Safety";
type Status = {
  installed: boolean;
  paired: boolean;
  browser: string;
  code?: string;
  timestamp: number;
  open: number;
  paused: number;
  duplicates: number;
  receipts: number;
  path: string;
};
export function BrowserLink() {
  const [info, set] = useState<Status>(),
    [confirm, ask] = useState(""),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  async function perform(operation: string) {
    wait(true);
    warn("");
    try {
      set(await call<Status>("browser_link", { operation }));
      ask("");
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void perform("status");
    const back = () => void perform("status");
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, []);
  return (
    <>
      <div className="tools">
        <h3 className="privacyHeading">Browser Care</h3>
        <button
          className="soft iconKey"
          aria-label={tr("Обновить")}
          disabled={busy}
          onClick={() => perform("status")}
        >
          <RefreshCw size={17} className={busy ? "spin" : ""} />
        </button>
      </div>
      <ScrollBox label="Browser Care">
        {error && <p className="warn">{error}</p>}
        {!info && !error ? (
          <div className="empty">{tr("Получаем сведения…")}</div>
        ) : (
          info && (
            <>
              <div className="line">
                <span className="text">
                  <b>{info.paired ? info.browser : tr("Chrome и Edge")}</b>
                  <small>
                    {info.paired
                      ? tr(
                          "Подключён один профиль. Управляйте вкладками и данными в расширении этого профиля.",
                        )
                      : info.installed
                        ? tr("Ожидается подключение профиля")
                        : tr("Расширение не подключено")}
                  </small>
                </span>
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => ask(info.installed ? "disable" : "enable")}
                >
                  {info.installed ? tr("Отключить") : tr("Настроить")}
                </button>
              </div>
              {info.paired && info.timestamp > 0 && (
                <>
                  <h3>
                    {tr("Последняя проверка")} {date(info.timestamp)}
                  </h3>
                  {[
                    [tr("Открытые вкладки"), info.open],
                    [tr("Приостановлены"), info.paused],
                    [tr("Лишние вкладки"), info.duplicates],
                  ].map(([key, v]) => (
                    <div className="line" key={key}>
                      <span className="text">{key}</span>
                      <b>{v}</b>
                    </div>
                  ))}
                </>
              )}
              {info.installed && !info.paired && (
                <>
                  <div className="line">
                    <span className="text">
                      <b>{tr("Папка расширения")}</b>
                      <small className="selectable">{info.path}</small>
                    </span>
                    <button
                      className="soft"
                      onClick={() => showLocation({ kind: "extension" })}
                    >
                      <FolderOpen size={16} />
                      {tr("Открыть папку")}
                    </button>
                  </div>
                  <p>
                    {tr(
                      "Откройте chrome://extensions или edge://extensions. Включите режим разработчика и загрузите распакованное расширение из указанной папки. Нажмите на расширение и откройте «Связь с приложением».",
                    )}
                  </p>
                  <div className="line">
                    <span className="text">
                      <b>{tr("Одноразовый код")}</b>
                      <small>
                        {tr(
                          "Действует пять минут. Введите его только в Browser Care.",
                        )}
                      </small>
                    </span>
                    {info.code && <b className="pairCode">{info.code}</b>}
                    <button
                      className="link"
                      disabled={busy}
                      onClick={() => perform("enable")}
                    >
                      {tr("Новый код")}
                    </button>
                  </div>
                </>
              )}
              <h3>{tr("Что можно очистить")}</h3>
              <p>
                {tr(
                  "В расширении можно выбрать период истории посещений или журнала загрузок. Очистка журнала не удаляет файлы. Сайты выбираются по одному. Перед очисткой cookie проверьте исключения, поскольку из аккаунтов может потребоваться войти заново.",
                )}
              </p>
              <p>
                {tr(
                  "Проверьте синхронизацию профиля в самом браузере. Входы, сохранённые формы, поиск в аккаунте и восстановление сеанса управляются в браузере.",
                )}
              </p>
              {info.receipts > 0 && (
                <div className="line">
                  <span className="text">
                    <b>
                      {tr("Отпечатки загрузок")}{" "}
                      <span className="quantity">{info.receipts}</span>
                    </b>
                    <small>
                      {tr(
                        "Используются в разделе «Загрузки». Адрес сайта не хранится.",
                      )}
                    </small>
                  </span>
                  <button className="link" onClick={() => ask("clear")}>
                    {tr("Очистить")}
                  </button>
                </div>
              )}
            </>
          )
        )}
      </ScrollBox>
      {confirm && (
        <Sheet
          title={
            confirm === "enable"
              ? tr("Подготовить Browser Care?")
              : confirm === "clear"
                ? tr("Забыть источники загрузок?")
                : tr("Отключить Browser Care?")
          }
          busy={busy}
          close={() => ask("")}
          actions={
            <>
              <button className="soft" disabled={busy} onClick={() => ask("")}>
                {tr("Отмена")}
              </button>
              <button
                className="soft accent"
                disabled={busy}
                onClick={() => perform(confirm)}
              >
                {confirm === "enable"
                  ? tr("Подготовить")
                  : confirm === "clear"
                    ? tr("Очистить")
                    : tr("Отключить")}
              </button>
            </>
          }
        >
          <p>
            {confirm === "enable"
              ? tr(
                  "Сохраним файлы расширения на этом ПК и зарегистрируем локальную связь с Chrome и Edge для текущего пользователя. Браузер попросит разрешения на каждую группу функций отдельно. Приватные окна исключены.",
                )
              : confirm === "clear"
                ? tr(
                    "Файлы останутся на диске. Отключите подтверждение загрузок в расширении, чтобы оно не добавляло новые отпечатки.",
                  )
                : tr(
                    "Код сопряжения, локальные отпечатки загрузок и сводка будут удалены. Расширение можно отключить в самом браузере.",
                  )}
          </p>
          {error && <small className="warn">{error}</small>}
        </Sheet>
      )}
    </>
  );
}
