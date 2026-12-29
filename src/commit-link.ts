// A commit in a repository the owner named (so-23) is linked by its own hash:
// sosia:commit/<hash>, or one line of its record. Its record is a row in
// documents whose hash is commit:<hash>, so the same commit is kept once and
// its link finds it.
export const COMMIT = /^sosia:commit\/([0-9a-f]{40}|[0-9a-f]{64})(?:#line=(\d+))?$/;
export const commitKey = (hash: string): string => `commit:${hash}`;
