import { cn } from "@/lib/cn";
import type { CardView } from "@/lib/id-card/card";
import { BACK, CARD_COLORS, CARD_H, CARD_W, FRONT, photoTransform, type CardText } from "@/lib/id-card/layout";

const FONT = "Helvetica, Arial, sans-serif";

function Text({ t }: { t: CardText }) {
  return (
    <text
      x={t.x}
      y={t.y}
      fontSize={t.size}
      fontFamily={FONT}
      fontWeight={t.bold ? 700 : 400}
      fill={t.color}
      textAnchor={t.anchor}
      textLength={t.width}
      lengthAdjust="spacingAndGlyphs"
    >
      {t.text}
    </text>
  );
}

/** One side of a staff ID card, laid out exactly like the PDF (same geometry and text sizes). */
export function IdCardFace({ view, side, className }: { view: CardView; side: "front" | "back"; className?: string }) {
  const { layout, qr } = view;
  return (
    <svg
      viewBox={`0 0 ${CARD_W} ${CARD_H}`}
      role="img"
      aria-label={side === "front" ? "ID card, front" : "ID card, back"}
      className={cn("block h-auto w-full overflow-hidden rounded-[4%/2.6%] shadow-[0_2px_10px_rgba(16,24,58,0.14)] ring-1 ring-line", className)}
    >
      {side === "front" ? (
        <>
          <image href="/brand/id-front.jpeg" x={0} y={0} width={CARD_W} height={CARD_H} preserveAspectRatio="none" />
          {view.photoUrl && (
            <g transform={photoTransform(view.photoFit)}>
              <image href={view.photoUrl} x={FRONT.photo.x} y={FRONT.photo.y} width={FRONT.photo.w} height={FRONT.photo.h} preserveAspectRatio="xMidYMax meet" />
            </g>
          )}
          <rect x={FRONT.band.x} y={FRONT.band.y} width={FRONT.band.w} height={FRONT.band.h} fill={CARD_COLORS.band} />
          {layout.globe && (
            <g fill="none" stroke={CARD_COLORS.white} strokeWidth={1.2}>
              <circle cx={layout.globe.cx} cy={layout.globe.cy} r={layout.globe.r} />
              <ellipse cx={layout.globe.cx} cy={layout.globe.cy} rx={layout.globe.r * 0.45} ry={layout.globe.r} />
              <line x1={layout.globe.cx - layout.globe.r} y1={layout.globe.cy} x2={layout.globe.cx + layout.globe.r} y2={layout.globe.cy} />
            </g>
          )}
          {layout.front.map((t, i) => (
            <Text key={i} t={t} />
          ))}
        </>
      ) : (
        <>
          <image href="/brand/id-back.jpeg" x={0} y={0} width={CARD_W} height={CARD_H} preserveAspectRatio="none" />
          <rect x={BACK.panel.x} y={BACK.panel.y} width={BACK.panel.size} height={BACK.panel.size} rx={BACK.panel.radius} fill={CARD_COLORS.white} />
          {qr && (
            <svg x={BACK.qr.cx - BACK.qr.size / 2} y={BACK.qr.cy - BACK.qr.size / 2} width={BACK.qr.size} height={BACK.qr.size} viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges">
              <path d={qr.runs.map(([r, c, len]) => `M${c} ${r}h${len}v1h-${len}z`).join("")} fill={CARD_COLORS.qr} />
            </svg>
          )}
          {layout.back.map((t, i) => (
            <Text key={i} t={t} />
          ))}
        </>
      )}
    </svg>
  );
}

/** Front and back, side by side. */
export function IdCardPair({ view, className }: { view: CardView; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-3 sm:gap-4", className)}>
      <IdCardFace view={view} side="front" />
      <IdCardFace view={view} side="back" />
    </div>
  );
}
