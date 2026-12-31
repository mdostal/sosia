PANT-4611: neighbour reply drafts

Contract: a separate, default-off draft permission allows twin_draft and twin_draft_result. Each call verifies the neighbour and bound side. The chosen API/local model receives side tone and caller material only, with no tools, held writing, or other sides. Claude subscription command remains owner-only. Draft claims are conservatively unverified; plain tone checks report mismatches.

Pending drafts live in a bounded, expiring process cache, bound to home, bearer and side. Incoming material is never persisted. Result submission consumes the handle and proposes a draft/approved pair; it cannot grant learning consent. Pairs live separately in writing.db so bulk writing consent cannot approve them. The owner sees the pair in Connections and grants per-piece yes/no or forget. Only yes copies the approved version into training pieces; no removes eligibility. Forget removes both versions, tombstones both fingerprints and scrubs managed backups.

Plan review: reviewer identified bulk-consent bypass and backup persistence; separate pair table and existing forget lifecycle address both. Exported training datasets/models remain outside automatic erasure, matching existing forget limitations.

Checks: real HTTP MCP client draft/result; default denial/off/revoked/rotated and side changes; owner-only review; no incoming field or model errors on disk; forgetting and backup; UI yes/no/delete and default permission. Focused tests and typecheck only on Hive; full gate on dragon.
