/** Up to six tracks into one chip: a track lights up when its team is here. Left side red, right side blue, top to bottom. */
const TRACKS = [
  ["M34 42H58L82 76", 34, 42], ["M28 100H70", 28, 100], ["M34 158H58L82 124", 34, 158],
  ["M166 42H142L118 76", 166, 42], ["M172 100H130", 172, 100], ["M166 158H142L118 124", 166, 158],
] as const;

/** `here` has a value for each of the six places. Null is an empty place: it gets no track, so nobody looks missing. */
export function CircuitChip({ here, className }: { here: readonly (boolean | null)[]; className?: string }) {
  const count = here.filter(Boolean).length;
  const teams = here.filter((h) => h !== null).length;
  return (
    <svg viewBox="0 0 200 208" role="img" aria-label={`${count} of ${teams} ${teams === 1 ? "team" : "teams"} here`} className={className}>
      <rect y="8" width="200" height="200" rx="38" fill="#0b0b0b" />
      <rect x="1" y="1" width="198" height="198" rx="37" fill="#242424" stroke="#4a4a4a" strokeWidth="2" />
      {TRACKS.map(([path, x, y], i) => here[i] != null && (
        <g key={path} className={`transition-colors duration-300 ${here[i] ? "text-lime" : "text-[#6a6a6a]"}`}>
          <path d={path} fill="none" stroke="currentColor" strokeWidth="9" strokeLinejoin="round" />
          <circle cx={x} cy={y} r="13" fill="currentColor" /><circle cx={x} cy={y} r="5.5" fill="#242424" />
        </g>
      ))}
      <rect x="66" y="70" width="68" height="68" rx="16" fill="#bdbdbd" /><rect x="66" y="66" width="68" height="68" rx="16" fill="#fff" />
      <text x="100" y="116" textAnchor="middle" fontSize="44" fontWeight="700" fill="#242424">{count}</text>
    </svg>
  );
}

// A raised circuit board: bundles of tracks [x, how many, turn height, turn width, end height].
const BUNDLES = [[20, 4, 600, 120, 330], [330, 3, 820, -60, 640], [600, 4, 760, 110, 470], [960, 2, 700, 40, 250]] as const;
const BOARD = BUNDLES.flatMap(([x, n, turn, dx, end]) => Array.from({ length: n }, (_, i) => {
  const a = x + i * 46, y = turn + i * 19 * Math.sign(dx), top = end + (i % 2) * 54;
  const line = (down: number, left = 0) => `M${a - left} 960V${y + down}L${a + dx - left} ${y - Math.abs(dx) + down}V${top + down}`;
  return { key: a, x: a + dx, top, line };
}));

/** Behind the logo on the sign-in page. Signals run along the tracks, unless the device asks for less motion. */
export function CircuitBoard() {
  return (
    <div aria-hidden="true" className="absolute -inset-x-[12%] top-1/4 -bottom-10 [perspective-origin:50%_0%] [perspective:1200px]">
      <svg viewBox="0 0 1100 960" preserveAspectRatio="xMidYMax slice" className="size-full origin-bottom [transform:rotateX(46deg)]">
        <g fill="none" strokeLinejoin="round">
          <path d={BOARD.map((t) => t.line(9)).join("")} stroke="#138a0a" strokeWidth="16" />
          <path d={BOARD.map((t) => t.line(0)).join("")} stroke="#25ac19" strokeWidth="16" />
          <path d={BOARD.map((t) => t.line(0, 5)).join("")} stroke="#63e656" strokeWidth="2.5" />
          {BOARD.map((t, i) => i % 2 === 0 && (
            <path key={t.key} d={t.line(0)} className="signal" pathLength={100} strokeDasharray="5 95" stroke="#fff" strokeWidth="7" strokeLinecap="round" style={{ animationDelay: `${-((i * 1.7) % 6)}s` }} />
          ))}
        </g>
        {BOARD.map((t) => (
          <g key={t.key}>
            <circle cx={t.x} cy={t.top + 9} r="21" fill="#138a0a" /><circle cx={t.x} cy={t.top} r="21" fill="#25ac19" /><circle cx={t.x} cy={t.top} r="10" fill="#3dd52e" />
          </g>
        ))}
      </svg>
    </div>
  );
}
