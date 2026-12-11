import type { DocBlock } from "@/lib/models/amc";
import { sanitizeRichText } from "@/lib/rich-text";
import { cn } from "@/lib/cn";

/** A rendered client document on screen: rich-text blocks and data tables. */
export function DocBlocks({ blocks, className }: { blocks: DocBlock[]; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-4 text-sm text-ink", className)}>
      {blocks.map((block, i) =>
        block.type === "html" ? (
          // Sanitized again here: stored documents are treated as untrusted.
          <div key={i} className="rich-text" dangerouslySetInnerHTML={{ __html: sanitizeRichText(block.html) }} />
        ) : (
          <div key={i} className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full text-[13px]">
              <thead className="bg-field text-left text-xs text-muted">
                <tr>
                  {block.head.map((h, j) => (
                    <th key={j} className={cn("px-3 py-2 font-semibold", block.align?.[j] === "right" && "text-right")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r} className="border-t border-line-soft">
                    {row.map((cell, j) => (
                      <td key={j} className={cn("px-3 py-2", block.align?.[j] === "right" && "text-right tabular")}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      )}
    </div>
  );
}
