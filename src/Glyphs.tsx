import type { ReactNode, SVGProps } from "react";

// One set of small enamel objects per webview. A symbol is drawn once even
// when a file list shows many copies. All lighting comes from the upper left.
const enamels = {
  pearl: ["#fff", "#dff7ff", "#8bbdff", "#4179bb", "#28538e"],
  cobalt: [
    "var(--enamel-top, #bceaff)",
    "var(--enamel-hi, #52bdff)",
    "var(--enamel-mid, #167ef0)",
    "var(--enamel-base, #0042b8)",
    "var(--enamel-edge, #002d80)",
  ],
  navy: ["#9dc8ff", "#6196d8", "#3164af", "#153f86", "#102e66"],
  lagoon: ["#cffffb", "#5ff2e3", "#16bbb5", "#0e758c", "#0b496a"],
  jade: ["#d0ffdf", "#62edb9", "#00b388", "#017882", "#075361"],
  rose: ["#ffd6e5", "#ff91af", "#ef416c", "#b20e49", "#810536"],
  amber: ["#fff6b8", "#ffdb76", "#ffa32d", "#da5c09", "#a74107"],
  violet: ["#eee5ff", "#c3a9ff", "#8666ed", "#5534bd", "#391987"],
  ink: ["#5178a8", "#32517e", "#163966", "#071c47", "#051536"],
  snow: ["#fff", "#fff", "#f5fbff", "#bdd9ff", "#547fc9"],
  steel: [
    "var(--toolShine)",
    "var(--toolHi)",
    "var(--toolMid)",
    "var(--toolLo)",
    "var(--toolEdge)",
  ],
} as const;
type Tone = keyof typeof enamels;
const paint = (tone: Tone) =>
  tone === "steel"
    ? "var(--action-ink, url(#cmw-ink-steel))"
    : "url(#cmw-ink-" + tone + ")";
const disc = (x = 16, y = 15, r = 12) =>
  "M" +
  (x - r) +
  " " +
  y +
  "a" +
  r +
  " " +
  r +
  " 0 1 0 " +
  r * 2 +
  " 0a" +
  r +
  " " +
  r +
  " 0 1 0 " +
  -r * 2 +
  " 0";
const panel = (x: number, y: number, w: number, h: number, r: number) =>
  "M" +
  (x + r) +
  " " +
  y +
  "h" +
  (w - r * 2) +
  "q" +
  r +
  " 0 " +
  r +
  " " +
  r +
  "v" +
  (h - r * 2) +
  "q0 " +
  r +
  " " +
  -r +
  " " +
  r +
  "h" +
  (2 * r - w) +
  "q" +
  -r +
  " 0 " +
  -r +
  " " +
  -r +
  "v" +
  (2 * r - h) +
  "q0 " +
  -r +
  " " +
  r +
  " " +
  -r +
  "Z";
function form(d: string, tone: Tone = "cobalt", depth = 1.45) {
  return (
    <g fillRule="evenodd" strokeLinejoin="round">
      <path
        d={d}
        transform={"translate(0 " + depth + ")"}
        fill={enamels[tone][4]}
        stroke={enamels[tone][4]}
        strokeWidth=".8"
      />
      <path
        d={d}
        fill={paint(tone)}
        stroke="url(#cmw-shine)"
        strokeWidth=".85"
      />
    </g>
  );
}
function bar(d: string, width = 3.3, tone: Tone = "steel") {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path
        d={d}
        strokeWidth={width + 0.15}
        stroke={enamels[tone][4]}
        transform="translate(0 0.5)"
      />
      <path d={d} strokeWidth={width} stroke={paint(tone)} />
      <path
        d={d}
        strokeWidth={width * 0.36}
        stroke="url(#cmw-shine)"
        opacity=".42"
        transform={"translate(0 " + -width * 0.22 + ")"}
      />
    </g>
  );
}
function mark(d: string, width = 2.7, color = "#fff") {
  return (
    <path
      fill="none"
      d={d}
      strokeLinecap="round"
      strokeLinejoin="round"
      stroke={color}
      strokeWidth={width}
    />
  );
}
function shine(d: string) {
  return <path fill="url(#cmw-frost)" d={d} />;
}
function cap(tone: Tone, center: ReactNode, r = 12.4) {
  return (
    <>
      {form(disc(16, 15, r), tone)}
      {shine("M5.2 14A11 11 0 0 1 25 8 Q18 18 5.2 17Z")}
      {center}
    </>
  );
}
const tick = "M10 15.4 14 19.3 22 10.6";
const plus = "M10 15H22M16 9V21";
const cross = "M11 10L21 20M11 20L21 10";
const clock = "M16 7.8V15L21.3 18";
const check = mark(tick, 3.35);
function shield(stamp: string, tone: Tone = "cobalt") {
  const shape =
    "M16 1.8Q21 5 27 5.7V14.6Q26.6 23.4 16 28.6Q5.4 23.7 5 14.6V5.7Q10.4 5 16 1.8Z";
  return (
    <>
      {form(shape, "pearl", 1.3)}
      {form(
        "M16 4.5Q19 6.4 24.7 7.6V14.5Q24.3 22.1 16 25.9Q7.7 22.1 7.3 14.5V7.6Q12.4 6.5 16 4.5Z",
        tone,
        0.65,
      )}
      {shine("M7.8 7.9Q12 7 15.9 5Q19 7 24.1 7.9Q19 16 8.1 15Z")}
      {mark(stamp, 3)}
    </>
  );
}
const pupil = (
  <>
    {form("M1.5 15Q7 5.5 16 5.5T30.5 15Q24.5 25 16 25T1.5 15Z", "steel", 1)}
    <path d="M4.6 15Q9 8.2 16 8.2T27.4 15Q23 22 16 22T4.6 15Z" fill="#f3fbff" />
    {form(disc(16, 14.7, 7), "cobalt", 0.65)}
    <circle cx="16" cy="15" r="3.85" fill="#06255e" />
    <circle cx="13.8" cy="12.4" r="2" fill="#fff" />
  </>
);
const bin = (
  <>
    {form("M5 8H27L25.3 24Q25 28 21 28H11Q7 28 6.7 24Z", "pearl")}
    {form(
      "M7.3 10H24.7L23.2 23Q23 25.8 20 25.8H12Q9 25.8 8.8 23Z",
      "cobalt",
      0.8,
    )}
    {mark("M12.6 13L13.1 22M19.4 13L18.9 22", 2.5, "#dbf7ff")}
    {bar("M12 6V4Q12 2 14 2H18Q20 2 20 4V6", 2.6, "pearl")}
    {form(panel(3.2, 5.1, 25.6, 4.2, 2), "pearl", 1.4)}
  </>
);
const binRed = (
  <>
    {form("M5 8H27L25.3 24Q25 28 21 28H11Q7 28 6.7 24Z", "pearl")}
    {form(
      "M7.3 10H24.7L23.2 23Q23 25.8 20 25.8H12Q9 25.8 8.8 23Z",
      "rose",
      0.8,
    )}
    {mark("M12.6 13L13.1 22M19.4 13L18.9 22", 2.5, "#dbf7ff")}
    {bar("M12 6V4Q12 2 14 2H18Q20 2 20 4V6", 2.6, "pearl")}
    {form(panel(3.2, 5.1, 25.6, 4.2, 2), "pearl", 1.4)}
  </>
);
const magnifier = (
  <>
    {bar("M20 20L27.4 27.1", 5.2, "cobalt")}
    {form(disc(13, 12.7, 10.4), "steel", 1)}
    {form(disc(13, 12.7, 7.6), "lagoon", 0.65)}
    <circle cx="13" cy="12.8" r="6.65" fill="url(#cmw-ink-cobalt)" />
    {mark("M8.8 12Q9.7 8.9 13 8.8", 2.2)}
  </>
);
const slider = (
  <>
    {bar("M4 6H28M4 15H28M4 24H28", 2.6, "steel")}
    {form(disc(11, 5.8, 4.4), "cobalt", 1)}
    {form(disc(22, 14.7, 4.4), "lagoon", 1)}
    {form(disc(13.5, 23.7, 4.4), "cobalt", 1)}
  </>
);
function page(center?: ReactNode, tone: Tone = "pearl") {
  return (
    <>
      {form(
        "M8 2H19L26 9V24.5Q26 28 22.5 28H8Q4.5 28 4.5 24.5V5.5Q4.5 2 8 2Z",
        tone,
      )}
      {form("M18 2L26 10H21Q18 10 18 7Z", "cobalt", 1)}
      {center}
    </>
  );
}
const doc = page(<>{mark("M9 12H16M9 17H21M9 22H18", 2.4, "#235191")}</>);
const copies = (
  <>
    <g transform="translate(-1 -1) scale(.83)">{page(undefined, "cobalt")}</g>
    <g transform="translate(7 5) scale(.86)">{doc}</g>
  </>
);
const film = (
  <>
    {" "}
    {form(panel(2, 5, 28, 21, 5), "navy")}
    {form("M13 9L22 15.5 13 22Z", "snow", 0.3)}
    {mark("M6 9V10M6 15V16M6 21V22M26 9V10M26 15V16M26 21V22", 2.2, "#b2d8ff")}
  </>
);
const picture = (
  <>
    {form(panel(2, 4, 28, 22, 4), "pearl")}
    <rect x="4" y="6" width="24" height="18" rx="2.8" fill={paint("cobalt")} />
    <circle cx="21.4" cy="10.6" r="3.25" fill="#ffef9b" />
    <path
      d="M4 20L11 12L19 19L23 15L28 21V22Q28 24 26 24H6Q4 24 4 22Z"
      fill={paint("jade")}
    />
    {shine("M4 8Q4 6 6 6H26Q27 6 27 8L4 18Z")}
  </>
);
const disk = (
  <>
    {" "}
    {form(
      "M8 5H24Q26 5 26.6 7.5L30 19V23Q30 26 27 26H5Q2 26 2 23V19L5.5 7.5Q6 5 8 5Z",
      "pearl",
    )}
    {form(panel(3, 16, 26, 9, 3), "navy", 0.5)}
    <circle cx="8" cy="20.5" r="2" fill="#6effd8" />
    <rect x="15" y="19" width="10" height="2.5" rx="1" fill="#0b2954" />
  </>
);
const themeFolder = (
  <>
    {form("M2 25V6Q2 3 5 3H12L16 7H26Q29 7 29 10V25Z", "cobalt")}
    {form(panel(4, 8, 24, 14, 2), "snow")}
    {form(
      "M2 13Q2 11 5 11H28Q31 11 30 15L28 24Q28 27 25 27H6Q3 27 3 24Z",
      "cobalt",
    )}
    {shine("M3 15Q3 12 6 12H28Q21 19 4 21Z")}
  </>
);
const cog = (
  <>
    {form(
      "M13 2H19L20.4 6L23 7.2L26.8 6.9L29.5 12L26.5 15V17L29 20L26 25L22 24.1L20 25L19 29H13L12 25L9 23.7L5.8 25L2.5 20L5.4 16.8V14L2.5 11.6L5.5 6.4L9 7.4L12 6Z",
      "steel",
    )}
    {form(disc(16, 15.2, 7.8), "pearl", 0.8)}
    <circle cx="16" cy="15" r="4.85" fill={paint("navy")} />
    <circle cx="16" cy="15" r="3.3" fill={paint("cobalt")} />
  </>
);
const loop = (
  <>
    {bar(
      "M5 14A11 11 0 0 1 24.4 8.1L27 12M27 17A11 11 0 0 1 7.6 22L5 18",
      3.9,
      "steel",
    )}
    {form("M28.7 3L29 13H18Z", "steel", 0.8)}
    {form("M3 18H14L3.3 28Z", "steel", 0.8)}
  </>
);
const note = (
  <>
    {" "}
    {form(
      "M11 6L27 2V22A5 4 0 1 1 23.6 18.3V10L14.5 12.5V25A5 4 0 1 1 11 21Z",
      "violet",
    )}
  </>
);
const panelCheck = (
  <>
    {form(panel(4, 4, 24, 24, 4), "cobalt")}
    {form(panel(6.5, 6.6, 19, 19.5, 3), "pearl", 0.6)}
    {form(panel(10, 2, 12, 6, 2), "navy", 1)}
    {mark(
      "M10 14L12.2 16L15 12M10 20L12.2 22L15 18M18 14H22M18 20H22",
      2.2,
      "#164f97",
    )}
  </>
);
const dots = (
  <>
    {form(disc(6, 15, 3.3), "steel", 1)}
    {form(disc(16, 15, 3.3), "steel", 1)}
    {form(disc(26, 15, 3.3), "steel", 1)}
  </>
);
const cube = (
  <>
    {form("M16 1.7L29 8V22L16 29L3 22V8Z", "cobalt")}
    <path d="M3 8L16 14.5L29 8L16 2Z" fill="url(#cmw-ink-pearl)" />
    <path d="M16 15L29 8V22L16 29Z" fill="#062c9666" />
    {mark("M9 5L22 11.6V17", 3, "#a8e8ff")}
  </>
);
const reset = (
  <>
    {" "}
    {bar("M5 10A11 11 0 1 1 5 21", 3.9)} {form("M2 3L13 13H2Z", "steel", 0.8)}
  </>
);
const outerLink = (
  <>
    {bar("M13 6H8Q4 6 4 10V23Q4 27 8 27H21Q25 27 25 23V18", 3.7)}
    {bar("M14 17L27 4M17 4H27V13", 4, "cobalt")}
  </>
);
const tower = (
  <>
    {[3, 12, 21].map((y) => (
      <g key={y}>
        {form(panel(3, y, 26, 7.3, 2.7), "pearl", 1)}
        <circle cx="23" cy={y + 3.6} r="1.8" fill="#047b83" />
        {mark("M7 " + (y + 3.6) + "H15", 2, "#345b9b")}
      </g>
    ))}
  </>
);
const stack = (
  <>
    {[10, 5, 0].map((dy, i) => (
      <g key={dy} transform={"translate(0 " + dy + ")"}>
        {form(
          "M16 2L30 10L16 17L2 10Z",
          (["navy", "cobalt", "pearl"] as const)[i],
        )}
      </g>
    ))}
  </>
);
const dial = (
  <>
    {cap("pearl", <circle cx="16" cy="15" r="9" fill={paint("navy")} />)}
    {bar("M16 15L22 9", 2.4, "amber")}
    {form(disc(16, 15, 2.5), "snow", 0.3)}
  </>
);
const pc = (
  <>
    {form("M12 21H20L21 25H25V27H7V25H11Z", "steel", 1)}
    {form(panel(2, 4, 28, 18, 3.8), "navy")}
    {form(panel(4, 5.5, 24, 14.4, 2.3), "cobalt", 0.2)}
    {shine("M4 8Q4 5 7 5H25Q19 11 4 15Z")}
  </>
);
const pulse = "M5 16H11L14 10L18 22L21 15H27";
const gauge = (
  <>
    {" "}
    {form(panel(1.7, 4, 28.6, 22, 5), "navy")}
    {mark(pulse, 2.8, "#9cf8eb")}
  </>
);
const bell = (
  <>
    {form(disc(16, 25, 4.2), "amber", 1)}
    {form(
      "M3.3 23Q8 19 7 14Q6.5 6 13 5Q16 -1 19 5Q25 6 25 14Q24 19 28.7 23Q23 26 16 26Q8 26 3.3 23Z",
      "amber",
    )}
    {mark("M11 14Q11 10 14 9", 2.4, "#fff8dc")}
  </>
);
const database = (
  <>
    {[15, 9, 3].map((y) => (
      <g key={y}>
        {form(
          "M4 " + (y + 4) + "a12 4 0 1 0 24 0v5a12 4 0 1 1 -24 0Z",
          "cobalt",
          0.75,
        )}
      </g>
    ))}
    <ellipse cx="16" cy="7" rx="12" ry="4" fill="url(#cmw-ink-pearl)" />
  </>
);
const tiny = (node: ReactNode, x = 15, y = 14, k = 0.58) => (
  <g transform={"translate(" + x + " " + y + ") scale(" + k + ")"}>{node}</g>
);
const headset = (
  <>
    {" "}
    {form(
      "M4 11Q5 6 10 6H22Q27 6 28 11L30 23Q30.5 28 25 25L20 21H12L7 25Q1 28 2 22Z",
      "pearl",
    )}
    {mark("M7 14H15M11 10V18", 2.8, "#123877")}
    {form(disc(21, 15, 2.1), "cobalt", 0.6)}
    {form(disc(25, 11, 2.1), "rose", 0.6)}
  </>
);
const cpu = (
  <>
    {bar("M10 3V27M16 3V27M22 3V27M3 9H29M3 15H29M3 21H29", 2.45)}
    {form(panel(5, 5, 22, 21, 4), "jade")}
    {form(panel(9, 8, 14, 14, 2.6), "pearl", 1)}
    {form(panel(12, 11, 8, 8, 1.3), "navy", 0.5)}
  </>
);
const lens = (
  <>
    {" "}
    {form(disc(16, 15, 12.4), "pearl")}
    {form(disc(16, 15, 9), "cobalt", 0.6)}
    {form(disc(16, 15, 4), "snow", 0.2)}
  </>
);
const box = (
  <>
    {" "}
    {form(panel(5, 8, 22, 19, 3), "cobalt")}
    {form(panel(3, 4, 26, 8, 2), "pearl")}
    {mark("M12 17H20", 3)}
  </>
);
const arrow = "M5 15H26M16 5L26 15L16 25";
const turn = (d: string, degrees: number, w = 3.1) => (
  <g transform={"rotate(" + degrees + " 16 15)"}>{bar(d, w)}</g>
);
const caret = "M10.8 5L21.3 15L10.8 25";
const pushpin = (tone: Tone) => (
  <g transform="rotate(35 16 15)">
    {bar("M16 17V29", 2.4, "steel")}
    {form(
      "M9 3H23Q25 3 25 5Q25 7 22 7V14L26 18V20H6V18L10 14V7Q7 7 7 5Q7 3 9 3Z",
      tone,
      1,
    )}
  </g>
);
const symbols = {
  ShieldCheck: shield(tick),
  ShieldPlus: shield(plus, "jade"),
  ShieldX: shield(cross, "rose"),
  Eye: pupil,
  Trash2: bin,
  TrashRed: binRed,
  Search: magnifier,
  SlidersHorizontal: slider,
  Settings: cog,
  RefreshCw: loop,
  RotateCcw: reset,
  Undo2: reset,
  History: (
    <>
      {reset}
      {bar(clock, 2.6)}
    </>
  ),
  LoaderCircle: bar("M27 15A11 11 0 1 1 15 4", 4, "steel"),
  File: page(),
  Volume2: (
    <>
      {form("M3 11H9L16 5Q18 4 18 7V25Q18 27 16 26L9 20H3Z", "cobalt")}
      {bar("M22 10Q27 16 22 22M26 6Q34 16 26 26", 2.4, "steel")}
    </>
  ),
  Mail: (
    <>
      {form(panel(2, 6, 28, 19, 4), "cobalt")}
      {form("M3 9Q3 6 7 6H25Q29 6 29 9L18 17Q16 18.5 14 17Z", "snow", 0.9)}
      {mark("M4 23L11 16M28 23L21 16", 1.3, "#bde6ff")}
    </>
  ),
  FileText: doc,
  FileClock: (
    <>
      {page()}
      {tiny(cap("navy", mark(clock)))}
    </>
  ),
  FileArchive: page(
    <>
      {mark("M13 3V18", 3.6, "#255596")}
      {mark("M11 7H15M11 12H15", 1.3)}
      {form(panel(10, 18, 6, 6, 1.5), "amber", 0.65)}
    </>,
  ),
  Copy: copies,
  Files: copies,
  ClipboardList: panelCheck,
  ListChecks: panelCheck,
  ClipboardCopy: copies,
  FileImage: picture,
  Images: (
    <>
      <g transform="rotate(-14 16 16)">{picture}</g>
      <g transform="translate(4 5) scale(.92)">{picture}</g>
    </>
  ),
  FileVideo: film,
  Music: note,
  FolderOpen: themeFolder,
  FolderPlus: (
    <>
      {themeFolder}
      {tiny(cap("jade", mark(plus, 4)))}
    </>
  ),
  FolderDown: (
    <>
      {themeFolder}
      {mark("M16 13V22M11 17L16 22L21 17", 2.4)}
    </>
  ),
  HardDrive: disk,
  Database: database,
  Server: tower,
  Cpu: cpu,
  MemoryStick: (
    <>
      {form(panel(1, 7, 30, 16, 2), "jade")}
      {[5, 12, 19].map((x) => (
        <g key={x}>{form(panel(x, 10, 5, 8, 1), "ink", 0.4)}</g>
      ))}
      {mark("M6 22H26", 2, "#ffdf78")}
    </>
  ),
  Monitor: pc,
  MonitorCog: (
    <>
      {pc}
      {tiny(cog)}
    </>
  ),
  Gauge: dial,
  Clock: cap("navy", mark(clock)),
  Clock3: cap("cobalt", mark(clock)),
  CircleDot: lens,
  Activity: gauge,
  Bell: bell,
  BellRing: (
    <>
      {bell}
      {bar("M3 11Q3 6 7 4M29 11Q29 6 25 4", 2.4)}
    </>
  ),
  ChevronRight: bar(caret, 3.2),
  ChevronDown: turn(caret, 90, 3.2),
  ChevronLeft: turn(caret, 180, 3.2),
  ArrowRight: bar(arrow, 3.1),
  ArrowUpRight: turn(arrow, -45),
  ArrowLeft: turn(arrow, 180),
  ArrowUp: turn(arrow, -90),
  ArrowDown: turn(arrow, 90),
  Check: bar("M4.6 15.4 12.7 23 27 7.5", 4.4),
  Minus: bar("M6 15H26", 3),
  X: bar("M7 6L25 24M7 24L25 6", 2.8),
  Square: bar(panel(7, 6, 18, 18, 2), 3),
  Ellipsis: dots,
  MoreHorizontal: dots,
  CheckCircle2: cap("jade", check),
  Info: cap("cobalt", mark("M16 14V21M16 8.5V9", 3.25)),
  CircleHelp: cap(
    "cobalt",
    mark(
      "M11.5 11Q11.8 6.7 16 6.7Q20.5 6.7 20.5 10.7C20.5 14 16 13.5 16 17M16 22V22.3",
      2.85,
    ),
  ),
  AlertCircle: cap("rose", mark("M16 8V16M16 21V21.3", 3.3)),
  AlertTriangle: (
    <>
      {form("M13 4Q16 -1 19 4L30 23Q32 27 27 27H5Q0 27 2 23Z", "amber")}
      {mark("M16 10V17M16 22V22.2", 3, "#713312")}
    </>
  ),
  ExternalLink: outerLink,
  Layers: stack,
  Blocks: cube,
  Boxes: cube,
  Package: cube,
  PackageCheck: (
    <>
      {cube}
      {tiny(cap("jade", check))}
    </>
  ),
  PackageSearch: (
    <>
      {cube}
      {tiny(magnifier, 13, 13, 0.64)}
    </>
  ),
  PackageMinus: (
    <>
      {cube}
      {tiny(cap("rose", mark("M9 15H23", 4)))}
    </>
  ),
  ArchiveX: (
    <>
      {box}
      {tiny(cap("rose", mark(cross)))}
    </>
  ),
  ArchiveRestore: (
    <>
      {box}
      {tiny(reset)}
    </>
  ),
  ScanSearch: (
    <>
      {disk}
      {tiny(magnifier, 12, 11, 0.68)}
    </>
  ),
  Download: (
    <>
      {bar("M4 19V23Q4 27 8 27H24Q28 27 28 23V19", 3.4)}
      {bar("M16 3V19M9 12L16 19L23 12", 3.9, "cobalt")}
    </>
  ),
  Motion: (
    <>
      {form(panel(2, 4, 21, 17, 4), "navy")}
      {form(panel(6, 8, 21, 17, 4), "cobalt")}
      {form(panel(10, 12, 20, 16, 3.5), "pearl")}
      {mark("M14 17H26M14 21H21", 2, "#1d619e")}
    </>
  ),
  Play: form("M7 5Q7 1 11 3L28 13Q31 15 28 17L11 27Q7 29 7 25Z", "jade"),
  Camera: (
    <>
      {form(
        "M6 7H10L12 4H20L22 7H26Q30 7 30 11V22Q30 26 26 26H6Q2 26 2 22V11Q2 7 6 7Z",
        "steel",
      )}
      {form(disc(16, 16, 8), "navy", 0.5)}
      {form(disc(16, 15.5, 5), "lagoon", 0.4)}
      <circle cx="14" cy="14" r="2" fill="white" />
    </>
  ),
  LockKeyhole: (
    <>
      {bar("M9 15V10A7 7 0 0 1 23 10V15", 4.4)}
      {form(panel(5, 11, 22, 17, 4), "cobalt")}
      {form(disc(16, 17, 2.6), "snow", 0.3)}
      {mark("M16 17V22", 2.4)}
    </>
  ),
  Gamepad2: headset,
  Pin: pushpin("cobalt"),
  PinOff: pushpin("steel"),
  MapPin: (
    <>
      {form(
        "M16 29C15 27 5 19 5 12A11 11 0 0 1 27 12C27 19 17 27 16 29Z",
        "rose",
      )}
      {form(disc(16, 12, 4.6), "snow", 0.35)}
    </>
  ),
  Mic: (
    <>
      {bar("M6 14A10 10 0 0 0 26 14M16 24V28M11 28H21", 3)}
      {form(panel(10.3, 1.3, 11.4, 18, 5.7), "cobalt")}
    </>
  ),
  Plug: (
    <>
      {bar("M10 3V10M22 3V10M16 22V28", 3.9)}
      {form("M5 10H27V13H25Q25 23 16 23T7 13H5Z", "pearl")}
    </>
  ),
  Power: (
    <>
      {bar("M10 6A11.5 11.5 0 1 0 22 6", 4.4)}
      {bar("M16 2V14", 4, "jade")}
    </>
  ),
  Radio: (
    <>
      {bar(
        "M8 5A13 13 0 0 0 8 25M24 5A13 13 0 0 1 24 25M12 9A7 7 0 0 0 12 21M20 9A7 7 0 0 1 20 21",
        2.6,
      )}
      {form(disc(16, 15, 3.8), "jade")}
    </>
  ),
  Network: (
    <>
      {bar("M16 8V14M7 22V15H25V22", 3)}
      {form(panel(10, 2, 12, 9, 2), "cobalt")}
      {form(panel(1.5, 19, 11, 8, 2), "lagoon")}
      {form(panel(19.5, 19, 11, 8, 2), "violet")}
    </>
  ),
  Wrench: form(
    "M19 3Q13 4 14 12L4 22Q0 26 4 29Q7 31 10 28L20 17Q30 18 29 7L24 12L20 11L19 7L24 2Z",
    "steel",
  ),
  Thermometer: (
    <>
      {form("M11 18V7Q11 2 16 2T21 7V18A7 7 0 1 1 11 18Z", "pearl")}
      {bar("M16 8V23", 4, "rose")}
      {form(disc(16, 22, 4), "rose", 0.5)}
    </>
  ),
  Wind: bar(
    "M3 9H15Q19 9 19 6T15 3M5 15H25Q32 15 28 8M3 21H19Q25 21 24 25Q23 29 19 27",
    3.35,
  ),
  Cloud: (
    <>
      {form(
        "M8 25C-1 25 -1 13 7 13C9 1 25 3 25 14C32 14 32 25 24 25Z",
        "cobalt",
      )}
      {shine("M7 14Q10 1 21 8Q16 18 3 19Q3 15 7 14Z")}
    </>
  ),
  AudioLines: bar("M4 13V18M10 7V23M16 3V27M22 8V22M28 12V18", 3.75),
  BrainCircuit: (
    <>
      {form(
        "M12 4C6 2 5 8 5 11C0 14 1 21 6 22Q5 28 13 28H15V4ZM20 4C26 2 27 8 27 11C32 14 31 21 26 22Q27 28 19 28H17V4Z",
        "violet",
      )}
      {mark("M8 13L12 15V21M23 18L20 16V10", 2.15)}
    </>
  ),
  Lightbulb: (
    <>
      {form(
        "M11 22C11 18 6 18 6 12A10 10 0 0 1 26 12C26 18 21 19 21 22Z",
        "amber",
      )}
      {bar("M12 24H20M14 28H18", 2.5)}
      {mark("M11 11Q12 7 16 7", 2.4)}
    </>
  ),
  BatteryCharging: (
    <>
      {form(panel(2, 7, 26, 17, 4), "steel")}
      {form(panel(4, 9, 21, 13, 2), "jade", 0.3)}
      {form("M18 3L9 16H15L12 27L22 13H16Z", "snow", 0.4)}
    </>
  ),
  BrushCleaning: (
    <>
      {bar("M18 14L27 3", 4, "cobalt")}
      {form("M17 10L23 16L16 28L3 25Q6 21 9 15Z", "amber")}
      {bar("M13 10L23 19", 4)}
    </>
  ),
  ChartPie: (
    <>
      {form("M14 3V17H28A13 13 0 1 1 14 3Z", "cobalt")}
      {form("M17 2A13 13 0 0 1 30 14H17Z", "jade")}
    </>
  ),
  Languages: (
    <>
      {form(panel(2, 3, 19, 19, 4), "cobalt")}
      {mark("M6 17L11 7L16 17M8 14H14", 2.1)}
      {tiny(
        cap("lagoon", mark("M10 10H22M16 7V10M20 10Q19 18 10 22M12 13L22 22")),
        11,
        11,
        0.68,
      )}
    </>
  ),
  Link2: (
    <>
      {bar(
        "M13 9L17 5A7 7 0 0 1 27 15L22 20M19 22L15 26A7 7 0 0 1 5 16L10 11",
        3.2,
      )}
      {bar("M11 20L21 10", 3.7, "cobalt")}
    </>
  ),
  NotebookTabs: (
    <>
      {form(panel(5, 3, 22, 24, 4), "violet")}
      {bar("M10 4V26", 2.2, "pearl")}
      {mark("M15 10H23M15 15H21", 2)}
    </>
  ),
};
type Name = keyof typeof symbols;
type Props = Omit<SVGProps<SVGSVGElement>, "ref"> & { size?: number | string };
export type Glyph = (props: Props) => React.ReactElement;
export function GlyphLibrary() {
  return (
    <svg
      width={0}
      height={0}
      aria-hidden="true"
      focusable="false"
      style={{ position: "absolute", pointerEvents: "none" }}
    >
      <defs>
        {Object.entries(enamels).map(([k, v]) => (
          <linearGradient
            id={"cmw-ink-" + k}
            key={k}
            x1={11}
            y1={2}
            x2={16}
            y2={28}
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor={v[0]} />
            <stop offset=".25" stopColor={v[1]} />
            <stop offset=".63" stopColor={v[2]} />
            <stop offset="1" stopColor={v[3]} />
          </linearGradient>
        ))}
        <linearGradient
          id="cmw-shine"
          x1={10}
          y1={2}
          x2={16}
          y2={29}
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#fff" stopOpacity=".93" />
          <stop offset=".46" stopColor="#d7f4ff" stopOpacity=".29" />
          <stop offset=".88" stopColor="#57c9ff" stopOpacity=".14" />
          <stop offset="1" stopColor="#c6fcff" stopOpacity=".64" />
        </linearGradient>
        <linearGradient
          id="cmw-frost"
          x1={11}
          y1={1}
          x2={16}
          y2={19}
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#fff" stopOpacity=".7" />
          <stop offset="1" stopColor="#ebfaff" stopOpacity="0" />
        </linearGradient>
        {Object.entries(symbols).map(([name, node]) => (
          <g key={name} id={"cmw-glyph-" + name}>
            {node}
          </g>
        ))}
      </defs>
    </svg>
  );
}
function glyph(name: Name): Glyph {
  return function ControlGlyph({
    size = 24,
    className = "",
    fill,
    ...props
  }: Props) {
    return (
      <svg
        aria-hidden="true"
        focusable="false"
        width={size}
        height={size}
        viewBox="0 0 32 32"
        className={"cmwIcon " + className}
        data-glyph={name}
        data-off={(name === "Pin" && fill === "none") || undefined}
        {...props}
      >
        <use
          href={
            "#cmw-glyph-" +
            (name === "Pin" && fill === "none" ? "PinOff" : name)
          }
        />
      </svg>
    );
  };
}
export const Activity = glyph("Activity");
export const AlertCircle = glyph("AlertCircle");
export const AlertTriangle = glyph("AlertTriangle");
export const ArchiveRestore = glyph("ArchiveRestore");
export const ArchiveX = glyph("ArchiveX");
export const ArrowDown = glyph("ArrowDown");
export const ArrowLeft = glyph("ArrowLeft");
export const ArrowRight = glyph("ArrowRight");
export const ArrowUp = glyph("ArrowUp");
export const ArrowUpRight = glyph("ArrowUpRight");
export const AudioLines = glyph("AudioLines");
export const BatteryCharging = glyph("BatteryCharging");
export const Bell = glyph("Bell");
export const BellRing = glyph("BellRing");
export const Blocks = glyph("Blocks");
export const Boxes = glyph("Boxes");
export const BrainCircuit = glyph("BrainCircuit");
export const BrushCleaning = glyph("BrushCleaning");
export const Camera = glyph("Camera");
export const ChartPie = glyph("ChartPie");
export const Check = glyph("Check");
export const CheckCircle2 = glyph("CheckCircle2");
export const ChevronDown = glyph("ChevronDown");
export const ChevronLeft = glyph("ChevronLeft");
export const ChevronRight = glyph("ChevronRight");
export const CircleDot = glyph("CircleDot");
export const CircleHelp = glyph("CircleHelp");
export const ClipboardCopy = glyph("ClipboardCopy");
export const ClipboardList = glyph("ClipboardList");
export const Clock = glyph("Clock");
export const Clock3 = glyph("Clock3");
export const Cloud = glyph("Cloud");
export const Copy = glyph("Copy");
export const Cpu = glyph("Cpu");
export const Database = glyph("Database");
export const Download = glyph("Download");
export const Ellipsis = glyph("Ellipsis");
export const ExternalLink = glyph("ExternalLink");
export const Eye = glyph("Eye");
export const File = glyph("File");
export const FileArchive = glyph("FileArchive");
export const FileClock = glyph("FileClock");
export const FileImage = glyph("FileImage");
export const FileText = glyph("FileText");
export const Mail = glyph("Mail");
export const Volume2 = glyph("Volume2");
export const FileVideo = glyph("FileVideo");
export const Files = glyph("Files");
export const FolderDown = glyph("FolderDown");
export const FolderOpen = glyph("FolderOpen");
export const FolderPlus = glyph("FolderPlus");
export const Gamepad2 = glyph("Gamepad2");
export const Gauge = glyph("Gauge");
export const HardDrive = glyph("HardDrive");
export const History = glyph("History");
export const Images = glyph("Images");
export const Info = glyph("Info");
export const Languages = glyph("Languages");
export const Layers = glyph("Layers");
export const Lightbulb = glyph("Lightbulb");
export const Link2 = glyph("Link2");
export const ListChecks = glyph("ListChecks");
export const LoaderCircle = glyph("LoaderCircle");
export const LockKeyhole = glyph("LockKeyhole");
export const MapPin = glyph("MapPin");
export const MemoryStick = glyph("MemoryStick");
export const Mic = glyph("Mic");
export const Minus = glyph("Minus");
export const Monitor = glyph("Monitor");
export const MonitorCog = glyph("MonitorCog");
export const MoreHorizontal = glyph("MoreHorizontal");
export const Music = glyph("Music");
export const Network = glyph("Network");
export const NotebookTabs = glyph("NotebookTabs");
export const Package = glyph("Package");
export const PackageCheck = glyph("PackageCheck");
export const PackageMinus = glyph("PackageMinus");
export const PackageSearch = glyph("PackageSearch");
export const Motion = glyph("Motion");
export const Play = glyph("Play");
export const Plug = glyph("Plug");
export const Power = glyph("Power");
export const Radio = glyph("Radio");
export const RefreshCw = glyph("RefreshCw");
export const RotateCcw = glyph("RotateCcw");
export const ScanSearch = glyph("ScanSearch");
export const Search = glyph("Search");
export const Server = glyph("Server");
export const Settings = glyph("Settings");
export const ShieldCheck = glyph("ShieldCheck");
export const ShieldPlus = glyph("ShieldPlus");
export const ShieldX = glyph("ShieldX");
export const SlidersHorizontal = glyph("SlidersHorizontal");

export const Square = glyph("Square");
export const Pin = glyph("Pin");
export const Thermometer = glyph("Thermometer");
export const Trash2 = glyph("Trash2");
export const Undo2 = glyph("Undo2");
export const Wind = glyph("Wind");
export const Wrench = glyph("Wrench");
export const X = glyph("X");
export const TrashRed = glyph("TrashRed");
