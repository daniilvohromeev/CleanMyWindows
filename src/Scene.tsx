import { useEffect, useId, useRef } from "react";

// The blade and the reflection share a pivot. Project the arm onto the tilted glass.
export function MonitorArt({
  moving,
  miniature = false,
}: {
  moving: boolean;
  miniature?: boolean;
}) {
  // All twelve swatches can share a page with the full-sized monitor.
  // Local IDs keep each SVG's gradients and clipping in its own palette.
  const prefix = "pc" + useId().replace(/:/g, "");
  const url = (id: string) => "url(#" + prefix + id + ")";
  const arm = useRef<SVGGElement>(null),
    blade = useRef<SVGGElement>(null),
    sheen = useRef<SVGPathElement>(null);
  useEffect(() => {
    let frame = 0,
      timer = 0,
      start = performance.now() + 1550;
    function paint(time: number) {
      const t = moving ? Math.max(0, time - start) : 0;
      const u = Math.min(1, t / 2750);
      const x = (1 - Math.cos(2 * Math.PI * u)) / 2;
      const a = 0.66 + (Math.PI - 1.32) * x,
        dx = 176 * Math.cos(a),
        dy = 103 * Math.sin(a);
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      arm.current?.setAttribute(
        "transform",
        `rotate(${angle}) scale(${Math.hypot(dx, dy) / 179} 1)`,
      );
      blade.current?.setAttribute(
        "transform",
        `translate(${dx} ${dy}) rotate(${(1 - 2 * x) * -19})`,
      );
      sheen.current?.setAttribute(
        "d",
        `M205 31L405 31V238H${205 + dx * 1.38}L${205 + dx * 0.83} 31Z`,
      );
      if (!moving) return;
      if (u >= 1) {
        start = time + 4300;
      }
      if (time < start)
        timer = window.setTimeout(() => {
          frame = requestAnimationFrame(paint);
        }, start - time);
      else frame = requestAnimationFrame(paint);
    }
    paint(start);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [moving]);
  return (
    <svg
      viewBox="0 0 410 330"
      className={miniature ? "sampleComputer" : "computer"}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={prefix + "neck"} x2="0" y2="1">
          <stop stopColor="#54729e" />
          <stop offset=".35" stopColor="#99b6d6" />
          <stop offset=".91" stopColor="#edf6ff" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <linearGradient id={prefix + "base"}>
          <stop stopColor="#466799" />
          <stop offset=".046" stopColor="#fff" />
          <stop offset=".12" stopColor="#c3d8ea" />
          <stop offset=".73" stopColor="#a4bedc" />
          <stop offset=".91" stopColor="#c3d8ea" />
          <stop offset=".96" stopColor="#fff" />
          <stop offset="1" stopColor="#466799" />
        </linearGradient>
        <linearGradient id={prefix + "side"}>
          <stop stopColor="var(--rimFront,#299af0)" />
          <stop offset=".1" stopColor="var(--rimShine,#96ebff)" />
          <stop offset=".55" stopColor="var(--rimFront,#299af0)" />
          <stop offset=".86" stopColor="var(--rimShine,#96ebff)" />
          <stop offset="1" stopColor="var(--rimDeep,#1235aa)" />
        </linearGradient>
        <radialGradient id={prefix + "case"} cx=".59" cy=".03" r="1.05">
          <stop stopColor="var(--pcHi)" />
          <stop offset=".36" stopColor="var(--pcMid)" />
          <stop offset=".68" stopColor="var(--pcLo)" />
          <stop offset="1" stopColor="var(--pcShade)" />
        </radialGradient>
        <linearGradient id={prefix + "displayTint"} x1=".39" x2=".49" y2="1">
          <stop stopColor="var(--glass1)" />
          <stop offset=".33" stopColor="var(--glass2)" />
          <stop offset=".7" stopColor="var(--glass3)" />
          <stop offset="1" stopColor="var(--glass4)" />
        </linearGradient>
        <linearGradient id={prefix + "coat"} x1=".1" x2=".9" y2=".25">
          <stop stopColor="var(--coatTop,#abf5ff)" stopOpacity=".4" />
          <stop offset=".75" stopColor="#fff" stopOpacity=".1" />
          <stop
            offset="1"
            stopColor="var(--coatEdge,#58bbff)"
            stopOpacity=".52"
          />
        </linearGradient>
        <linearGradient id={prefix + "ivory"} x2=".9" y2=".3">
          <stop stopColor="white" />
          <stop offset=".65" stopColor="#e4f1ff" />
          <stop offset="1" stopColor="#aac5e1" />
        </linearGradient>
        <filter
          id={prefix + "shadow"}
          x="-60%"
          width="220%"
          y="-200%"
          height="500%"
        >
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter
          id={prefix + "under"}
          x="-70%"
          width="240%"
          y="-120%"
          height="350%"
        >
          <feGaussianBlur in="SourceAlpha" stdDeviation="4" result="blur" />
          <feOffset in="blur" dx="-3" dy="10" result="shift" />
          <feFlood
            floodColor="var(--caseShadow,#022d84)"
            floodOpacity=".42"
            result="color"
          />
          <feComposite in="color" in2="shift" operator="in" />
        </filter>
        <path
          id={prefix + "glass"}
          d="M56 56Q61 37 85 36Q216 28 337 31Q359 31 364 52L394 204Q400 232 371 233L39 236Q10 236 16 210Z"
        />
        <clipPath id={prefix + "screen"}>
          <use href={"#" + prefix + "glass"} />
        </clipPath>
      </defs>
      <ellipse
        cx="204"
        cy="312"
        rx="119"
        ry="5"
        filter={url("shadow")}
        fill="var(--floorShadow,#001b40)"
        opacity=".66"
      />
      <path
        d="M139 211H271L273 282Q273 300 288 304H121Q138 299 138 283Z"
        fill={url("neck")}
      />
      <rect x="123" y="302" width="164" height="9" rx="3" fill={url("base")} />
      <rect x="125" y="301" width="159" height="3" rx="1.5" fill="#fff" />
      <path
        d="M193 258l10-1v11h-10zm13-1 12-1v12h-12zm-13 14h10v11l-10-1zm13 0h12v12l-12-1z"
        fill="var(--pcEmblem,#0768c8)"
        opacity=".35"
      />
      <use
        href={"#" + prefix + "glass"}
        fill={url("side")}
        transform="translate(0 8)"
      />
      <use
        href={"#" + prefix + "glass"}
        fill={url("case")}
        stroke="var(--rimLight,#b7f4ff)"
        strokeOpacity=".53"
        strokeWidth="1.6"
      />
      <path
        d="M89 60Q90 57 99 57L331 53Q338 53 340 61L369 194Q205 228 45 196Z"
        fill={url("displayTint")}
      />
      <g clipPath={url("screen")}>
        <path ref={sheen} fill={url("coat")} />
      </g>
      <g transform="translate(205 32)">
        <use href={"#" + prefix + "wiper"} filter={url("under")} />
        <g id={prefix + "wiper"}>
          <g ref={blade}>
            <rect
              x="-7"
              y="-50"
              width="15"
              height="146"
              rx="7"
              fill="#44679c"
            />
            <rect
              x="-10"
              y="-57"
              width="22"
              height="150"
              rx="10"
              fill={url("ivory")}
              stroke="var(--rimLight,#b7f4ff)"
              strokeOpacity=".47"
            />
            <rect
              x="1"
              y="-3"
              width="4"
              height="59"
              rx="2"
              fill="#44679c"
              opacity=".7"
            />
          </g>
          <g ref={arm}>
            <path
              d="M-5 5Q92 -2 179 6"
              fill="none"
              stroke="#89a7cb"
              strokeWidth="16"
              strokeLinecap="round"
            />
            <path
              d="M-4 -1Q87 -11 179 0"
              fill="none"
              stroke={url("ivory")}
              strokeWidth="17"
              strokeLinecap="round"
            />
            <path
              d="M0 -7Q84 -17 173 -7"
              fill="none"
              stroke="#fff"
              strokeWidth="2"
            />
            <circle r="10" cx="179" fill="#44679c" />
            <circle r="10" cx="178" cy="-4" fill={url("ivory")} />
          </g>
          <ellipse cy="3" rx="11" ry="8" fill="#44679c" />
          <ellipse cy="-3" rx="10" ry="7" fill="#effcff" />
        </g>
      </g>
    </svg>
  );
}

export const paint: Record<string, string[]> = {
  cloud: ["#9ce5ff", "#2094f9", "#13268b"],
  clean: ["#80ff90", "#09bc53", "#014b22"],
  privacy: ["#ff9aca", "#ef2377", "#670638"],
  speed: ["#ffcc6c", "#ff851b", "#8b2814"],
  apps: ["#80e7ff", "#008dea", "#0425a6"],
  files: ["#9ffff9", "#12cfbc", "#00515b"],
  space: ["#b8cbff", "#756aff", "#351587"],
  mail: ["#bceaff", "#238ff0", "#12378c"],
  tools: ["#d4cfff", "#895ad1", "#491286"],
};
const silhouettes: Record<string, string> = {
  cloud:
    "M68 21Q100 -12 132 21L180 68Q211 100 180 132L132 180Q100 211 68 180L20 132Q-11 100 20 68Z",
  clean: "M100 8A92 92 0 1 1 99.99 8Z",
  privacy:
    "M84 9Q100 2 116 9L172 35Q190 43 188 63L181 132Q178 155 156 168L115 190Q100 198 85 190L44 168Q22 155 19 132L12 63Q10 43 28 35Z",
  speed:
    "M14 52Q14 29 36 23L159 6Q186 1 186 29V166Q186 191 166 182L109 157Q100 153 91 157L34 188Q14 198 14 174Z",
  apps: "M82 10Q100 1 118 10L169 40Q188 50 188 70V130Q188 150 169 160L118 190Q100 199 82 190L31 160Q12 150 12 130V70Q12 50 31 40Z",
  files:
    "M63 15Q100 31 137 15C180 0 200 27 185 70Q176 100 185 130C200 173 180 200 137 185Q100 170 63 185C20 200 0 173 15 130Q24 100 15 70C0 27 20 0 63 15Z",
  space: "M100 8A92 92 0 1 1 99.99 8Z",
  tools:
    "M15 49Q15 15 49 15H151Q185 15 185 49V151Q185 185 151 185H49Q15 185 15 151Z",
};
const glyphs: Record<string, React.ReactNode> = {
  mail: (
    <path
      fillRule="evenodd"
      d="M56 59H144Q159 59 159 74V126Q159 141 144 141H56Q41 141 41 126V74Q41 59 56 59ZM47 72L92 103Q100 109 108 103L153 72V83L110 113Q100 120 90 113L47 83Z"
    />
  ),

  cloud: (
    <path d="M66 138C25 137 24 83 63 81C76 32 148 45 144 95C177 98 174 138 144 138Z" />
  ),
  clean: (
    <g transform="rotate(32 100 100)">
      <path d="M92 46Q92 37 100 37T108 46V91H92Z" />
      <path d="M71 83H129Q137 83 137 92V100H63V92Q63 83 71 83Z" />
      <path d="M64 106H136L147 148H125L121 124L119 148H99L95 126L90 148H53Z" />
    </g>
  ),
  privacy: (
    <>
      <rect x="58" y="83" width="84" height="66" rx="17" />
      <path
        d="M76 90V72a24 24 0 0 1 48 0V90"
        fill="none"
        stroke="currentColor"
        strokeWidth="13"
      />
      <path
        d="M100 108v14"
        stroke="#bd1d62"
        strokeWidth="10"
        strokeLinecap="round"
      />
    </>
  ),
  speed: (
    <path d="M108 35Q116 26 122 39L112 78H143Q154 78 146 90L92 149Q80 159 80 144L89 105H57Q45 105 53 94Z" />
  ),
  files: (
    <path d="M42 70Q42 55 58 55H86L101 71H145Q158 71 158 85V132Q158 146 144 146H56Q42 146 42 132Z" />
  ),
  apps: (
    <>
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={52 + 54 * (i % 2)}
          y={49 + 54 * Math.floor(i / 2)}
          rx="10"
          width="42"
          height="42"
          transform={i === 1 ? "rotate(12 127 70)" : ""}
        />
      ))}
    </>
  ),
  space: (
    <g fill="none" stroke="currentColor" strokeWidth="17" strokeLinecap="round">
      <circle cx="90" cy="85" r="36" />
      <path d="M116 112L147 144" />
    </g>
  ),
  tools: (
    <path d="M100 39L166 75L100 111L34 75ZM34 103L47 96L100 125L153 96L166 103L100 139ZM34 131L47 124L100 153L153 124L166 131L100 167Z" />
  ),
};
export function Gem({
  name,
  card = false,
  hero = false,
}: {
  name: string;
  card?: boolean;
  hero?: boolean;
}) {
  const id = "gem" + useId().replace(/:/g, "");
  const [hi, mid, lo] = paint[name] || paint.tools;
  const body = silhouettes[name] || silhouettes.tools;
  return (
    <svg viewBox="0 0 200 205" className="gem" aria-hidden>
      <defs>
        <radialGradient id={id} cx=".59" cy=".05" r=".97">
          <stop stopColor={hi} />
          <stop offset=".47" stopColor={mid} />
          <stop offset="1" stopColor={lo} />
        </radialGradient>
        <linearGradient id={id + "p"} x2=".15" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor={hi} />
        </linearGradient>
        <linearGradient id={id + "h"} x2=".2" y2=".83">
          <stop stopColor="white" stopOpacity=".61" />
          <stop offset=".56" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor={mid} stopOpacity=".13" />
        </linearGradient>
        <linearGradient id={id + "rim"} x1="0" y1="0" x2=".28" y2="1">
          <stop stopColor="#fff" stopOpacity=".78" />
          <stop offset=".48" stopColor={hi} stopOpacity=".68" />
          <stop offset="1" stopColor={mid} stopOpacity=".48" />
        </linearGradient>
        <linearGradient id={id + "edge"} x2="1" y2=".2">
          <stop stopColor={lo} />
          <stop offset=".35" stopColor={mid} />
          <stop offset=".72" stopColor={lo} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
        <filter id={id + "shadow"} x="-65%" width="230%" y="-65%" height="230%">
          <feGaussianBlur stdDeviation="13" />
        </filter>
        <filter id={id + "soft"} x="-60%" width="220%" y="-60%" height="220%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        <g id={id + "symbol"}>{glyphs[name]}</g>
        <clipPath id={id + "clip"}>
          <path d={body} />
        </clipPath>
        <linearGradient id={id + "shine"}>
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".5" stopColor="white" stopOpacity=".33" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Rotate vector paths before painting. Only the separate shadows need a filter. */}
      <g className="gemFace">
        {(card || hero) && (
          <path
            d={body}
            transform={hero ? "translate(0 18)" : "translate(0 15)"}
            fill="var(--gem-shadow, #061737)"
            opacity=".28"
            filter={"url(#" + id + "shadow)"}
          />
        )}
        <path
          d={body}
          fill={"url(#" + id + "edge)"}
          transform="translate(0 5)"
        />
        <path
          d={body}
          fill={"url(#" + id + ")"}
          stroke={"url(#" + id + "rim)"}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d={body}
          fill={"url(#" + id + "h)"}
          transform="translate(5 4) scale(.95 .85)"
        />
        <use
          href={"#" + id + "symbol"}
          y="9"
          fill={lo}
          color={lo}
          opacity=".56"
          filter={"url(#" + id + "soft)"}
        />
        <use
          href={"#" + id + "symbol"}
          y="3"
          fill={lo}
          color={lo}
          opacity=".5"
        />
        <use href={"#" + id + "symbol"} fill={"url(#" + id + "p)"} color={hi} />
        <g clipPath={"url(#" + id + "clip)"}>
          <path
            className="reflection"
            d="M-125 -20H-15L-105 220H-215Z"
            fill={"url(#" + id + "shine)"}
          />
        </g>
      </g>
    </svg>
  );
}

const rail: Record<string, string> = {
  cloud: "M8 23C-1 23 -1 11 8 11C11 1 25 4 24 14C31 15 31 23 24 23Z",
  assistant:
    "M5 11A10 10 0 0 1 25 11Q25 16 21 19L20 21H10L9 19Q5 16 5 11ZM10 23H20V25H10ZM12 27H18L16 29H14Z",
  smart:
    "M5 5Q5.5 3 8 3H23Q25 3 25.5 5L29 18Q29 20 26 20H4Q1 20 1.5 18Z M11 21H19L20 24H23V25H7V24H10Z",
  clean:
    "M15 2a11 11 0 1 1 0 22a11 11 0 1 1 0-22M15 6a2.7 2.7 0 1 1 0 5.4A2.7 2.7 0 1 1 15 6M5 21Q15 31 25 21Q22 28 15 28Q8 28 5 21",
  speed: "M15 12V2L6 15V17H14V26L25 11.5Z M5 12V10L13 0V2Z M17 26V24L25 14V16Z",
  privacy:
    "M15 2L26 6V13Q26 22 15 27Q4 22 4 13V6ZM13.4 15V19H16.6V15A3.4 3.4 0 1 0 13.4 15",
  apps: "M12 2Q15 0 18 2L24 5Q27 7 27 10V18Q27 21 24 22L18 26Q15 28 12 26L6 22Q3 21 3 18V10Q3 7 6 5ZM9 8V13H14V8ZM16 8V13H21V8ZM9 15V20H14V15ZM16 15V20H21V15Z",
  files:
    "M3 9Q3 4 6 4H12L16 8H24Q27 8 27 11V12H3ZM2 13H28L26 23Q26 25 23 25H7Q4 25 4 23Z",
  space:
    "M6 4Q6 2 10 2H21Q24 2 24 4L28 21H2ZM14 6A5.4 5.4 0 1 0 17 16L21 19L22 17L19 14Q21 6 14 6M14 8.5A3 3 0 1 1 14 14.5A3 3 0 1 1 14 8.5M2 23H28V26H2Z",
  tools:
    "M15 2L28 9L15 16L2 9ZM2 13L4 12L15 18L26 12L28 13V15L15 22L2 15ZM2 19L4 18L15 24L26 18L28 19V21L15 28L2 21Z",
  vault: "M3 4H27V10H3ZM5 12H25V24H5ZM11 15H19V18H11Z",
  history:
    "M6 3H24Q27 3 27 7V22Q27 25 24 25H6Q3 25 3 22V7Q3 3 6 3ZM5 16V18H11L14 12L17 21L21 13H25V11H20L17.5 15L14 6L10 16Z",
};
export function RailIcon({ name }: { name: string }) {
  const id = "pearl" + useId().replace(/:/g, "");
  const smart = name === "smart";
  return (
    <svg viewBox="0 0 30 30" aria-hidden>
      <defs>
        <linearGradient id={id} x2=".12" y2="1">
          <stop stopColor={smart ? "var(--smartHi)" : "var(--iconTop)"} />
          <stop
            offset=".6"
            stopColor={smart ? "var(--smartMid)" : "var(--iconMid)"}
          />
          <stop
            offset="1"
            stopColor={smart ? "var(--smartLo)" : "var(--iconBase)"}
          />
        </linearGradient>
      </defs>
      <path
        d={rail[name]}
        fill="var(--iconDepth)"
        transform="translate(0 1.5)"
        fillRule="evenodd"
      />
      <path d={rail[name]} fill={"url(#" + id + ")"} fillRule="evenodd" />
      {smart && (
        <path
          d="M14 4L23 10M20 6L25 16"
          stroke="var(--smartLine)"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
