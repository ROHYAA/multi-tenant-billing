# Plan: move the live site from Java to Laravel

Written 2027-01-02. **Parked the same day: we chose to build stock in the Java app instead.** Nothing here was done. Commands and rollback are in [PHASE_9_RUNBOOK.md](PHASE_9_RUNBOOK.md); this file updates what has changed since it was written.

## Why

The live site (`mtbs-app.onrender.com`) runs the Java app in `src/`. Stock history, receipts, corrections, returns, low-stock alerts, opening stock and AI stock entry exist only in `backend-laravel/`.

## What we found (from the code, not from the live server)

| Finding | Effect |
|---|---|
| Laravel has a route for the API calls the Angular app makes | Route names match; behaviour still needs the trial below |
| **Used Phones has no Java code**, but the live menu shows it | That page should not work on live today, so there is likely no used-phone data to copy |
| **Java saves uploads to local disk**, and a free Render instance does not keep its disk | Logos and signatures are probably lost on each deploy or restart |
| Laravel has **no Marathi cash memo** | Shops using it would lose it unless it is built first |
| Laravel has **no scheduled jobs** | Subscription expiry and audit cleanup would stop |
| Laravel has **no Dockerfile** | Needed only if we stay on Render |
| Live data is PostgreSQL (one schema per shop); Laravel uses MySQL (shared tables) | Data must be converted with `shopledger:migrate-data`, never yet run on live data |

## Decision needed: hosting

| Option | For | Against |
|---|---|---|
| **A. PHP + MySQL hosting or a small VPS** (recommended) | Keeps uploaded files; MySQL included | Costs money; web address changes unless you use your own domain |
| B. Render (Docker) + MySQL from another provider | Keeps the current address | Render has no managed MySQL; files need paid disk or cloud storage |

Laravel is tested on MySQL, so staying on PostgreSQL is not planned.

## Steps

Each step ends with a check. The live site stays as it is until step 5.

1. **Before anything else**
   - Open live Shop Settings and see whether each shop's logo and signature still show. Save the originals elsewhere.
   - Ask whether any shop prints the Marathi cash memo.
   - Back up the live database (`pg_dump`).
   - Check: the backup restores into an empty database.
2. **Close the gaps**
   - Marathi cash memo, if any shop uses it.
   - Subscription expiry and audit cleanup jobs.
   - Email settings, so password reset works.
3. **Trial run on a copy** (on this PC)
   - Restore the backup, run the copy with `--dry-run`, then for real into a test MySQL.
   - Check: counts and money totals match; existing passwords work; each shop sees only its own data; bill numbers continue; sample bills print correctly.
4. **Set up the new server** with an empty database, HTTPS, the built screens, the Gemini key, and daily backups of database and uploads.
   - Check: a test shop can sign up, bill, receive stock and upload a logo.
5. **Switch over** at a quiet time, following runbook section 2
   - Stop changes on Java, back up, copy, verify, then point users to the new address.
   - Check: runbook smoke tests pass.
6. **Afterwards**
   - Keep Java stopped but not deleted.
   - Each shop enters opening stock. Counts typed into the product **Unit** field must be moved there.
   - Everyone logs in again.

## Going back

Switching back to Java is safe only until the first bill or payment is made on Laravel. After that, those records exist only in MySQL. So finish all checks in step 5 before letting shops in.
