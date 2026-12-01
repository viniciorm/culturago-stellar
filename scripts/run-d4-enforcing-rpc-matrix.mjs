import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.resolve(
  __dirname,
  '../docs/evidence/d4-defensive-campaign/enforcing-rpc-matrix.json'
);

const RPC_URL = process.env.STELLAR_RPC_URL ?? 'https://soroban-testnet.stellar.org';
const PASSPHRASE = Networks.TESTNET;

// Isolated synthetic V2 credential canary (operational contract CBKX6WIZ... is NEVER invoked)
const CANARY_CONTRACT_ID = 'CBJKJVMLTOMSSSEK6YIF6K4PO2LNABDZH3ZQZGD5D4TC62YRWEXX6YSZ';
const CANARY_OPERATOR = 'GDJPB3XTOQD4SOPJL7KYYF4TT3VYGETU74UYTCXWEK3HRITEB3B3IXAN';
const CANARY_CRED_1_ID_HEX = '081cd2ad71b388f3cb08cff869f032c19bce35b7f748747c4058e4fc5f3ef6e8';
const CANARY_SCOPE_1_HEX = '98cbefa696ff25f020c5ec40422d991afbd7e943f6aa39335afde71d11dc5ce0';
const CANARY_DIGEST_1_HEX = '2c848a4c9e3e6e8a7d59383b17041d5f69c733eb5e0bd44cfe551044043cb1fa';

const DUMMY_SOURCE = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 0));

async function rpcCall(method, params) {
  const res = await fetch(RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) {
    throw new Error(`RPC ${method} error: ${JSON.stringify(json.error)}`);
  }
  return json.result;
}

function bytes32(hex) {
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== 32) throw new Error(`Expected 32 bytes, got ${buf.length}`);
  return xdr.ScVal.scvBytes(buf);
}

function optBytes32(hexOrNull) {
  if (!hexOrNull) return xdr.ScVal.scvVoid();
  return bytes32(hexOrNull);
}

function addrVal(addr) {
  return Address.fromString(addr).toScVal();
}

function u32Val(n) {
  return xdr.ScVal.scvU32(n);
}

function u64Val(n) {
  return nativeToScVal(BigInt(n), { type: 'u64' });
}

function buildAuthEntry({ address, signerKeypair, contractId, fnName, args, expirationLedger }) {
  const nonce = xdr.Int64.fromString(
    BigInt.asUintN(62, randomBytes(8).readBigUInt64BE()).toString()
  );
  const invocation = new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: Address.fromString(contractId).toScAddress(),
        functionName: fnName,
        args,
      })
    ),
    subInvocations: [],
  });
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(PASSPHRASE)),
      nonce,
      signatureExpirationLedger: expirationLedger,
      invocation,
    })
  );
  const payloadDigest = createHash('sha256').update(preimage.toXDR()).digest();
  const sig = Buffer.from(signerKeypair.sign(payloadDigest));
  const credentialsSignature = xdr.ScVal.scvVec([
    xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('public_key'),
        val: xdr.ScVal.scvBytes(signerKeypair.rawPublicKey()),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('signature'),
        val: xdr.ScVal.scvBytes(sig),
      }),
    ]),
  ]);
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: Address.fromString(address).toScAddress(),
        nonce,
        signatureExpirationLedger: expirationLedger,
        signature: credentialsSignature,
      })
    ),
    rootInvocation: invocation,
  });
}

async function simulateEnforcing({ id, category, fnName, args, auth = [], expected }) {
  const tx = new TransactionBuilder(new Account(DUMMY_SOURCE, '0'), {
    fee: '100000',
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: CANARY_CONTRACT_ID,
        function: fnName,
        args,
        auth,
      })
    )
    .setTimeout(60)
    .build();

  const sim = await rpcCall('simulateTransaction', {
    transaction: tx.toXDR(),
    authMode: 'enforce',
  });

  if (sim.error) {
    const contractErrMatch = /Error\(Contract,\s*#(\d+)\)/.exec(sim.error);
    const authErrMatch = /Error\(Auth,|auth|signature|Authorization/i.exec(sim.error);
    const stage = contractErrMatch ? 'contract' : authErrMatch ? 'auth' : 'host';
    const contractErrorCode = contractErrMatch ? Number(contractErrMatch[1]) : null;
    const passed =
      expected.outcome === 'rejection' &&
      (!expected.stage || expected.stage === stage) &&
      (expected.contractErrorCode === undefined ||
        expected.contractErrorCode === contractErrorCode);
    return {
      id,
      category,
      function: fnName,
      authMode: 'enforce',
      observed: {
        outcome: 'rejection',
        stage,
        contractErrorCode,
        error: sim.error,
        latestLedger: sim.latestLedger,
      },
      expected,
      passed,
    };
  }

  let decoded = null;
  if (sim.results?.[0]?.xdr) {
    const rawVal = scValToNative(xdr.ScVal.fromXDR(sim.results[0].xdr, 'base64'));
    decoded = JSON.parse(
      JSON.stringify(rawVal, (_k, v) => {
        if (typeof v === 'bigint') return v.toString();
        if (Buffer.isBuffer(v) || v instanceof Uint8Array) return Buffer.from(v).toString('hex');
        if (v && v.type === 'Buffer' && Array.isArray(v.data)) {
          return Buffer.from(v.data).toString('hex');
        }
        return v;
      })
    );
  }
  const passed =
    expected.outcome === 'success' &&
    (expected.equals === undefined || JSON.stringify(decoded) === JSON.stringify(expected.equals));
  return {
    id,
    category,
    function: fnName,
    authMode: 'enforce',
    observed: {
      outcome: 'success',
      returnValue: decoded,
      latestLedger: sim.latestLedger,
    },
    expected,
    passed,
  };
}

async function main() {
  const outArgIdx = process.argv.indexOf('--out');
  const outPath = outArgIdx >= 0 && process.argv[outArgIdx + 1]
    ? path.resolve(process.argv[outArgIdx + 1])
    : DEFAULT_OUT;
  mkdirSync(path.dirname(outPath), { recursive: true });

  const latest = await rpcCall('getLatestLedger', {});
  const expLedger = latest.sequence + 100;

  // Ephemeral in-memory rogue keypair (secret NEVER logged or persisted)
  const rogue = Keypair.random();
  const roguePub = rogue.publicKey();

  const token1Read = await simulateEnforcing({
    id: 'ctrl-01-read-canary-token-1',
    category: 'public_read_control',
    fnName: 'get_credential_by_token_id',
    args: [u64Val(1)],
    expected: { outcome: 'success' },
  });
  if (!token1Read.passed || !token1Read.observed.returnValue) {
    throw new Error(`Failed to read canary token_id=1: ${JSON.stringify(token1Read)}`);
  }
  const rec1 = token1Read.observed.returnValue;
  const canaryIssuerIdHex = rec1.issuer_id;
  const canarySubjectIdHex = rec1.subject_id;
  const canaryEventIdHex = rec1.event_id;
  const freshCredIdHex = 'aa'.repeat(32);
  const freshScopeIdHex = 'bb'.repeat(32);
  const tamperedDigestHex = 'ff'.repeat(32);
  const reasonHashHex = 'cc'.repeat(32);

  const cases = [
    token1Read,
    await simulateEnforcing({
      id: 'ctrl-02-verify-credential-valid',
      category: 'v2_verification',
      fnName: 'verify_credential',
      args: [bytes32(CANARY_CRED_1_ID_HEX), bytes32(CANARY_DIGEST_1_HEX), u32Val(2)],
      expected: { outcome: 'success', equals: true },
    }),
    await simulateEnforcing({
      id: 'ctrl-03-verify-credential-tampered-digest',
      category: 'v2_verification',
      fnName: 'verify_credential',
      args: [bytes32(CANARY_CRED_1_ID_HEX), bytes32(tamperedDigestHex), u32Val(2)],
      expected: { outcome: 'success', equals: false },
    }),
    await simulateEnforcing({
      id: 'ctrl-04-verify-credential-wrong-schema',
      category: 'v2_verification',
      fnName: 'verify_credential',
      args: [bytes32(CANARY_CRED_1_ID_HEX), bytes32(CANARY_DIGEST_1_HEX), u32Val(1)],
      expected: { outcome: 'success', equals: false },
    }),
    await simulateEnforcing({
      id: 'ctrl-05-get-v2-scope',
      category: 'v2_issuance',
      fnName: 'get_v2_scope',
      args: [bytes32(CANARY_CRED_1_ID_HEX)],
      expected: { outcome: 'success', equals: CANARY_SCOPE_1_HEX },
    }),
    await simulateEnforcing({
      id: 'ctrl-06-is-issuer-operator-linked-true',
      category: 'issuer_scope',
      fnName: 'is_issuer_operator',
      args: [bytes32(canaryIssuerIdHex), addrVal(CANARY_OPERATOR)],
      expected: { outcome: 'success', equals: true },
    }),
    await simulateEnforcing({
      id: 'ctrl-07-is-issuer-operator-rogue-false',
      category: 'issuer_scope',
      fnName: 'is_issuer_operator',
      args: [bytes32(canaryIssuerIdHex), addrVal(roguePub)],
      expected: { outcome: 'success', equals: false },
    }),
    await simulateEnforcing({
      id: 'auth-01-link-issuer-operator-missing-auth',
      category: 'issuer_scope_auth',
      fnName: 'link_issuer_operator',
      args: [bytes32(canaryIssuerIdHex), addrVal(roguePub)],
      auth: [],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-02-link-issuer-operator-rogue-signed',
      category: 'issuer_scope_auth',
      fnName: 'link_issuer_operator',
      args: [bytes32(canaryIssuerIdHex), addrVal(roguePub)],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'link_issuer_operator',
          args: [bytes32(canaryIssuerIdHex), addrVal(roguePub)],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-03-unlink-issuer-operator-missing-auth',
      category: 'issuer_scope_auth',
      fnName: 'unlink_issuer_operator',
      args: [bytes32(canaryIssuerIdHex), addrVal(CANARY_OPERATOR)],
      auth: [],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-04-unlink-issuer-operator-rogue-signed',
      category: 'issuer_scope_auth',
      fnName: 'unlink_issuer_operator',
      args: [bytes32(canaryIssuerIdHex), addrVal(CANARY_OPERATOR)],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'unlink_issuer_operator',
          args: [bytes32(canaryIssuerIdHex), addrVal(CANARY_OPERATOR)],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-05-grant-issuer-rogue-signed',
      category: 'admin_auth',
      fnName: 'grant_issuer',
      args: [addrVal(roguePub), addrVal(roguePub)],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'grant_issuer',
          args: [addrVal(roguePub), addrVal(roguePub)],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-06-grant-revoker-rogue-signed',
      category: 'admin_auth',
      fnName: 'grant_revoker',
      args: [addrVal(roguePub), addrVal(roguePub)],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'grant_revoker',
          args: [addrVal(roguePub), addrVal(roguePub)],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-07-allow-hash-schema-missing-auth',
      category: 'admin_auth',
      fnName: 'allow_hash_schema',
      args: [u32Val(99)],
      auth: [],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-08-transfer-admin-rogue-signed',
      category: 'admin_auth',
      fnName: 'transfer_admin',
      args: [addrVal(roguePub), u32Val(expLedger + 500)],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'transfer_admin',
          args: [addrVal(roguePub), u32Val(expLedger + 500)],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'auth-09-accept-admin-transfer-no-pending',
      category: 'admin_auth',
      fnName: 'accept_admin_transfer',
      args: [],
      auth: [],
      expected: { outcome: 'rejection', stage: 'contract', contractErrorCode: 2200 },
    }),
    await simulateEnforcing({
      id: 'v2-01-issue-v2-linked-operator-missing-auth',
      category: 'v2_issuance_auth',
      fnName: 'issue_credential_v2',
      args: [
        addrVal(CANARY_OPERATOR),
        bytes32(freshCredIdHex),
        bytes32(canaryIssuerIdHex),
        bytes32(canarySubjectIdHex),
        bytes32(canaryEventIdHex),
        u32Val(101),
        bytes32(freshScopeIdHex),
        bytes32(CANARY_DIGEST_1_HEX),
      ],
      auth: [],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'v2-02-issue-v2-linked-operator-forged-sig',
      category: 'v2_issuance_auth',
      fnName: 'issue_credential_v2',
      args: [
        addrVal(CANARY_OPERATOR),
        bytes32(freshCredIdHex),
        bytes32(canaryIssuerIdHex),
        bytes32(canarySubjectIdHex),
        bytes32(canaryEventIdHex),
        u32Val(101),
        bytes32(freshScopeIdHex),
        bytes32(CANARY_DIGEST_1_HEX),
      ],
      auth: [
        buildAuthEntry({
          address: CANARY_OPERATOR,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'issue_credential_v2',
          args: [
            addrVal(CANARY_OPERATOR),
            bytes32(freshCredIdHex),
            bytes32(canaryIssuerIdHex),
            bytes32(canarySubjectIdHex),
            bytes32(canaryEventIdHex),
            u32Val(101),
            bytes32(freshScopeIdHex),
            bytes32(CANARY_DIGEST_1_HEX),
          ],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'v2-03-issue-v2-rogue-valid-sig-rejected-by-role',
      category: 'v2_issuance_role',
      fnName: 'issue_credential_v2',
      args: [
        addrVal(roguePub),
        bytes32(freshCredIdHex),
        bytes32(canaryIssuerIdHex),
        bytes32(canarySubjectIdHex),
        bytes32(canaryEventIdHex),
        u32Val(101),
        bytes32(freshScopeIdHex),
        bytes32(CANARY_DIGEST_1_HEX),
      ],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'issue_credential_v2',
          args: [
            addrVal(roguePub),
            bytes32(freshCredIdHex),
            bytes32(canaryIssuerIdHex),
            bytes32(canarySubjectIdHex),
            bytes32(canaryEventIdHex),
            u32Val(101),
            bytes32(freshScopeIdHex),
            bytes32(CANARY_DIGEST_1_HEX),
          ],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'contract', contractErrorCode: 1 },
    }),
    await simulateEnforcing({
      id: 'rev-01-revoke-linked-operator-missing-auth',
      category: 'revocation_auth',
      fnName: 'revoke_credential',
      args: [addrVal(CANARY_OPERATOR), bytes32(CANARY_CRED_1_ID_HEX), optBytes32(null)],
      auth: [],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'rev-02-revoke-linked-operator-forged-sig',
      category: 'revocation_auth',
      fnName: 'revoke_credential',
      args: [addrVal(CANARY_OPERATOR), bytes32(CANARY_CRED_1_ID_HEX), optBytes32(reasonHashHex)],
      auth: [
        buildAuthEntry({
          address: CANARY_OPERATOR,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'revoke_credential',
          args: [
            addrVal(CANARY_OPERATOR),
            bytes32(CANARY_CRED_1_ID_HEX),
            optBytes32(reasonHashHex),
          ],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'auth' },
    }),
    await simulateEnforcing({
      id: 'rev-03-revoke-existing-cred-rogue-valid-sig-rejected-by-role',
      category: 'revocation_role',
      fnName: 'revoke_credential',
      args: [addrVal(roguePub), bytes32(CANARY_CRED_1_ID_HEX), optBytes32(reasonHashHex)],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'revoke_credential',
          args: [addrVal(roguePub), bytes32(CANARY_CRED_1_ID_HEX), optBytes32(reasonHashHex)],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'contract', contractErrorCode: 1 },
    }),
    await simulateEnforcing({
      id: 'rev-04-revoke-unknown-cred-rogue-valid-sig-not-found-order',
      category: 'revocation_order',
      fnName: 'revoke_credential',
      args: [addrVal(roguePub), bytes32(freshCredIdHex), optBytes32(null)],
      auth: [
        buildAuthEntry({
          address: roguePub,
          signerKeypair: rogue,
          contractId: CANARY_CONTRACT_ID,
          fnName: 'revoke_credential',
          args: [addrVal(roguePub), bytes32(freshCredIdHex), optBytes32(null)],
          expirationLedger: expLedger,
        }),
      ],
      expected: { outcome: 'rejection', stage: 'contract', contractErrorCode: 4 },
    }),
  ];

  const out = {
    executedAt: new Date().toISOString(),
    rpcUrl: RPC_URL,
    targetContractId: CANARY_CONTRACT_ID,
    targetKind: 'synthetic_v2_canary_isolated',
    operationalContractUntouched: 'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6',
    broadcastTransactions: 0,
    friendbotCalls: 0,
    latestLedgerObserved: latest.sequence,
    ephemeralRoguePublicKey: roguePub,
    totalCases: cases.length,
    passedCases: cases.filter((c) => c.passed).length,
    failedCases: cases.filter((c) => !c.passed).length,
    cases,
  };

  writeFileSync(outPath, `${JSON.stringify(out, null, 2)}\n`);
  console.log(
    JSON.stringify(
      {
        outPath,
        latestLedgerObserved: out.latestLedgerObserved,
        totalCases: out.totalCases,
        passedCases: out.passedCases,
        failedCases: out.failedCases,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
