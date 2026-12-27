import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { call, preview } from "./api";
import { tr, useLanguage } from "./i18n";
import { Sheet } from "./Safety";
import "./screen.css";

const interval = 120000;
export function ScreenCover({ finish }: { finish?: () => void }) {
  useLanguage();
  const surface = useRef<HTMLDialogElement>(null);
  const [seconds, update] = useState(120);
  const exiting = useRef(false);
  const end = () => {
    if (exiting.current) return;
    exiting.current = true;
    if (finish) {
      finish();
      return;
    }
    void call("display_end").catch(() =>
      getCurrentWindow()
        .close()
        .catch(() => {
          exiting.current = false;
        }),
    );
  };
  useEffect(() => {
    const dialog = surface.current!;
    dialog.showModal();
    let live = true;
    let limit = performance.now() + interval;
    if (!finish)
      void call<number>("display_ready").then(
        (ms) => {
          if (live)
            limit = Math.min(limit, performance.now() + Math.max(0, ms));
        },
        () => {
          if (live) end();
        },
      );
    const tick = () => {
      const left = Math.max(0, Math.ceil((limit - performance.now()) / 1000));
      update(left);
      if (!left) end();
    };
    const timer = window.setInterval(tick, 250);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        end();
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      live = false;
      window.removeEventListener("keydown", key);
      window.clearInterval(timer);
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={surface}
      className="screenCover"
      aria-label={tr("Протирка экрана")}
      onCancel={(e) => {
        e.preventDefault();
        end();
      }}
    >
      <div className="screenExit">
        <span>{tr("Выход по Esc")}</span>
        <time role="timer" dateTime={"PT" + seconds + "S"}>
          {seconds} {tr("с")}
        </time>
        <button className="soft" onClick={end}>
          {tr("Завершить")}
        </button>
      </div>
    </dialog>
  );
}

export function ScreenStart({ close }: { close: () => void }) {
  const [count, set] = useState<number>();
  const [error, warn] = useState("");
  const [active, show] = useState(false);
  useEffect(() => {
    let live = true;
    void call<number>("display_count").then(
      (n) => {
        if (live) set(n);
      },
      (e) => {
        if (live) warn(String(e));
      },
    );
    return () => {
      live = false;
    };
  }, []);
  async function begin() {
    if (!count || active) return;
    show(true);
    warn("");
    if (preview) return;
    try {
      await call("display_start", { count });
      close();
    } catch (e) {
      warn(String(e));
      show(false);
    }
  }
  function finish() {
    if (active && !preview) {
      void call("display_end").catch((e) => warn(String(e)));
    } else close();
  }
  if (active && preview) return <ScreenCover finish={close} />;
  return (
    <Sheet
      title={tr("Протирка экрана")}
      close={finish}
      actions={
        <>
          <button className="soft" onClick={finish}>
            {active ? tr("Завершить") : tr("Отмена")}
          </button>
          {!active && (
            <button className="soft accent" disabled={!count} onClick={begin}>
              {tr("Затемнить экраны")}
            </button>
          )}
        </>
      }
    >
      {count ? (
        <div className="helpLine">
          <b>{tr("Подключено экранов")}</b>
          <b>{count}</b>
        </div>
      ) : (
        !error && <p role="status">{tr("Получаем сведения…")}</p>
      )}
      <p>
        {tr(
          "Экраны станут чёрными на две минуты. Нажмите Esc или «Завершить», чтобы выйти раньше. Клавиатура и мышь продолжат работать.",
        )}
      </p>
      {preview && (
        <small>{tr("В деморежиме затемнится только это окно.")}</small>
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
