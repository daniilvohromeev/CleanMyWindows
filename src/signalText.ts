import { tr, locale } from "./i18n";
import type { Assessment, Signal } from "./assessment";
import { size } from "./api";
export function healthStatus(health: Assessment) {
  switch (health.primary?.kind) {
    case "space":
      return tr("Мало свободного места");
    case "disk":
      return tr("Проверьте состояние накопителя");
    case "memory":
      return tr("Высокая загрузка памяти");
    case "power":
      return tr("Батарея разряжается");
    case "capacity":
      return tr("Снижена ёмкость батареи");
    case "cpu":
      return tr("Высокая нагрузка на процессор");
    case "temperature":
      return tr("Превышен порог температуры");
    case "recycle":
      return tr("Пора проверить корзину");
    default:
      return health.incomplete
        ? tr("Недостаточно данных")
        : tr("Памяти и места на диске достаточно");
  }
}
export function cause(signal: Signal) {
  const name = signal.name || "",
    value = signal.value;
  switch (signal.kind) {
    case "space":
      return [
        tr("Мало места на диске") + " " + name,
        tr("Свободно ") + size(value),
        tr(
          "Проверьте крупные папки на выбранном диске. Удаление выполняется только после просмотра.",
        ),
      ];
    case "disk":
      return [
        tr("Сохраните резервную копию данных"),
        name,
        tr(
          "Windows сообщает о проблеме накопителя. Сохраните важные файлы на другом носителе перед обслуживанием.",
        ),
      ];
    case "capacity":
      return [
        tr("Снижена ёмкость батареи"),
        name + "  " + value + "%",
        tr(
          "Полная ёмкость меньше 80% от заводской. Сравните несколько замеров. Это ориентир для проверки, а не прогноз поломки.",
        ),
      ];
    case "recycle":
      return [
        tr("Пора проверить корзину"),
        size(value),
        tr(
          "Порог относится к уже удалённым файлам в корзине Windows. Просмотрите содержимое перед очисткой.",
        ),
      ];
    case "memory":
      return [
        tr("Высокая загрузка памяти"),
        value + "%",
        tr(
          "Проверьте приложения с большим рабочим набором. Сохраните документы перед закрытием окон.",
        ),
      ];
    case "cpu":
      return [
        tr("Высокая нагрузка на процессор"),
        value + "%",
        tr(
          "Зафиксировано три измерения от 90% подряд. Дождитесь окончания обработки или проверьте список процессов.",
        ),
      ];
    case "temperature":
      return [
        tr("Превышен порог температуры"),
        name + "  " + value.toLocaleString(locale()) + " °C",
        tr("Сравните измерение с порогом, выбранным для этого датчика."),
      ];
    case "power":
      return [
        tr("Батарея разряжается"),
        value + "%",
        tr(
          "Windows сообщает о работе от батареи и заряде до 15%. Посмотрите, какие процессы нагружают CPU.",
        ),
      ];
  }
}
