const WIDTH = 100;
const HEIGHT = 24;
const PAD = 2;

interface SparklineProps {
  readonly values: readonly number[];
  readonly label: string;
  readonly className?: string;
}

export function Sparkline({ values, label, className = "" }: SparklineProps) {
  const peak = Math.max(...values, 0);
  const points = values.map((value, index) => {
    const x = (index / Math.max(values.length - 1, 1)) * WIDTH;
    const y = HEIGHT - PAD - (peak > 0 ? value / peak : 0) * (HEIGHT - 2 * PAD);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  return (
    <svg
      className={`sparkline ${className}`}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <polyline points={points.join(" ")} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
