import { sides, type Plan, type Movement } from "../../packages/core/signals";

const width = (n: number) => Math.min(43, 100 / n);
const offset = (n: number, i: number) => -(6 + width(n) * (i + 0.5));
function point(side: number, x: number, y: number) {
  return [
    [x, y],
    [-y, x],
    [-x, -y],
    [y, -x],
  ][side].join(" ");
}
function route(m: Movement, lane: number, n: number) {
  const x = offset(n, lane),
    exit = [24, 46, 72][m.turn],
    bend = m.turn === 2 ? -100 : -42;
  return (
    "M" +
    point(m.side, x, -143) +
    " C" +
    point(m.side, x, bend) +
    " " +
    point(m.to, exit, bend) +
    " " +
    point(m.to, exit, -139)
  );
}
const arrows = [
  "M0 -12V0Q0 6 6 6H11M6 1L11 6 6 11",
  "M0 -12V12M-5 7L0 12 5 7",
  "M0 -12V0Q0 6 -6 6H-11M-6 1L-11 6 -6 11",
];
export function JunctionDiagram({
  plan,
  flows,
  selected,
  choose,
  light,
  errors,
}: {
  plan: Plan;
  flows: Movement[];
  selected: number;
  choose?: (n: number) => void;
  light?: string;
  errors: string[];
}) {
  const ink = light === "黄灯" ? "#eaa209" : light ? "#06976a" : "#2563eb";
  return (
    <svg
      className={choose ? "junction-map" : undefined}
      viewBox="-350 -350 700 700"
      aria-label="路口渠化与放行示意图"
    >
      <defs>
        {["#dd4058", ink].map((c, i) => (
          <marker
            key={c}
            id={"flow" + i}
            markerUnits="userSpaceOnUse"
            markerWidth="23"
            markerHeight="23"
            refX="16"
            refY="11"
            orient="auto"
          >
            <path d="M0 1L22 11 0 21 5 11Z" fill={c} />
          </marker>
        ))}
      </defs>
      <rect
        x="-126"
        y="-126"
        width="252"
        height="252"
        rx="25"
        fill="var(--panel)"
        stroke="var(--line)"
        strokeWidth="2"
      />
      {plan.arms.map(({ lanes }, s) => {
        const n = lanes.length,
          w = width(n),
          active = s === selected && !light;
        return (
          <g
            key={s}
            transform={"rotate(" + s * 90 + ")"}
            onClick={() => {
              if (!light) choose?.(s);
            }}
            style={{ cursor: light || !choose ? "default" : "pointer" }}
          >
            {n > 0 && (
              <>
                <path
                  d={`M${-10 - n * w} -297V-148Q${-10 - n * w} -118 -124 -118H124Q99 -118 99 -148V-297`}
                  fill="var(--panel)"
                  stroke="var(--line)"
                  strokeWidth="2"
                />
                <path
                  d="M-2 -297V-146 M2 -297V-146"
                  stroke="#dba642"
                  strokeWidth="2.5"
                />
                <path
                  d="M49 -297V-148"
                  stroke="var(--line)"
                  strokeDasharray="12 9"
                  strokeWidth="2.5"
                />
                {[25, 73].map((x) => (
                  <path
                    key={x}
                    d={arrows[1]}
                    transform={`translate(${x} -220) rotate(180)`}
                    stroke="var(--gray)"
                    strokeWidth="3"
                    opacity=".56"
                    fill="none"
                  />
                ))}
                {lanes.map((lane, i) => (
                  <g key={i} transform={`translate(${offset(n, i)} -224)`}>
                    {active && (
                      <rect
                        x={-w / 2}
                        y="-73"
                        width={w}
                        height="149"
                        fill="var(--pale)"
                      />
                    )}
                    {i > 0 && (
                      <path
                        d={`M${w / 2} -73v149`}
                        stroke="var(--map)"
                        strokeWidth="2"
                      />
                    )}
                    <g
                      transform={`scale(${Math.min(1.32, w / 27)})`}
                      stroke={active ? "var(--blue)" : "var(--text)"}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      fill="none"
                      strokeLinejoin="round"
                    >
                      {lane.map((t) => (
                        <path key={t} d={arrows[t]} />
                      ))}
                    </g>
                    {!light && (
                      <text
                        y="-44"
                        fill={active ? "var(--blue)" : "var(--gray)"}
                        textAnchor="middle"
                        fontSize="15"
                        transform={`rotate(${-s * 90} 0 -49)`}
                      >
                        {i + 1}
                      </text>
                    )}
                  </g>
                ))}
                <path
                  d={`M${-6 - n * w} -148H-5`}
                  stroke={active ? "var(--blue)" : "var(--gray)"}
                  strokeWidth="5"
                />
                <path
                  d={`M${-6 - n * w} -131H94`}
                  stroke="var(--map)"
                  strokeWidth="19"
                  strokeDasharray="5 7"
                  opacity=".68"
                />
              </>
            )}
            <g transform={`translate(0 -322) rotate(${-s * 90})`}>
              <circle
                r="21"
                fill={active ? "#2563eb" : "var(--panel)"}
                stroke="var(--line)"
              />
              <text
                y="7"
                textAnchor="middle"
                fill={active ? "white" : "var(--gray)"}
                fontSize="21"
                fontWeight="600"
              >
                {sides[s]}
              </text>
            </g>
          </g>
        );
      })}
      {light !== "全红" &&
        flows.flatMap((m) =>
          m.lanes.map((l) => {
            const bad = errors.includes(m.id);
            return (
              <path
                key={m.id + l}
                d={route(m, l, plan.arms[m.side].lanes.length)}
                fill="none"
                pointerEvents="none"
                stroke={bad ? "#dd4058" : ink}
                strokeWidth="6"
                strokeLinecap="round"
                opacity=".91"
                markerEnd={bad ? "url(#flow0)" : "url(#flow1)"}
              />
            );
          }),
        )}
      {light === "全红" && (
        <text
          textAnchor="middle"
          y="9"
          fill="#dd4058"
          fontSize="28"
          fontWeight="bold"
        >
          全红
        </text>
      )}
    </svg>
  );
}
