// The map, the tree and dialogs share one vector palette per webview.
// Keep the artwork in user space so the lighting also works in a small row.
export function StoragePaint() {
  return (
    <svg
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
      style={{ position: "absolute", pointerEvents: "none" }}
    >
      <defs>
        <linearGradient id="cmw-tab" x2=".22" y2="1">
          <stop stopColor="var(--enamel-top, #b6faff)" />
          <stop offset=".22" stopColor="var(--enamel-hi, #4dd8fa)" />
          <stop offset=".45" stopColor="var(--enamel-mid, #2096ea)" />
          <stop offset="1" stopColor="var(--enamel-base, #093790)" />
        </linearGradient>
        <linearGradient id="cmw-paper" x2="0" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset=".2" stopColor="#daf4ff" />
          <stop offset="1" stopColor="var(--enamel-mid, #3d98df)" />
        </linearGradient>
        <radialGradient id="cmw-folder" cx=".62" cy="-.18" r="1.2">
          <stop stopColor="var(--enamel-top, #b8ffff)" />
          <stop offset=".34" stopColor="var(--folder-top)" />
          <stop offset=".72" stopColor="var(--folder-blue)" />
          <stop offset="1" stopColor="var(--folder-base)" />
        </radialGradient>
        <linearGradient id="cmw-edge" x2=".18" y2="1">
          <stop stopColor="white" stopOpacity=".94" />
          <stop
            offset=".36"
            stopColor="var(--enamel-top, #a5f2ff)"
            stopOpacity=".66"
          />
          <stop
            offset=".89"
            stopColor="var(--enamel-hi, #4fbaff)"
            stopOpacity=".38"
          />
          <stop
            offset="1"
            stopColor="var(--enamel-top, #a1ecff)"
            stopOpacity=".72"
          />
        </linearGradient>
        <linearGradient id="cmw-gloss" x2=".5" y2=".6">
          <stop stopColor="#fff" stopOpacity=".55" />
          <stop offset="1" stopColor="#dfffff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="cmw-metal" x2=".19" y2="1">
          <stop stopColor="#f9feff" />
          <stop offset=".48" stopColor="#d4eaff" />
          <stop offset=".86" stopColor="#92b9e6" />
          <stop offset="1" stopColor="#7197d5" />
        </linearGradient>
        <linearGradient id="cmw-drive" x2="0" y2="1">
          <stop stopColor="#508dd3" />
          <stop offset="1" stopColor="#153d84" />
        </linearGradient>
        <path
          id="cmw-fascia"
          d="M5 38 Q4 27 16 27 H84 Q96 27 95 38 L91.5 68 Q90 79 78 79 H22 Q10 79 8.5 68Z"
        />
      </defs>
    </svg>
  );
}

type Art = { size?: number; className?: string };
export function FolderGlyph({
  size = 20,
  className = "",
  open = false,
}: Art & { open?: boolean }) {
  return (
    <svg
      className={"folderGlyph " + className}
      viewBox="0 0 100 86"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      data-open={open || undefined}
    >
      <path
        d="M8 18Q8 5 20 5H34C42 5 42 13 50 13H80Q92 13 92 25V67Q92 81 79 81H21Q8 81 8 67Z"
        fill="url(#cmw-tab)"
        stroke="url(#cmw-edge)"
        strokeWidth="1.4"
      />
      <path
        d="M9 19Q9 9 20 9H33C41 9 42 17 51 17H80Q90 17 91 26V43H9Z"
        fill="url(#cmw-gloss)"
      />
      <g className="folderPaper">
        <rect
          x="14"
          y="19"
          width="72"
          height="49"
          rx="6"
          fill="url(#cmw-paper)"
        />
        <rect
          x="12"
          y="23"
          width="76"
          height="47"
          rx="6"
          fill="url(#cmw-paper)"
        />
      </g>
      <g className="folderCover">
        <use href="#cmw-fascia" y="2.6" fill="var(--enamel-edge, #1151ae)" />
        <use
          href="#cmw-fascia"
          fill="url(#cmw-folder)"
          stroke="url(#cmw-edge)"
          strokeWidth="1.6"
        />
        <path
          d="M8 39Q7 30 18 30H83Q92 30 93 37C83 54 48 69 11 63Z"
          fill="url(#cmw-gloss)"
          opacity=".7"
        />
        <path
          d="M11 68Q13 77 23 77H77Q87 77 89 68"
          fill="none"
          stroke="var(--enamel-top, #88e8ff)"
          strokeOpacity=".47"
          strokeWidth="1.2"
        />
      </g>
    </svg>
  );
}
export function DriveGlyph({
  size = 20,
  className = "",
  removable = false,
}: Art & { removable?: boolean }) {
  return (
    <svg
      className={"driveGlyph " + className}
      viewBox="0 0 100 88"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M5 51 17 18Q19 11 30 11H70Q81 11 83 18L95 51V65Q95 77 83 77H17Q5 77 5 65Z"
        fill="url(#cmw-drive)"
        stroke="var(--iconDepth)"
        strokeWidth="2"
      />
      <path
        d="M5 53 17 18Q19 11 30 11H70Q81 11 83 18L95 53Q93 46 84 46H16Q7 46 5 53Z"
        fill="url(#cmw-metal)"
        stroke="url(#cmw-edge)"
        strokeWidth="2"
      />
      <rect
        x="8"
        y="48"
        width="84"
        height="26"
        rx="10"
        fill="url(#cmw-drive)"
        stroke="#d4f3ff"
        strokeOpacity=".54"
        strokeWidth="1.2"
      />
      <circle cx="23" cy="61" r="5" fill="#88fff0" />
      <rect x="44" y="58" width="37" height="6" rx="3" fill="#08255c" />
      {removable && (
        <path d="M39 36 50 21 61 36ZM39 39H61V42H39Z" fill="#375d9e" />
      )}
    </svg>
  );
}
