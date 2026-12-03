# From participation to proof — Building CulturaGO on Stellar

A dancer can spend years attending workshops, training at different schools, and performing at festivals. When someone asks about that experience, she may have to piece it back together from certificates, emails, and photos. CulturaGO began with a question: could cultural organizations issue credentials that participants could keep in one passport, share by link, and let others verify independently?

During the November Instawards sprint, I built and demonstrated an end-to-end version of that workflow on Stellar Testnet. An authorized organizer issues a participation credential. CulturaGO records its digital fingerprint through a Soroban contract. A visitor can then open the public credential page and check whether its contents match the record. By the fourth delivery, three test credentials had been anchored and verified. Along the way, I learned that the hardest decisions often came after the first successful transaction.

## Week 1 — Give the credential a place to live

I started with the organizer’s workflow and the participant’s passport. An authorized organizer needed a way to issue a credential tied to evidence of participation. The participant needed a page where that credential could be found and shared. I used a synthetic dancer profile throughout the demo to keep the focus on the workflow and protect participants’ personal information.

The first delivery used a simulated gateway for local issuance. That let me test how a credential was created and displayed before connecting issuance to Testnet. It also taught me to label evidence by environment. A local issuance test shows that the application can create and display a credential. A public demo link shows what a visitor can access. Keeping those claims precise made the later demos easier to reproduce and explain. [Week 1 changelog](week-1.md)

## Week 2 — Anchor the credential on Stellar Testnet

The second week connected issuance to a Soroban contract. CulturaGO puts the fields covered by verification into a consistent representation and computes a SHA-256 fingerprint. An authorized operator submits the fingerprint to the contract. The confirmed transaction can be inspected on Testnet, and the fingerprint can be read back from the contract for comparison.

The integration exposed a practical challenge. If a request times out after submission, the transaction may still have gone through. Retrying immediately risks duplicating the issuance. I tested how the application checks what happened to the original submission before retrying. I also tested rejection cases for unauthorized operators and for evidence linked to a different participant or event. Those cases helped me see where the application needed to give the organizer a clear answer even when the network response was incomplete. [Week 2 changelog](week-2.md)

## Week 3 — Show what verification actually found

In week three, I brought verification into the public credential page. Anyone can open it without signing in. CulturaGO recalculates the fingerprint from the credential’s covered fields, reads the fingerprint stored in the contract, and compares the two.

The interface needed three distinct outcomes. A **match** means the fingerprints agree. A **mismatch** means CulturaGO successfully read the Stellar record and found that the fingerprints differ. **Verification unavailable** means the application couldn’t complete the check and the visitor can try again later.

This was one of my biggest lessons from the sprint. If the interface simply says “verification failed,” the visitor has to guess whether the credential differs from the record or the network request failed. I added controlled demo variants so people could see both outcomes. I also made the scope of the check explicit on the page. The fingerprint comparison checks the integrity of the covered fields against the on-chain record. The issuing organization is the source of the participation claim. [Week 3 changelog](week-3.md)

## Week 4 — Demonstrate the full workflow in DEV

For the final delivery, I wanted one walkthrough that started with the organizer and ended with someone checking the same credential in a private browser window. I issued the third synthetic credential from the organizer panel in DEV, followed it through confirmation on Stellar Testnet, and opened it from the public passport without signing in. The transaction was confirmed in ledger **6027319**. The fingerprint CulturaGO recalculated matched the one read from the Soroban contract. I also rechecked the two earlier credentials from the same passport. [Public passport](https://dev.culturago.cl/p/camila-danzante-sintetica) · [Testnet transaction](https://stellar.expert/explorer/testnet/tx/02a703ccc1a35b5491abe2d4f9ae9c9960e8f46822e70cc76daf987ea0a7e8d9)

The final regression checks covered the application with PostgreSQL, the Stellar gateway, and the contracts. I documented the public link, transaction, ledger, and fingerprint comparison for each test credential. Once I finished the issuance demo, I disabled Testnet writes from DEV and checked again that all three credentials could be verified without signing in. The final video also shows the two failure messages, so viewers can see what the application reports in each case. [Week 4 changelog](week-4.md) · [Final demo video](https://drive.google.com/file/d/1olOu-3bEAG2IX-6bRiB-aAMwxdKQqzCA/view)

## What comes next

The sprint showed that one authorized issuer could complete the workflow with test data. Next, I want to try it with a cultural organization and learn how issuance fits into its day-to-day work. On Stellar, I want to test onboarding a second organization, authorizing its operators, and making it clear who issued each credential when a visitor verifies it. I also want to observe whether organizers can recover from an interrupted submission and whether visitors understand the verification messages on their own.

Thanks to Stellar Chile, Tellus Cooperative, and everyone who followed the weekly demos. Instawards gave me a rhythm for building, testing, and sharing evidence each week. I’ll keep sharing what I learn as CulturaGO moves from a Testnet demo toward a pilot with the organizations that can put these credentials to work. [Week 4 post on X](https://x.com/blakyto/status/2128583868014121080)
