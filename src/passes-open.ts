/**
 * Whether automatic acceptance may run, be set or be undone. Shut until its switch, log and undo have
 * their screen (rt-28b opens it). No setting reads or changes this: only a test can put another module in its place.
 */
export const PASSES_OPEN: boolean = false;
