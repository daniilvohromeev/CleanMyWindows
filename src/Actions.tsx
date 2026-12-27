import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type KeyboardEvent as KeyEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  File,
  Info,
  ShieldPlus,
  TrashRed,
} from "./Glyphs";
import { tr } from "./i18n";
import { category, size, type Item } from "./api";

export type Action = {
  title: string;
  icon: ReactNode;
  run: () => void;
  disabled?: boolean;
  danger?: boolean;
};
type Anchor = MouseEvent<HTMLElement> | KeyEvent<HTMLElement>;
type Popup = {
  label: string;
  icon: ReactNode;
  detail: string;
  actions: Action[];
  x: number;
  y: number;
  focus: HTMLElement;
};
export function menuKey(e: KeyEvent<HTMLElement>) {
  return (e.key === "F10" && e.shiftKey) || e.key === "ContextMenu";
}
export function useActions() {
  const [popup, open] = useState<Popup>();
  function show(
    e: Anchor,
    label: string,
    detail: string,
    actions: Action[],
    icon: ReactNode = <File />,
  ) {
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    const box = target.getBoundingClientRect();
    const point = "clientX" in e && (e.clientX !== 0 || e.clientY !== 0);
    open({
      label,
      detail,
      icon,
      actions,
      x: point ? e.clientX : box.left + 20,
      y: point ? e.clientY : box.bottom,
      focus: target,
    });
  }
  return {
    show,
    menu: popup && <Menu popup={popup} dismiss={() => open(undefined)} />,
  };
}
function Menu({ popup, dismiss }: { popup: Popup; dismiss: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  function close() {
    dismiss();
    if (popup.focus.isConnected) popup.focus.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    function place() {
      const width = el.offsetWidth,
        height = el.offsetHeight;
      el.style.left =
        Math.max(
          12,
          Math.min(
            innerWidth - width - 12,
            popup.x + width > innerWidth - 16
              ? popup.x - width - 4
              : popup.x + 4,
          ),
        ) + "px";
      el.style.top =
        Math.max(
          12,
          Math.min(
            innerHeight - height - 12,
            popup.y + height > innerHeight - 16
              ? popup.y - height - 4
              : popup.y + 4,
          ),
        ) + "px";
    }
    function outside(e: Event) {
      if (!el.contains(e.target as Node)) dismiss();
    }
    function key(e: KeyboardEvent) {
      const commands = [
        ...el.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
      ];
      if (["Escape", "Tab"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (
        !["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key) ||
        !commands.length
      )
        return;
      const index = commands.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      e.preventDefault();
      e.stopPropagation();
      commands[
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? commands.length - 1
            : (index + commands.length + (e.key === "ArrowUp" ? -1 : 1)) %
              commands.length
      ].focus({ preventScroll: false });
    }
    place();
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({
      preventScroll: true,
    });
    window.addEventListener("resize", place);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key, true);
    document.addEventListener("scroll", outside, true);
    return () => {
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key, true);
      document.removeEventListener("scroll", outside, true);
    };
  }, [popup]);
  return createPortal(
    <div
      role="menu"
      aria-label={popup.label}
      ref={ref}
      className="lensMenu popupSurface commandPopup"
    >
      <div className="menuName">
        {popup.icon}
        <span title={popup.label}>{popup.label}</span>
        <small>{popup.detail}</small>
      </div>
      {popup.actions.map((a, i) => (
        <button
          key={i}
          role="menuitem"
          className={a.danger ? "diskRemove" : undefined}
          disabled={a.disabled}
          onClick={() => {
            close();
            a.run();
          }}
        >
          {a.icon}
          <span>{a.title}</span>
        </button>
      ))}
    </div>,
    popup.focus.closest("dialog") ?? document.body,
  );
}
export type FileMenu = (e: Anchor, file: Item, group?: Item[]) => void;
export function fileActions(
  item: Item,
  selected: boolean,
  protectedItem: boolean,
  review: () => void,
  mark: () => void,
  look: () => void,
  properties: () => void,
  reveal: () => void,
  protect: () => void,
  notify: (message: unknown) => void,
) {
  const rows: Action[] = [
    {
      title: selected ? tr("Снять выбор") : tr("Отметить"),
      icon: <Check />,
      run: mark,
      disabled: protectedItem && !selected,
    },
    ...(item.cloud
      ? []
      : [{ title: tr("Быстрый просмотр"), icon: <Eye />, run: look }]),
    { title: tr("Сведения"), icon: <Info />, run: properties },
    { title: tr("В Проводнике"), icon: <ExternalLink />, run: reveal },
    {
      title: tr("Скопировать путь"),
      icon: <Copy />,
      run: () => {
        navigator.clipboard.writeText(item.path).then(
          () => notify(tr("Путь скопирован")),
          () => notify(tr("Не удалось скопировать путь")),
        );
      },
    },
    { title: tr("Добавить в исключения"), icon: <ShieldPlus />, run: protect },
  ];
  rows.push({
    title: category(item) === "cloud" ? tr("Только в облаке") : tr("Удалить… "),
    icon: <TrashRed />,
    danger: !item.cloud,
    disabled: protectedItem,
    run: review,
  });
  return rows;
}
export function localTitle(item: Item) {
  return [item.path.split(/[\\/]/).at(-1) ?? "", size(item.size)] as const;
}
