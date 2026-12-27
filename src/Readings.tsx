import { useEffect, useRef, useState, type ReactNode } from "react";
import { call, date, size } from "./api";
import { tr, locale } from "./i18n";
import { Sheet } from "./Safety";
import { ChevronRight } from "./Glyphs";
import { pct, rate, memory, type Sample } from "./monitoring";

export type Reading = "cpu" | "ram" | "gpu" | "power" | "network";
export const readingTitle = (id: Reading) =>
  ({
    cpu: tr("Процессор"),
    ram: tr("Память"),
    gpu: "GPU",
    power: tr("Энергопотребление"),
    network: tr("Сеть"),
  })[id];
type Consumer = {
  id: string;
  group: string;
  pid: number;
  name: string;
  cpu?: number | null;
  size?: number | null;
  sustained?: number | null;
  hung: boolean;
};
const round = (n: number) =>
  n.toLocaleString(locale(), { maximumFractionDigits: 1 });
const bytes = (v?: number | null) => (v == null ? tr("Нет данных") : size(v));
const percent = (v?: number | null) =>
  v == null ? tr("Нет данных") : round(v) + "%";
const metric = (name: string, value: ReactNode, hint?: string) => (
  <div className="line metric" key={name}>
    <span className="text">
      <b>{name}</b>
      {hint && <small>{hint}</small>}
    </span>
    <b>{value}</b>
  </div>
);
function Consumers({
  kind,
  open,
}: {
  kind: Reading;
  open: (s: string) => void;
}) {
  const [rows, load] = useState<Consumer[]>([]),
    [error, warn] = useState("");
  const ram = kind === "ram";
  const power = kind === "power";
  const score = (r: Consumer) => (ram ? r.size : power ? r.sustained : r.cpu);
  useEffect(() => {
    let active = true,
      reading = false;
    async function read() {
      if (!active || reading || document.hidden) return;
      reading = true;
      try {
        const data = await call<Consumer[]>("monitor_consumers");
        if (active) {
          load(data);
          warn("");
        }
      } catch (e) {
        if (active) warn(String(e));
      } finally {
        reading = false;
      }
    }
    void read();
    const timer = setInterval(read, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  const grouped = new Map<string, Consumer[]>();
  for (const entry of rows) {
    if (score(entry) == null) continue;
    const key = ram ? entry.group : entry.id;
    const list = grouped.get(key) ?? [];
    list.push(entry);
    grouped.set(key, list);
  }
  const total = (list: Consumer[]) =>
    list.reduce((n, r) => n + (score(r) ?? 0), 0);
  const amounts = [...grouped]
    .map(([key, list]) => ({ key, list, sum: total(list) }))
    .sort((a, b) => b.sum - a.sum)
    .slice(0, 8);
  function item(r: Consumer, nested = false) {
    return (
      <button
        className="line consumer"
        key={r.id}
        onClick={() => open("process/" + r.id)}
        title={tr("Показать в диспетчере задач приложения")}
      >
        <span className="text">
          <b>{nested ? "PID " + r.pid : r.name}</b>
          {(!nested || r.hung) && (
            <small>
              {!nested && "PID " + r.pid}
              {r.hung ? "  " + tr("Не отвечает") : ""}
            </small>
          )}
        </span>
        <b>{ram ? bytes(r.size) : percent(score(r))}</b>
        <ChevronRight size={16} />
      </button>
    );
  }
  return (
    <>
      <h3>
        {ram
          ? tr("Больше всего памяти")
          : power
            ? tr("Устойчивая нагрузка")
            : tr("Активные процессы")}
      </h3>
      {error ? (
        <p role="alert">{error}</p>
      ) : !amounts.length ? (
        <p>
          {power
            ? tr("Ждём несколько замеров. Одного всплеска недостаточно.")
            : tr("Получаем сведения…")}
        </p>
      ) : (
        amounts.map(({ key, list, sum }) =>
          list.length === 1 ? (
            item(list[0])
          ) : (
            <details className="processGroup" key={key}>
              <summary className="line">
                <span className="text">
                  <b>{list[0].name}</b>
                  <small>
                    {tr("Процессы")}{" "}
                    <span className="quantity">{list.length}</span>
                  </small>
                </span>
                <b>{size(sum)}</b>
                <ChevronRight size={16} />
              </summary>
              {list
                .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
                .map((r) => item(r, true))}
            </details>
          ),
        )
      )}
      <p>
        {ram
          ? tr(
              "Рабочие наборы процессов могут включать общие страницы. Сумма не равна занятой памяти ПК.",
            )
          : power
            ? tr(
                "Показана типичная доля CPU за последние замеры. Это косвенная оценка нагрузки без учёта дисплея и видеокарты. Ватты не измеряются.",
              )
            : tr(
                "Доля CPU по времени процессов на всех ядрах. Выберите строку, чтобы проверить процесс.",
              )}
      </p>
    </>
  );
}
type Transfer = {
  download: number;
  upload: number;
  latency: number;
  timestamp: number;
};
function SpeedTest() {
  const [active, enable] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [result, save] = useState<Transfer>();
  const job = useRef("");
  function stop() {
    if (job.current)
      void call("network_stop", { job: job.current }).catch((e) =>
        warn(String(e)),
      );
  }
  useEffect(() => () => stop(), []);
  async function run() {
    if (!active || job.current) return;
    warn("");
    save(undefined);
    wait(true);
    enable(false);
    job.current = crypto.randomUUID();
    try {
      save(await call<Transfer>("network_test", { job: job.current }));
    } catch (e) {
      warn(String(e));
    } finally {
      job.current = "";
      wait(false);
    }
  }
  return (
    <div className="manualSpeed">
      <h3>{tr("Проверка скорости")}</h3>
      <p>
        {tr(
          "Тест обращается к speed.cloudflare.com. Примерно 10 МБ трафика плюс служебные данные. Сервис увидит ваш IP-адрес. Содержимое файлов не отправляется.",
        )}
      </p>
      {busy ? (
        <button className="soft" onClick={stop}>
          {tr("Стоп")}
        </button>
      ) : (
        <>
          <label className="reviewConsent">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => enable(e.target.checked)}
            />
            {tr("Разрешить один сетевой тест")}
          </label>
          <button className="soft accent" disabled={!active} onClick={run}>
            {result || error
              ? tr("Повторить измерение")
              : tr("Начать измерение")}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div className="transferResult" role="status">
          {metric(tr("Получение"), round(result.download) + tr(" Мбит/с"))}
          {metric(tr("Отправка"), round(result.upload) + tr(" Мбит/с"))}
          {metric(tr("Отклик HTTPS"), round(result.latency) + tr(" мс"))}
          <small>{date(result.timestamp)}</small>
          <p>
            {tr(
              "Скорость рассчитана по времени передачи тестовых данных. Отклик измерен отдельно по трём коротким запросам. Результат относится к этому серверу и текущей сети.",
            )}
          </p>
        </div>
      )}
    </div>
  );
}
function NetworkInfo({ s, compact }: { s?: Sample; compact: boolean }) {
  const kinds: Record<string, string> = {
    wifi: "Wi-Fi",
    ethernet: "Ethernet",
    tunnel: tr("Туннель"),
    cell: tr("Мобильная сеть"),
    other: tr("Тип неизвестен"),
  };
  return (
    <>
      {s?.links == null ? (
        <p>{tr("Windows не передала список подключений.")}</p>
      ) : !s.links.length ? (
        <p>{tr("Нет активных подключений")}</p>
      ) : (
        s.links.map((link, i) => (
          <div key={i} className="line metric">
            <span className="text">
              <b>{link.name || kinds[link.kind]}</b>
              <small>
                {[
                  kinds[link.kind] !== link.name ? kinds[link.kind] : "",
                  link.route ? tr("Основной маршрут") : "",
                  link.measured ? "" : tr("Без повторного учёта трафика"),
                ]
                  .filter(Boolean)
                  .join("  ")}
              </small>
              <small>
                {tr("Наблюдается с")} {date(link.observed)}
              </small>
            </span>
          </div>
        ))
      )}
      {metric(
        tr("VPN Windows"),
        s?.vpn == null
          ? tr("Нет данных")
          : s.vpn
            ? tr("Подключено")
            : tr("Не обнаружен"),
      )}
      {metric(tr("Получение"), s?.rx == null ? tr("Нет данных") : rate(s.rx))}
      {metric(tr("Отправка"), s?.tx == null ? tr("Нет данных") : rate(s.tx))}
      <p>
        {tr(
          "Фоновые значения показывают трафик физических адаптеров. Windows сообщает только о своих VPN-подключениях. Нулевой трафик возможен при работающем соединении.",
        )}
      </p>
      {!compact && <SpeedTest />}
    </>
  );
}
export function Readings({
  sample: s,
  kind,
  open,
  compact = false,
}: {
  sample?: Sample;
  kind: Reading;
  open: (page: string) => void;
  compact?: boolean;
}) {
  const m = s?.details,
    p = m?.pagefiles;
  return (
    <div className={"readings" + (compact ? " miniReadings" : "")}>
      {kind === "cpu" && (
        <>
          {metric(tr("Приложения"), percent(s?.utilization?.user))}
          {metric(tr("Ядро Windows"), percent(s?.utilization?.kernel))}
          {metric(tr("Простой"), percent(s?.utilization?.idle))}
        </>
      )}
      {kind === "gpu" && (
        <>
          {metric(tr("Самый загруженный блок"), percent(s?.gpu))}
          <p>
            {tr(
              "Используем доступные счётчики движков GPU в Windows. Если драйвер не предоставляет данные, значение остаётся неизвестным.",
            )}
          </p>
        </>
      )}
      {kind === "power" &&
        metric(
          tr("Батарея"),
          pct(s?.battery?.percent),
          s?.battery?.charging
            ? tr("Заряжается")
            : s?.battery?.ac === true
              ? tr("От сети")
              : s?.battery?.ac === false
                ? tr("От батареи")
                : tr("Нет данных"),
        )}
      {kind === "ram" && (
        <>
          {metric(
            tr("Нагрузка на память"),
            s?.pressure === "high"
              ? tr("Высокая")
              : s?.pressure === "watch"
                ? tr("Повышена")
                : s?.pressure === "normal"
                  ? tr("В норме")
                  : tr("Нет данных"),
            tr("Учитываются доступная RAM и близость к лимиту выделения."),
          )}
          {metric(
            tr("Занято"),
            s?.total && s.available != null
              ? bytes(s.total - s.available)
              : tr("Нет данных"),
            pct(memory(s)),
          )}
          {metric(tr("Доступно"), bytes(s?.available))}
        </>
      )}
      {["cpu", "ram", "power"].includes(kind) && (
        <Consumers kind={kind} open={open} />
      )}
      {kind === "ram" && (
        <>
          <h3>{tr("Счётчики Windows")}</h3>
          {metric(
            tr("Выделено"),
            m
              ? bytes(m.committed) + tr(" из ") + bytes(m.limit)
              : tr("Нет данных"),
          )}
          {metric(tr("Пик выделения"), bytes(m?.peak))}
          {metric(tr("Системный кэш"), bytes(m?.system_cache))}
          {metric(tr("Выгружаемый пул"), bytes(m?.paged_pool))}
          {metric(tr("Невыгружаемый пул"), bytes(m?.nonpaged_pool))}
          {metric(
            tr("Файл подкачки"),
            !p
              ? tr("Нет данных")
              : p.count === 0
                ? tr("Не настроен")
                : bytes(p.used) + tr(" из ") + bytes(p.total),
          )}
          <p>
            {tr(
              "Эти счётчики пересекаются. Выделение включает виртуальную память, обеспеченную RAM или подкачкой. Размер сжатой памяти этим способом не измеряется.",
            )}
          </p>
        </>
      )}
      {kind === "network" && <NetworkInfo s={s} compact={compact} />}
    </div>
  );
}
export function ReadingSheet({
  sample,
  kind,
  close,
  open,
}: {
  sample?: Sample;
  kind: Reading;
  close: () => void;
  open: (r: string) => void;
}) {
  return (
    <Sheet title={readingTitle(kind)} wide close={close}>
      <Readings
        sample={sample}
        kind={kind}
        open={(key) => {
          close();
          requestAnimationFrame(() => open(key));
        }}
      />
    </Sheet>
  );
}
