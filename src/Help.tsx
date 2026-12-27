import { createContext, useContext, useState } from "react";
import { version } from "../package.json";
import { call, preview } from "./api";
import { locale, tr } from "./i18n";
import { Sheet } from "./Safety";
import { Select } from "./Controls";
import { ArrowUpRight, Copy } from "./Glyphs";

type Context = {
  page: string;
  tab?: string;
  title: string;
  online: boolean;
  failure?: boolean;
  feedback?: boolean;
  close: () => void;
};
type Note = [string, string, string?];
function subject({ page, tab, title, online }: Context): Note {
  if (online && page === "tools")
    return [
      "Gmail",
      tr(
        "Фильтры и предварительный просмотр читают почту только после подключения. Архив убирает письма из входящих. Для отписки откроется Gmail.",
      ),
      "online",
    ];
  if (online || page === "cloud")
    return [
      tr("Локальная копия или облачный файл"),
      tr(
        "«Только в облаке» освобождает место на этом ПК. Оригинал остаётся в OneDrive. Если Windows не подтвердила синхронизацию, копию пропускаем. Удаление через интернет меняет файлы в аккаунте и на связанных устройствах.",
      ),
      "online",
    ];
  if (page === "files") {
    if (tab === "lost")
      return [
        tr("Потеряшки"),
        tr(
          "Ищем следы удалённых программ в папках данных и игровых библиотеках. Пропускаем файлы, связанные с установленными приложениями, службами и работающими процессами. Откройте «Область проверки» и выберите «Почему папка пропущена?».",
        ),
      ];
    if (tab === "duplicates")
      return [
        tr("Дубликаты"),
        tr(
          "В каждой группе оставляем хотя бы одну копию. Щит закрепляет нужную. Стрелками переходите между строками. Ctrl+Пробел меняет выбор, а Esc отменяет подтверждение.",
        ),
      ];
    if (tab === "photos")
      return [
        tr("Похожие снимки"),
        tr(
          "Откройте группу и сравните снимки перед выбором. Визуально похожие кадры могут различаться качеством и содержанием.",
        ),
      ];
    if (tab === "installers")
      return [
        tr("Установщики"),
        tr(
          "Сверьте издателя и версию установленной программы. Образы и файлы без подтверждённой связи стоит проверить вручную.",
        ),
      ];
    return [
      title,
      tr(
        "Выберите личные папки, том или отдельную папку. Стрелки раскрывают ветви дерева. Перед удалением сверьте пути. Файлы удаляются навсегда без корзины.",
      ),
    ];
  }
  if (page === "speed") {
    if (tab === "health")
      return [
        tr("Состояние ПК"),
        tr(
          "Если график остановился, проверьте время последнего замера и повторите чтение. Некоторые ПК не передают температуру и износ диска. Доступные показатели продолжат обновляться.",
        ),
      ];
    if (tab === "startup" || tab === "background")
      return [
        tab === "startup" ? tr("Автозагрузка") : tr("Фоновые элементы"),
        tr(
          "Сначала отключите лишний запуск. Удаление записи автозагрузки оставляет программу на диске. Службы, драйверы и защищённые задачи доступны для просмотра.",
        ),
      ];
    return [
      title,
      tr(
        "Откройте диспетчер задач, чтобы найти источник нагрузки. Сохраните изменения перед завершением программы.",
      ),
    ];
  }
  if (page === "apps")
    return [
      title,
      tr(
        "Перед удалением проверьте выбранную программу и список связанных файлов, записей реестра и ярлыков. Профиль может содержать личные данные. После деинсталляции связи проверяются повторно.",
      ),
    ];
  if (page === "privacy")
    return [
      title,
      tr(
        "Перед проверкой кэша закройте браузер. Данные сайтов, история и расширения требуют отдельного доступа. Удаление данных сайта может завершить сеанс на этом сайте.",
      ),
      "browser",
    ];
  if (page === "space")
    return [
      title,
      tr(
        "Круги показывают размер папок и файлов. Наведите указатель для просмотра пути. Нажмите правой кнопкой или Shift+F10, чтобы открыть меню. Перед удалением папки проверьте её содержимое.",
      ),
    ];
  if (page === "clean")
    return [
      title,
      tr(
        "В «Области проверки» видны недоступные и пропущенные источники. Закройте занятые программы и повторите проверку. Очистка после подтверждения необратима.",
      ),
    ];
  if (page === "history")
    return [
      title,
      tr(
        "Выберите операцию, чтобы сверить результат и пропуски. Перед сохранением обезличенного отчёта вы увидите его содержимое.",
      ),
    ];
  if (page === "assistant")
    return [
      title,
      tr(
        "Откройте рекомендацию, чтобы проверить источник и дату замера. В настройках монитора можно отключить уведомления.",
      ),
    ];
  if (page === "settings")
    return [
      title,
      tr(
        "Ctrl+, открывает поиск настроек. В разделе помощи проверьте доступность компонентов Windows. Esc возвращает на предыдущий экран.",
      ),
    ];
  if (page === "tools")
    return [
      title,
      tr(
        "Закрепите нужные инструменты. Стрелка наружу открывает окно Windows. Кнопка возврата восстанавливает поиск и позицию в списке.",
      ),
    ];
  if (page === "vault")
    return [
      title,
      tr(
        "Здесь доступны файлы, перемещённые прежними версиями. Для восстановления нужен свободный исходный путь. Новая очистка удаляет файлы навсегда.",
      ),
    ];
  return [
    title,
    tr(
      "Выберите состав проверки и запустите сканирование. Откройте план действий, проверьте файлы и снимите ненужные отметки. Удаление начинается только после подтверждения.",
    ),
  ];
}

// No history record, user label, error body, filesystem path or URL enters the preview.
function previewText(page: string) {
  const sections: Record<string, string> = {
    smart: tr("Умная проверка"),
    clean: tr("Очистка"),
    privacy: tr("Приватность"),
    speed: tr("Быстродействие"),
    apps: tr("Приложения"),
    files: tr("Мои файлы"),
    space: tr("Анализ диска"),
    cloud: tr("Облако"),
    tools: tr("Мои инструменты"),
    history: tr("История"),
    assistant: tr("Помощник"),
    settings: tr("Настройки"),
    vault: tr("Файлы из прошлых версий"),
  };
  return [
    [tr("Версия"), "CleanMyWindows " + version],
    [tr("Язык"), locale() === "ru" ? "Русский" : "English"],
    [
      tr("Раздел"),
      Object.hasOwn(sections, page) ? sections[page] : "CleanMyWindows",
    ],
    [tr("Размер окна"), innerWidth + " × " + innerHeight],
  ];
}
export const ErrorHelp = createContext<() => void>(() => {});
export function HelpLink() {
  const open = useContext(ErrorHelp);
  return (
    <button className="link" onClick={open}>
      {tr("Что делать")}
    </button>
  );
}
export function Help(context: Context) {
  const [feedback, show] = useState(!!context.feedback);
  const [topic, choose] = useState(
    context.page === "files" && context.tab === "lost" ? "leftovers" : "bug",
  );
  const [copied, mark] = useState(false),
    [error, warn] = useState("");
  const [rows] = useState(() => previewText(context.page));
  const options = {
    bug: tr("Сбой приложения"),
    leftovers: tr("Ошибка в потеряшках"),
    idea: tr("Предложение"),
    private: tr("Уязвимость"),
  };
  const [title, hint, doc] = subject(context);
  const open = (topic: string) => {
    warn("");
    if (preview) {
      warn(tr("В деморежиме ссылка на GitHub отключена."));
      return;
    }
    void call("support_link", { topic }).catch((e) => warn(String(e)));
  };
  const secret = topic === "private";
  return (
    <Sheet
      title={feedback ? tr("Обратная связь") : title}
      close={context.close}
      actions={
        <>
          <button
            className="soft"
            onClick={() => {
              warn("");
              show(!feedback);
            }}
          >
            {feedback ? tr("Справка") : tr("Обратная связь")}
          </button>
          {feedback ? (
            <button className="soft accent" onClick={() => open(topic)}>
              {secret ? tr("Закрытая форма GitHub") : tr("Форма GitHub")}
              <ArrowUpRight size={16} />
            </button>
          ) : (
            <button className="soft accent" onClick={context.close}>
              {tr("Готово")}
            </button>
          )}
        </>
      }
    >
      {feedback ? (
        <>
          <div className="helpLine">
            <b>{tr("Тип обращения")}</b>
            <Select
              label={tr("Тема обращения")}
              options={options}
              value={topic}
              change={(k) => {
                choose(k);
                warn("");
              }}
            />
          </div>
          <p>
            {secret
              ? tr(
                  "Откроется закрытый канал для уязвимостей. Не прикладывайте токены, личные данные и исходные журналы.",
                )
              : tr(
                  "Обращение на GitHub будет публичным. Для уязвимости выберите закрытую форму. Вы сами решаете, что вставить и отправить.",
                )}
          </p>
          <div className="helpLine">
            <b>{tr("Данные для отзыва")}</b>
            <button
              className="link"
              onClick={() =>
                navigator.clipboard
                  .writeText(rows.map((pair) => pair.join("  ")).join("\n"))
                  .then(
                    () => mark(true),
                    () => warn(tr("Выделите и скопируйте данные вручную.")),
                  )
              }
            >
              <Copy size={16} />
              {copied ? tr("Скопировано") : tr("Скопировать")}
            </button>
          </div>
          <dl className="feedbackDetails">
            {rows.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <small>{tr("В форму ничего не передаётся автоматически.")}</small>
        </>
      ) : (
        <>
          <p>{hint}</p>
          {context.failure && (
            <p>
              {tr(
                "При сбое проверьте доступность компонентов в настройках. Перед повторной попыткой сверьте выполненные операции в истории.",
              )}
            </p>
          )}
          <button
            className="link"
            onClick={() =>
              open(doc ?? (locale() === "en" ? "guide_en" : "guide"))
            }
          >
            {doc === "browser"
              ? tr("Подключение браузера")
              : doc === "online"
                ? tr("Подключение аккаунта")
                : tr("Руководство на GitHub")}
            <ArrowUpRight size={16} />
          </button>
        </>
      )}
      {error && <p role="status">{error}</p>}
    </Sheet>
  );
}
