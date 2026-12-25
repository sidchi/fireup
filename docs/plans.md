# Plan builder

A trainer composes what one client will get: a **plan** holds **sessions**, and a session holds
ordered items and files. Pages: `/trainer/clients/[id]`, `/trainer/plans/[id]` and
`/trainer/sessions/[id]`.

## Drafts

A new session has no `startsAt`. It is a draft: nothing is sent, and the client cannot read its
files. Scheduling (roadmap item 8) sets the time.

## Items are copies

A session can start from a template, and takes single library entries and notes. Each item stores
its own title, details and video link (`src/lib/plan/snapshot.ts`), so editing or deleting a
library entry never changes a session.

## Attachments

```mermaid
flowchart LR
  F[Form post] -->|size, type, quota| S[(FileStore: random key)]
  S --> R[(Attachment row)]
  G[GET /api/attachments/id] -->|may this user read it?| R
  G --> S
```

`FileStore` has two implementations: a **private** Vercel Blob store in production, and a directory
(`.uploads/`) in development and tests. A deployment with neither refuses uploads.

| Rule          | How                                                                            |
| ------------- | ------------------------------------------------------------------------------ |
| Type          | PDF, JPEG, PNG or WebP, decided from the leading bytes. No SVG.                |
| Size          | 4 MB a file, 5 files a session, 200 MB a trainer (`src/lib/plan/limits.ts`)    |
| Name          | No path or control characters; the extension follows the content               |
| Who can read  | The owning trainer; the client once the session is scheduled and not skipped   |
| Everyone else | 404, administrators included, the same answer as for an id that does not exist |
| Caching       | `private, no-store`; images display, PDFs download                             |

Files are served through the app, never by a storage URL, so access ends the moment the rules say
so. A signed URL would keep working for anyone it was forwarded to until it expired.

The bytes are written before the row and deleted after it. A failure in between can leave an
unreferenced blob, which nothing can read, but never a row pointing at nothing.

## Limitations

- 4 MB is set by the 4.5 MB body limit of a Vercel function. Larger files need the browser to
  upload straight to Blob with a short-lived token.
- Type checking reads the signature only. It does not scan for malware.
- Counts and quota are checked before inserting, not locked, so simultaneous uploads can overshoot.
- Deleting a whole account does not yet remove its files (item 19).
