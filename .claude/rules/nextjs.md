---
paths:
  - "**/app/**"
  - "**/components/**"
---
# Next.js
- Authorize tenant and role inside every Server Action and Route Handler.
- Fetch in Server Components, not `useEffect`. Run independent fetches in parallel.
- Push `"use client"` down to the smallest interactive part.
- Cache keys and tags include `tenantId`. Revalidate precise tags, not `revalidatePath('/')`.
- Wrap slow sections in Suspense.
- Import directly; avoid heavy barrel files.
- Use Edge runtime only for simple handlers with no Node-native APIs.
- Give responsive `next/image` a correct `sizes`.
