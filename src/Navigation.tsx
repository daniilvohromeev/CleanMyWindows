import { useId, useSyncExternalStore } from "react";
import { Settings } from "./Glyphs";
import { RailIcon } from "./Scene";
import { tr } from "./i18n";
import { jobs, type Mark } from "./jobs";

// Compact and expanded buttons share the same 50px continuous corners.
// The marker has a separate paint box. It never recentres the icon.
export function JobMark({ mark }: { mark: Mark }) {
  const progress = mark.fraction || undefined;
  return (
    <span aria-hidden="true" className="jobMark" data-phase={mark.phase}>
      {mark.phase === "working" ? (
        <svg
          viewBox="0 0 20 20"
          className={progress == null ? "jobUnknown" : "jobKnown"}
        >
          <circle
            cx="10"
            cy="10"
            r="5"
            fill="none"
            stroke="currentColor"
            strokeWidth="10"
            pathLength="1"
            strokeDasharray={String(progress ?? 0.35) + " 1"}
          />
        </svg>
      ) : mark.phase === "done" ? (
        <svg viewBox="0 0 20 20">
          <path
            d="M5.2 10.1 8.6 13.4 15 6.6"
            pathLength="1"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.25"
          />
        </svg>
      ) : null}
    </span>
  );
}
export function NavigationItem({
  name,
  label,
  selected,
  disabled,
  open,
}: {
  name: string;
  label: string;
  selected: boolean;
  disabled: boolean;
  open: () => void;
}) {
  const mark = useSyncExternalStore(jobs.subscribe, jobs.snapshot)[name];
  const description = useId();
  const state =
    mark?.phase === "working"
      ? tr("Выполняется")
      : mark?.phase === "ready"
        ? tr("Результаты доступны")
        : tr("Выполнено");
  return (
    <button
      aria-label={label}
      title={mark ? label + " — " + state : label}
      aria-current={selected ? "page" : undefined}
      aria-describedby={mark ? description : undefined}
      className={"nav " + (selected ? "chosen" : "")}
      data-module={name}
      data-status={mark?.phase}
      disabled={disabled}
      onClick={open}
    >
      <span className={"badge badge-" + name}>
        {name === "settings" ? (
          <Settings size={20} />
        ) : (
          <RailIcon name={name} />
        )}
      </span>
      <span className="navname">{label}</span>
      {mark && (
        <>
          <JobMark mark={mark} />
          <span className="operationLabel" id={description}>
            {state}
          </span>
        </>
      )}
    </button>
  );
}
