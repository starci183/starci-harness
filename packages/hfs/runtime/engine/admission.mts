// Git pathspecs must distinguish literal Next.js dynamic routes from glob patterns.
const APP_ROUTER_SEGMENT=/^(?:\(\.{1,3}\))*(?:\[\[\.\.\.[A-Za-z0-9_$-]+\]\]|\[(?:\.\.\.)?[A-Za-z0-9_$-]+\])$/;
export const isAppRouterSegment=(part: unknown): boolean=>APP_ROUTER_SEGMENT.test(String(part??''));
