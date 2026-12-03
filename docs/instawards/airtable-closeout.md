# November 2026 Instawards closeout — Airtable

**Submitted:** December 3, 2026 (Chile). Airtable displayed “¡Gracias por enviar el formulario!” after submission. The screen did not display a response link, and no confirmation email was reported at the time.

![Airtable submission confirmation](airtable-confirmation.png)

The image is cropped to show the confirmation and omit the prefilled form URL. This document reconstructs the answers prepared for the form. The confirmation establishes submission but does not expose the saved field values or attachments.

## Deliverables Completed

### Deliverable 1 Completed

Completed — D1: Authorized credential issuance and cultural passport. Implemented and demonstrated a workflow for authorized organizers to issue a participation credential tied to evidence and display it in a public cultural passport. The issuance workflow was tested locally with a simulated gateway and synthetic data. [Changelog](week-1.md)

### Deliverable 2 Completed

Completed — D2: Stellar Testnet anchoring. Connected authorized issuance to a Soroban contract, anchored a credential fingerprint on Stellar Testnet, and verified the recorded fingerprint. Tested rejection of unauthorized operators and unrelated evidence, as well as reconciliation after an uncertain submission. [Changelog](week-2.md)

### Deliverable 3 Completed

Completed — D3: Public verification backed by Stellar Testnet. Deployed a public credential page in DEV that compares the recalculated fingerprint with the contract record without requiring sign-in. Demonstrated three outcomes: match, mismatch, and verification temporarily unavailable. [Changelog](week-3.md)

Completed — D4: MVP release and end-to-end demonstration. Issued the third test credential in DEV, confirmed its Stellar Testnet transaction in ledger 6027319, and verified all three test credentials through the public passport without signing in. Documented the release checks, credential evidence, and final demonstration. [Changelog](week-4.md) · [Demo video](https://drive.google.com/file/d/1olOu-3bEAG2IX-6bRiB-aAMwxdKQqzCA/view) · [Social proof](https://x.com/blakyto/status/2128583868014121080)

The form displayed three deliverable fields. The prepared third answer included D3 and D4 under separate labels.

## Evidence Collected

### Evidence 1

Authorized issuance and public passport demonstrated with synthetic data. D1 issuance used a simulated gateway. [Public passport](https://dev.culturago.cl/p/camila-danzante-sintetica) · [D1 evidence](week-1.md)

### Evidence 2

[Credential Registry V2 Soroban contract on Stellar Testnet](https://stellar.expert/explorer/testnet/contract/CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6) · [D2 anchoring transaction, ledger 5887587](https://stellar.expert/explorer/testnet/tx/a11f5c4c81ae80db6fb7b9d6f73290fb3cb82085606568ce25954f35db1073f1) · [Contract deployment evidence](../evidence/v2-d2-contract-deployment.json)

### Evidence 3

- **D3:** [Public verification](https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7) · [Testnet transaction, ledger 5940289](https://stellar.expert/explorer/testnet/tx/50b9132ce5adfe4f699814e332067863756d45efc7e3f5b511736bd6c1e5654a)
- **D4:** [Public verification](https://dev.culturago.cl/credentials/cg2_bcNUtw-vqL9a_htS) · [Testnet transaction, ledger 6027319](https://stellar.expert/explorer/testnet/tx/02a703ccc1a35b5491abe2d4f9ae9c9960e8f46822e70cc76daf987ea0a7e8d9) · [Evidence matrix for all three test credentials](../evidence/v2-d4-credential-matrix.md)

### Supporting Materials

The form accepted file attachments. Weekly sprint notes and verification screenshots were discussed as supporting materials. The confirmation screen does not show which files were attached. [Devlog article](devlog.md) · [Weekly materials in Drive](https://drive.google.com/drive/folders/14BYbEhHfDDzECnWvh90-Crvrq7dOYPWe)

## Outcome and Feedback

### General Comments and Outcomes

CulturaGO completed the four Instawards deliverables, from authorized issuance to public verification. We anchored three test credentials through Soroban and verified all three from the public cultural passport without signing in. The sprint gave us a working MVP and a repeatable demo. Our next step is to pilot the workflow with a cultural organization and test onboarding a second issuer and its operators.

### Blockers or Lessons Learned

After a submission timeout, the original transaction must be checked before retrying to avoid duplicate issuance. Public verification also needs distinct outcomes for a fingerprint mismatch and for a temporary failure to query Stellar. We demonstrated both so visitors can tell whether the credential differs from the on-chain record or whether they should try again later.

## Assessment & Next Steps

- **Completion Self-Assessment:** Fully Completed.
- **Quality Score:** 5/5 was recommended in the prepared response.
- **Quality Score Explanation:** All four sprint deliverables are documented and backed by reproducible evidence. We demonstrated authorized issuance, Soroban anchoring, and public verification without sign-in for three test credentials on Stellar Testnet. The demo also shows how the verifier distinguishes a fingerprint mismatch from a temporary failure to query Stellar.
- **Suggested Next Step:** Follow-on Sprint, focused on a pilot and onboarding a second issuer in Stellar.
