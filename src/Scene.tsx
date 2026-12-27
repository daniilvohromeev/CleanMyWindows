import { useId } from "react";
export function Scene({ active = false }: { active?: boolean }) {
  const id = useId();
  return (
    <div className={"scene " + (active ? "active" : "")} aria-hidden>
      <svg className="silk" viewBox="0 0 1000 580" preserveAspectRatio="none">
        <defs>
          <linearGradient id={id}>
            <stop stopColor="#28d5ff" />
            <stop offset=".35" stopColor="#458aff" />
            <stop offset=".68" stopColor="#9651ff" />
            <stop offset="1" stopColor="#f08cff" />
          </linearGradient>
          <filter id={id + "a"}>
            <feGaussianBlur stdDeviation="13" />
          </filter>
        </defs>
        {[0, 1].map((n) => (
          <g
            key={n}
            fill="none"
            stroke={"url(#" + id + ")"}
            transform={n ? "translate(0 610) scale(1 -1)" : ""}
            opacity={n ? 0.6 : 1}
          >
            <path
              filter={"url(#" + id + "a)"}
              opacity=".34"
              strokeWidth="38"
              d="M-50 150 C 180 170, 140 415, 490 310 S 880 130, 1050 260"
            />
            {Array.from({ length: 34 }, (_, i) => (
              <path
                key={i}
                opacity={i === 0 ? 0.65 : 0.05}
                strokeWidth={i === 0 ? 1.2 : 1.9}
                d={`M-50 ${125 + i * 3} C 180 ${148 + i * 2}, 140 ${414 + i * 2}, 490 ${310 + i} S 880 ${110 + i * 6}, 1050 ${247 - i * 2}`}
              />
            ))}
          </g>
        ))}
      </svg>
      <div className="orbit">
        <b />
        <b />
      </div>
      {Array.from({ length: 48 }, (_, i) => (
        <i
          key={i}
          style={{
            left: ((i * 17.27) % 100) + "%",
            top: 10 + ((i * 31.7) % 78) + "%",
            animationDelay: -(i % 10) * 0.4 + "s",
          }}
        />
      ))}
    </div>
  );
}
