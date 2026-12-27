import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  CheckCircle2,
  Folder,
  Link2,
  Database,
  LoaderCircle,
  Trash2,
  X,
} from "lucide-react";
import {
  call,
  size,
  sum,
  type AppReview,
  type Product,
  type RemovalResult,
} from "./api";
import { Gem } from "./Scene";
import { ScrollBox } from "./Controls";

type Phase =
  "loading" | "review" | "confirm" | "working" | "pending" | "done" | "error";

export function Uninstall({
  app,
  close,
  complete,
}: {
  app: Product;
  close: () => void;
  complete: (result: RemovalResult) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [plan, setPlan] = useState<AppReview>();
  const [result, setResult] = useState<RemovalResult>();
  const [selected, setSelected] = useState(new Set<string>());
  const [expanded, expand] = useState<string>();
  const [limit, setLimit] = useState(60);
  const [message, setMessage] = useState("");
  const working = phase === "working";
  const [view, setView] = useState("Все");
  const section = (g: AppReview["groups"][number]) =>
    /^HK(CU|LM)/.test(g.path)
      ? "Реестр"
      : ["Ярлык", "Задание планировщика", "Служба Windows"].includes(g.kind)
        ? "Связи"
        : "Файлы";
  const visible = (plan?.groups || []).filter(
    (g) => view === "Все" || section(g) === view,
  );

  const chosen = plan?.groups.filter((g) => selected.has(g.id)) || [];
  const all = visible.length > 0 && visible.every((g) => selected.has(g.id));
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    let disposed = false;
    call<AppReview>("app_review", { id: app.id })
      .then((p) => {
        if (disposed) return;
        setPlan(p);
        setSelected(new Set(p.groups.map((g) => g.id)));
        setPhase("review");
      })
      .catch((e) => {
        if (!disposed) {
          setMessage(String(e));
          setPhase("error");
        }
      });
    return () => {
      disposed = true;
      el.close();
    };
  }, [app.id]);
  async function remove() {
    if (!plan || working) return;
    const verify = phase === "pending";
    setPhase("working");
    setMessage("");
    try {
      const response = await call<RemovalResult>("uninstall", {
        token: plan.token,
        ids: [...selected],
        verify,
      });
      if (response.pending) {
        setPhase("pending");
        if (verify)
          setMessage(
            "Запись программы ещё есть в Windows. Связанные данные сохранены.",
          );
        return;
      }
      setResult(response);
      setPhase("done");
      complete(response);
    } catch (e) {
      setMessage(String(e));
      setPhase("error");
    }
  }
  function dismiss() {
    if (!working) {
      if (phase === "confirm") setPhase("review");
      else close();
    }
  }
  return (
    <dialog
      ref={ref}
      className="uninstall"
      aria-labelledby="remove-title"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div className="appHeading">
        <Gem name="apps" />
        <div className="text">
          <h2 id="remove-title" title={app.name}>
            {app.name}
          </h2>
          <small>
            {[app.publisher, app.version, app.size ? size(app.size) : null]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
        {!working && (
          <button className="plain" aria-label="Закрыть окно" onClick={close}>
            <X size={18} />
          </button>
        )}
      </div>
      {phase === "review" && plan && (
        <>
          <h3>Связанные данные</h3>
          {plan.groups.length > 0 && (
            <div className="tabs traceTabs">
              {["Все", "Файлы", "Реестр", "Связи"].map((label) => {
                const count =
                  label === "Все"
                    ? plan.groups.length
                    : plan.groups.filter((g) => section(g) === label).length;
                return (
                  count > 0 && (
                    <button
                      key={label}
                      className={view === label ? "on" : ""}
                      aria-pressed={view === label}
                      onClick={() => setView(label)}
                    >
                      {label} · {count}
                    </button>
                  )
                );
              })}
            </div>
          )}
          <p>
            Отмеченные данные удалятся без корзины после деинсталляции.
            Проверьте профили, настройки и системные связи.
          </p>
          {plan.groups.length > 0 ? (
            <>
              <label className="allTraces">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el)
                      el.indeterminate =
                        visible.some((g) => selected.has(g.id)) && !all;
                  }}
                  onChange={() => {
                    const s = new Set(selected);
                    for (const g of visible)
                      if (all) s.delete(g.id);
                      else s.add(g.id);
                    setSelected(s);
                  }}
                />
                Все в разделе
                <b>
                  Выбрано: {chosen.length} из {plan.groups.length} ·{" "}
                  {size(sum(chosen))}
                </b>
              </label>
              <ScrollBox label="Связанные данные" key={view}>
                {visible.map((g) => (
                  <div key={g.id} className="trace">
                    <div className="line">
                      <label>
                        <input
                          type="checkbox"
                          aria-label={g.kind + " " + g.path}
                          checked={selected.has(g.id)}
                          onChange={() => {
                            const s = new Set(selected);
                            if (s.has(g.id)) s.delete(g.id);
                            else s.add(g.id);
                            setSelected(s);
                          }}
                        />
                        {section(g) === "Реестр" ? (
                          <Database size={20} />
                        ) : section(g) === "Связи" ? (
                          <Link2 size={20} />
                        ) : (
                          <Folder size={20} />
                        )}
                        <span className="text">
                          <b>{g.kind}</b>
                          <small>{g.path}</small>
                        </span>
                      </label>
                      <button
                        className="plain details"
                        aria-expanded={expanded === g.id}
                        onClick={() => {
                          expand(expanded === g.id ? undefined : g.id);
                          setLimit(60);
                        }}
                        title="Состав группы"
                      >
                        {g.size ? size(g.size) : g.count + " зап."}
                        <ChevronRight size={16} />
                      </button>
                    </div>
                    {expanded === g.id && (
                      <div className="traceDetails">
                        {g.details.slice(0, limit).map((text, index) => (
                          <small key={index}>{text}</small>
                        ))}
                        {g.details.length === 0 && (
                          <small>Пустая папка или раздел</small>
                        )}
                        {g.details.length > limit && (
                          <button
                            className="link"
                            onClick={() => setLimit(limit + 60)}
                          >
                            Показать ещё
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </ScrollBox>
            </>
          ) : (
            <div className="empty smallEmpty">
              В проверенных местах связанных данных не найдено
            </div>
          )}
          {plan.skipped > 0 && (
            <small className="warn">
              Пропущено общих или недоступных объектов: {plan.skipped}
            </small>
          )}
        </>
      )}
      {phase === "confirm" && (
        <>
          <h3>
            Удалить программу{chosen.length ? " и выбранные данные" : ""}?
          </h3>
          <p>
            Запустится штатный деинсталлятор или откроются параметры Windows.
            Деинсталлятор может сам удалить часть данных. После проверки
            CleanMyWindows безвозвратно удалит выбранные остатки.
          </p>
          {chosen.length > 0 && (
            <div className="review">
              {chosen.map((g) => (
                <small key={g.id}>
                  {g.kind} · {g.path}
                </small>
              ))}
            </div>
          )}
        </>
      )}
      {(working || phase === "loading") && (
        <div className="empty smallEmpty" role="status">
          <LoaderCircle className="spin" />
          {working
            ? "Завершите удаление в Windows. Идёт проверка…"
            : "Ищем файлы, записи реестра и системные связи…"}
        </div>
      )}
      {phase === "pending" && (
        <>
          <h3>Завершите удаление в Windows</h3>
          <p>
            Удалите «{app.name}» в окне Windows и нажмите «Проверить удаление».
            До подтверждения от Windows файлы останутся на месте.
          </p>
        </>
      )}
      {phase === "done" && result && (
        <>
          <h3>
            <CheckCircle2 size={22} /> Программа удалена
          </h3>
          <p>Дополнительно удалено объектов: {result.removed}.</p>
          {result.skipped > 0 && (
            <p className="warn">Пропущено объектов: {result.skipped}</p>
          )}
          {result.remaining.length > 0 ? (
            <>
              <b>Остались после удаления</b>
              <div className="review">
                {result.remaining.map((s) => (
                  <small key={s}>{s}</small>
                ))}
              </div>
            </>
          ) : (
            <small>В проверенных местах остатков не найдено.</small>
          )}
        </>
      )}
      {message && (
        <p className="warn" role="alert">
          {message}
        </p>
      )}
      {!working && (
        <div className="buttons">
          <button className="soft" onClick={dismiss}>
            {phase === "confirm"
              ? "Назад"
              : ["done", "error"].includes(phase)
                ? "Готово"
                : "Отмена"}
          </button>
          {phase === "review" && (
            <button className="soft accent" onClick={() => setPhase("confirm")}>
              Продолжить
              <ChevronRight size={16} />
            </button>
          )}
          {phase === "confirm" && (
            <button className="soft danger" onClick={remove}>
              <Trash2 size={16} />
              Удалить программу
            </button>
          )}
          {phase === "pending" && (
            <button className="soft accent" onClick={remove}>
              Проверить удаление
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
