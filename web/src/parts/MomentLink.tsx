// A claim in the chat, linked to its moment on the timeline (ap-26).
import { timelineHref } from "../route.ts";

export function MomentLink({ link, children }: { link: string; children: React.ReactNode }) {
  return (
    <a className="mo-claim" href={timelineHref(link)}>
      {children}
    </a>
  );
}
