"use client";

import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { requestUnreadPoll, shiftUnread } from "@/lib/unread";
import { markNotificationRead } from "./actions";

/** Dashboard "Latest notifications" row: opening it marks the notification read (also when opened in a new tab). */
export function NotificationRow({ id, href, title, meta, read }: { id: string; href: string; title: string; meta: string; read: boolean }) {
  const [seen, setSeen] = useState(read);
  const markRead = () => {
    if (seen) return;
    setSeen(true);
    shiftUnread(-1);
    markNotificationRead(id).then(
      (r) => {
        if (!r.ok) requestUnreadPoll();
      },
      () => requestUnreadPoll(),
    );
  };
  return (
    <Link href={href} onClick={markRead} onAuxClick={(e) => e.button === 1 && markRead()} className="flex items-center gap-3 border-t border-line-soft px-4 py-3 hover:bg-[#f7f9ff] sm:px-5">
      <span className={cn("size-2 shrink-0 rounded-full", seen ? "bg-transparent" : "bg-brand-500")} role="img" aria-label={seen ? "Read" : "Unread"} />
      <span className={cn("min-w-0 flex-1 truncate text-[13px] text-ink sm:text-sm", seen ? "font-medium" : "font-semibold")}>{title}</span>
      <span className="shrink-0 text-xs text-muted">{meta}</span>
    </Link>
  );
}
