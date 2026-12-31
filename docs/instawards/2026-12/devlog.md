# What the original QR can still tell you

*December 2026 Stellar Instawards follow-on sprint · Vini, CulturaGO*

Imagine a dance festival sends a participant a certificate and later discovers that it lists the wrong category. The organizer can send a corrected PDF, but the first PDF may already be in an inbox, a WhatsApp chat, or a portfolio. Anyone who receives that first copy should be able to scan its QR and see that the organizer replaced it. If the replacement was later revoked, the same scan should tell them that, too.

That scenario shaped the second CulturaGO sprint with Stellar Chile. CulturaGO grew out of the dance festival context in Chile, where participants collect proof of workshops, performances, and competitions across different organizations. In November, I built a cultural passport with participation credentials that anyone can verify on Stellar Testnet. December took that work one step further. I wanted the QR to remain useful after the organizer made a correction.

## Week 1 — Keep the original and link the correction

I began with the Soroban registry. A replacement creates a new credential for the same participation and marks the original as replaced. The V2.1 registry records both changes and links the two records in a single transaction. That way, the original points to its successor as soon as the replacement is confirmed. A repeat request for the same replacement can recover the existing outcome, and the contract rejects a second, different successor.

The first challenge was introducing that behavior while honoring the links we had already shared. The three November credentials still use their original V2 registry. I deployed a separate V2.1 registry on Testnet and checked that all three older QR codes still verified through V2. That gave me a concrete rule for future releases. Every new registry version comes with a test for a QR someone already holds. [Week 1 changelog](week-1.md)

## Week 2 — Make corrections usable from the organizer panel

Next I brought replacement and revocation into the organizer panel. I wanted the organizer to see which credential was selected, which action was about to run, and what Stellar had confirmed. The public demo uses synthetic participants, predefined corrections and revocation reasons, and a dedicated Testnet signing account. Each demo session works with its own records, and the application limits how many writes can be made in a session and in a day.

The harder part was keeping PostgreSQL and Stellar in agreement. In November, a timeout taught me that a transaction might still have reached the ledger. December made that lesson more important because a replacement changes two records. The app now records the intended action before sending it and updates the displayed credential state after the transaction confirms and the registry readback matches. If a request is interrupted, the app can check the original operation before attempting another submission. I tested retries at the application and contract levels to check that the result remained one effective replacement with one successor. [Week 2 changelog](week-2.md)

## Week 3 — Show what the visitor can verify

For week three, I opened the QR from the same synthetic credential I had replaced in the organizer demo. The public page showed that the original had been replaced, linked to its successor, and reported the successor as revoked after reading that record separately. The original still matched the fingerprint stored on Stellar. That distinction was the most important change to the public page. A copy can match the historical record while the credential it represents is no longer active.

I also tested what visitors see when a network response is missing. If Stellar confirms that the original was replaced but the successor lookup fails, the page can still report the confirmed replacement and say the successor’s current status could not be checked. If neither record can be read, the page says that verification could not be completed at that moment. I added a read-only CLI and guide so reviewers could repeat the registry checks independently of the interface, without signing keys. [Week 3 changelog](week-3.md) · [Independent verification guide](independent-verification-guide.md)

## Week 4 — Let someone else run the demo

For the final week, I tried the demo as an evaluator would, starting in a fresh browser. The homepage needed a clear place to start. On mobile, the contract address also pushed the organizer page wider than the screen. I fixed both and added a way to save the original QR at issuance, so the evaluator could reopen the exact code they received before making any corrections.

The final walkthrough starts from the homepage without an invitation or a passkey. A reviewer can issue synthetic credential A, save its QR, replace A with B, revoke B, and then open A’s QR in a private browser. The same QR now shows A as replaced and B as revoked. In a separate session I also tried to modify an active credential from the first session. That control mattered because a revoked credential would already reject another change. The active record established that the server was enforcing session ownership. I filled the write quota and verified that an additional action was rejected before submission. I also checked the three November QR codes again.

I collected the public links, confirmed transactions, saved Stellar RPC responses, and PostgreSQL and contract test results in the release matrix. That evidence lets a reviewer follow the same example from the browser to the ledger and see how the application recorded the operation. [Week 4 changelog](week-4.md) · [Release evidence matrix](../../evidence/2026-12/v21-d4-release-matrix.md) · [Open the original QR destination](https://dev.culturago.cl/credentials/cg2__aM_RPMxuPg0q8Q8) · [Final walkthrough](https://drive.google.com/file/d/1Oy0zaqiyNqhbYvjJ2XiLBOFDpY2N8Uy-/view)

## What I’m taking into the pilot

The weekly Instawards submissions gave me a reason to test each change with the same example. By week four I could hand someone the original QR and let them discover the outcome themselves. That changed how I think about a release. The organizer needs to know which action was confirmed. The person with the QR needs to know what they can rely on today. The test evidence should answer both questions.

My next step is to speak with festival organizers and dance schools, starting with people connected to Festival de Danza del Vientre Chile. I want to learn how they handled certificates at their last event, how often they made corrections, and whether participants understand the status they see after a scan. I’ll use the Testnet demo for those sessions and look for one organizer willing to rehearse the workflow for an upcoming event. A limited Mainnet pilot would follow production readiness checks, including signing access, issuer permissions, and operational recovery.

Thanks to Stellar Chile and everyone who followed the weekly demos. I’m looking forward to handing the next QR to someone who issues certificates for a living and seeing what they do with it. [Try the Testnet demo](https://dev.culturago.cl/) · [Week 4 post on X](https://x.com/blakyto/status/2138648573004656807)
