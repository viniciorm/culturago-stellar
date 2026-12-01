import { describe, expect, it, vi } from 'vitest';
import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import { SdkSorobanTransport } from '@/infrastructure/stellar/SdkSorobanTransport';
import type { StellarNetworkConfig } from '@/infrastructure/stellar/networkConfig';
import type { ContractCallSpec } from '@/ports/SorobanTransport';
import { isDomainError } from '@/domain/errors';

const networkPassphrase = 'Test SDF Network ; September 2015';
const INCLUSION_FEE = Number(BASE_FEE);

function makeActor() {
  return Keypair.random();
}

function makeContractId() {
  return StrKey.encodeContract(Buffer.alloc(32, 0x42));
}

function fakeServer(resourceFee: number, actor: Keypair) {
  const server = new rpc.Server('http://localhost:8000/rpc', {
    allowHttp: true,
  });

  const sorobanData = new SorobanDataBuilder().setResourceFee(resourceFee).build();

  const success: any = {
    _parsed: true,
    id: '1',
    latestLedger: 1000,
    transactionData: new SorobanDataBuilder(sorobanData),
    minResourceFee: String(resourceFee),
    result: {
      auth: [],
      retval: xdr.ScVal.scvVoid(),
    },
    events: [],
  };

  server.getAccount = vi.fn(async () => new Account(actor.publicKey(), '1'));
  server.simulateTransaction = vi.fn(async () => success);
  return { server, success };
}

function makeTransport(
  server: rpc.Server,
  maxFeeStrokes: number
): SdkSorobanTransport {
  const config: StellarNetworkConfig = {
    environment: 'testnet',
    networkPassphrase,
    rpcUrl: 'http://localhost:8000/rpc',
    entityRegistryContractId: makeContractId(),
    credentialRegistryContractId: makeContractId(),
    explorerBase: null,
    smartWalletWasmAllowlist: [],
    feePayerAddress: null,
    feePayerSecret: null,
    maxFeeStrokes,
    relayerDailyBudget: 500,
  };
  const transport = new SdkSorobanTransport(config);
  (transport as any).server = server;
  return transport;
}

function makeSpec(actor: Keypair): ContractCallSpec {
  return {
    contractId: makeContractId(),
    method: 'get_credential',
    args: [{ kind: 'bytes32' as const, hex: 'a1'.repeat(32) }],
    actorAddress: actor.publicKey(),
  };
}

function feeOf(preparedXdr: string): number {
  const tx = TransactionBuilder.fromXDR(preparedXdr, networkPassphrase);
  if (!(tx instanceof Transaction)) {
    throw new Error('expected a Transaction');
  }
  return Number(tx.fee);
}

describe('SdkSorobanTransport fee cap', () => {
  it('prepares a transaction whose total fee is inclusion + resource fee', async () => {
    const actor = makeActor();
    const { server } = fakeServer(500, actor);
    const transport = makeTransport(server, 1_000);

    const outcome = await transport.simulate(makeSpec(actor));

    expect(outcome.contractError).toBeNull();
    expect(outcome.preparedXdr).not.toBe('');
    expect(feeOf(outcome.preparedXdr)).toBe(INCLUSION_FEE + 500);
  });

  it('rejects the prepared transaction when total fee exceeds the configured cap', async () => {
    const actor = makeActor();
    const { server } = fakeServer(500, actor);
    const transport = makeTransport(server, 500); // cap is too low (needs BASE_FEE + 500)

    await expect(transport.simulate(makeSpec(actor))).rejects.toSatisfy(
      (e: unknown) => isDomainError(e, 'INVALID_INPUT')
    );
  });

  it('enforces the cap in enforcing assemble mode as well', async () => {
    const actor = makeActor();
    const { server } = fakeServer(500, actor);
    const transport = makeTransport(server, 500);

    // Build and sign a transaction with the minimum inclusion fee, matching
    // what a correct client would produce.
    const unsigned = new TransactionBuilder(
      new Account(actor.publicKey(), '1'),
      { fee: String(INCLUSION_FEE), networkPassphrase }
    )
      .addOperation(
        Operation.invokeHostFunction({
          func: xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.alloc(0)),
          auth: [],
        })
      )
      .setTimeout(180)
      .build();

    unsigned.sign(actor);
    const signedXdr = unsigned.toXDR();

    await expect(
      transport.enforcingSimulateAndAssemble(signedXdr)
    ).rejects.toSatisfy((e: unknown) => isDomainError(e, 'INVALID_INPUT'));
  });

  it('performs keyless readback without calling getAccount and returns null only on valid scvVoid absence', async () => {
    const actor = makeActor();
    const { server } = fakeServer(500, actor);
    const transport = makeTransport(server, 10_000);

    const absent = await transport.readback({
      contractId: makeContractId(),
      method: 'get_credential',
      args: [{ kind: 'bytes32', hex: 'b2'.repeat(32) }],
      actorAddress: 'cg2_no_onchain_account_needed',
    });

    expect(absent).toBeNull();
    expect(server.getAccount).not.toHaveBeenCalled();
    expect(server.simulateTransaction).toHaveBeenCalledTimes(1);
  });

  it('distinguishes simulation errors, restore requirements, network failures, and missing retvals from valid absence in readback', async () => {
    const actor = makeActor();
    const { server } = fakeServer(500, actor);
    const transport = makeTransport(server, 10_000);
    const spec = makeSpec(actor);

    // 1. Simulation error -> STELLAR_UNAVAILABLE (not null)
    server.simulateTransaction = vi.fn(async () => ({
      _parsed: true,
      id: '2',
      latestLedger: 1001,
      error: 'HostError: Error(Storage, MissingValue)',
      events: [],
    })) as any;
    await expect(transport.readback(spec)).rejects.toSatisfy((e: unknown) =>
      isDomainError(e, 'STELLAR_UNAVAILABLE')
    );

    // 2. Restore required -> STELLAR_UNAVAILABLE (not null)
    const sorobanData = new SorobanDataBuilder().setResourceFee(500).build();
    server.simulateTransaction = vi.fn(async () => ({
      _parsed: true,
      id: '3',
      latestLedger: 1002,
      transactionData: new SorobanDataBuilder(sorobanData),
      minResourceFee: '500',
      result: { auth: [], retval: xdr.ScVal.scvVoid() },
      restorePreamble: {
        minResourceFee: '1000',
        transactionData: new SorobanDataBuilder(sorobanData),
      },
      events: [],
    })) as any;
    await expect(transport.readback(spec)).rejects.toSatisfy((e: unknown) =>
      isDomainError(e, 'STELLAR_UNAVAILABLE')
    );

    // 3. Network failure -> STELLAR_UNAVAILABLE
    server.simulateTransaction = vi.fn(async () => {
      throw new Error('fetch failed: ECONNREFUSED');
    }) as any;
    await expect(transport.readback(spec)).rejects.toSatisfy((e: unknown) =>
      isDomainError(e, 'STELLAR_UNAVAILABLE')
    );

    // 4. Malformed simulation response missing retval -> INVALID_CHAIN_RESPONSE
    server.simulateTransaction = vi.fn(async () => ({
      _parsed: true,
      id: '4',
      latestLedger: 1003,
      transactionData: new SorobanDataBuilder(sorobanData),
      minResourceFee: '500',
      events: [],
    })) as any;
    await expect(transport.readback(spec)).rejects.toSatisfy((e: unknown) =>
      isDomainError(e, 'INVALID_CHAIN_RESPONSE')
    );
  });

  it('distinguishes a Protocol 23+ archived persistent entry (archivedSorobanEntries without restorePreamble) from a truly absent record in readback()', async () => {
    const actor = makeActor();
    const contractId = makeContractId();
    const server = new rpc.Server('http://localhost:8000/rpc', {
      allowHttp: true,
    });
    const transport = makeTransport(server, 100_000);
    const spec: ContractCallSpec = {
      contractId,
      method: 'get_credential',
      args: [{ kind: 'bytes32', hex: 'aa'.repeat(32) }],
      actorAddress: actor.publicKey(),
    };

    const makeContractDataKey = (symbolName: string) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: new Contract(contractId).address().toScAddress(),
          key: xdr.ScVal.scvSymbol(symbolName),
          durability: xdr.ContractDataDurability.persistent(),
        })
      );

    // 1. Absent record: Option::None -> scvVoid, ext=0, no restorePreamble
    const absentTxData = new xdr.SorobanTransactionData({
      resources: new xdr.SorobanResources({
        footprint: new xdr.LedgerFootprint({
          readOnly: [makeContractDataKey('absent_cred')],
          readWrite: [],
        }),
        instructions: 50_000,
        diskReadBytes: 256,
        writeBytes: 0,
      }),
      ext: new xdr.SorobanTransactionDataExt(0),
      resourceFee: new xdr.Int64(300),
    });
    const rawAbsentRpc = {
      id: 'sim-absent',
      latestLedger: 6006000,
      transactionData: absentTxData.toXDR('base64'),
      minResourceFee: '300',
      results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXDR('base64') }],
      events: [],
    };

    // 2. Archived persistent entry under Protocol 23+ (CAP-66):
    // RPC hydrates the archived record in simulation, omits restorePreamble, and marks
    // archivedSorobanEntries=[0] inside SorobanTransactionData.ext (v=1).
    const archivedKey = makeContractDataKey('archived_cred');
    const archivedTxData = new xdr.SorobanTransactionData({
      resources: new xdr.SorobanResources({
        footprint: new xdr.LedgerFootprint({
          readOnly: [],
          readWrite: [archivedKey],
        }),
        instructions: 80_000,
        diskReadBytes: 512,
        writeBytes: 512,
      }),
      ext: new xdr.SorobanTransactionDataExt(
        1,
        new xdr.SorobanResourcesExtV0({ archivedSorobanEntries: [0] })
      ),
      resourceFee: new xdr.Int64(1800),
    });
    const recordScVal = xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('credential_id'),
        val: xdr.ScVal.scvBytes(Buffer.alloc(32, 0xaa)),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('credential_type'),
        val: nativeToScVal(101, { type: 'u32' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('hash_schema'),
        val: nativeToScVal(2, { type: 'u32' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('issued_ledger'),
        val: nativeToScVal(5887587, { type: 'u32' }),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('metadata_hash'),
        val: xdr.ScVal.scvBytes(Buffer.alloc(32, 0xbb)),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('revoked'),
        val: xdr.ScVal.scvBool(false),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('token_id'),
        val: nativeToScVal(BigInt(1), { type: 'u64' }),
      }),
    ]);
    const rawArchivedP23Rpc = {
      id: 'sim-archived-p23',
      latestLedger: 6006000,
      transactionData: archivedTxData.toXDR('base64'),
      minResourceFee: '1800',
      results: [{ auth: [], xdr: recordScVal.toXDR('base64') }],
      events: [],
    };

    // Exercise the real SDK simulateTransaction -> parseRawSimulation pipeline
    (server as unknown as { _simulateTransaction: ReturnType<typeof vi.fn> })._simulateTransaction =
      vi
        .fn()
        .mockResolvedValueOnce(rawArchivedP23Rpc)
        .mockResolvedValueOnce(rawAbsentRpc)
        .mockResolvedValueOnce(rawArchivedP23Rpc);

    const dummyTx = new TransactionBuilder(new Account(actor.publicKey(), '1'), {
      fee: String(INCLUSION_FEE),
      networkPassphrase,
    })
      .addOperation(Operation.restoreFootprint({}))
      .setTimeout(60)
      .build();
    const sdkParsedArchived = await server.simulateTransaction(dummyTx);
    expect(rpc.Api.isSimulationSuccess(sdkParsedArchived)).toBe(true);
    expect(rpc.Api.isSimulationRestore(sdkParsedArchived)).toBe(false);
    if (rpc.Api.isSimulationSuccess(sdkParsedArchived)) {
      const builtData = sdkParsedArchived.transactionData.build();
      expect(builtData.ext().switch()).toBe(1);
      expect(builtData.ext().resourceExt().archivedSorobanEntries()).toEqual([0]);
    }

    const absentResult = await transport.readback(spec);
    const archivedResult = (await transport.readback(spec)) as Record<string, unknown> | null;

    expect(absentResult).toBeNull();
    expect(archivedResult).not.toBeNull();
    expect(String(archivedResult?.token_id)).toBe('1');
    expect(archivedResult?.issued_ledger).toBe(5887587);
  });

  it('inspects buildRestoreXdr() XDR with distinct invocation vs restorePreamble data without transmitting a transaction', async () => {
    const actor = makeActor();
    const contractId = makeContractId();
    const server = new rpc.Server('http://localhost:8000/rpc', {
      allowHttp: true,
    });
    const sendSpy = vi.spyOn(server, 'sendTransaction');
    const transport = makeTransport(server, 100_000);

    const makeContractDataKey = (symbolName: string) =>
      xdr.LedgerKey.contractData(
        new xdr.LedgerKeyContractData({
          contract: new Contract(contractId).address().toScAddress(),
          key: xdr.ScVal.scvSymbol(symbolName),
          durability: xdr.ContractDataDurability.persistent(),
        })
      );

    const invReadOnlyKey = makeContractDataKey('instance_ro');
    const invReadWriteKey = makeContractDataKey('invocation_rw');
    const restoreArchivedKey = makeContractDataKey('archived_target_rw');

    const invocationTxData = new SorobanDataBuilder()
      .setFootprint([invReadOnlyKey], [invReadWriteKey])
      .setResources(150_000, 1024, 512)
      .setResourceFee(500)
      .build();

    const restorePreambleTxData = new SorobanDataBuilder()
      .setFootprint([], [restoreArchivedKey])
      .setResources(0, 2048, 2048)
      .setResourceFee(2750)
      .build();

    const rawRestoreSim = {
      id: 'sim-restore-preamble',
      latestLedger: 6006001,
      transactionData: invocationTxData.toXDR('base64'),
      minResourceFee: '500',
      results: [{ auth: [], xdr: xdr.ScVal.scvU64(xdr.Uint64.fromString('1')).toXDR('base64') }],
      restorePreamble: {
        minResourceFee: '2750',
        transactionData: restorePreambleTxData.toXDR('base64'),
      },
      events: [],
    };

    server.getAccount = vi.fn(async () => new Account(actor.publicKey(), '99'));
    (server as unknown as { _simulateTransaction: ReturnType<typeof vi.fn> })._simulateTransaction =
      vi.fn(async () => rawRestoreSim);

    const outcome = await transport.simulate({
      contractId,
      method: 'issue_credential_v2',
      args: [{ kind: 'bytes32', hex: 'cc'.repeat(32) }],
      actorAddress: actor.publicKey(),
    });

    expect(sendSpy).not.toHaveBeenCalled();
    expect(outcome.needsRestore).toBe(true);
    expect(outcome.contractError).toBeNull();

    const restoredTx = TransactionBuilder.fromXDR(
      outcome.preparedXdr,
      networkPassphrase
    ) as Transaction;
    const sorobanData = restoredTx.toEnvelope().v1().tx().ext().value()!;
    const roKeysB64 = sorobanData
      .resources()
      .footprint()
      .readOnly()
      .map((k) => k.toXDR('base64'));
    const rwKeysB64 = sorobanData
      .resources()
      .footprint()
      .readWrite()
      .map((k) => k.toXDR('base64'));

    expect(restoredTx.operations).toHaveLength(1);
    expect(restoredTx.operations[0]?.type).toBe('restoreFootprint');
    expect(roKeysB64).toEqual([]);
    expect(rwKeysB64).toEqual([restoreArchivedKey.toXDR('base64')]);
    expect(sorobanData.resources().instructions()).toBe(0);
    expect(Number(sorobanData.resourceFee().toBigInt())).toBe(2750);
    expect(Number(restoredTx.fee)).toBe(INCLUSION_FEE + 2750);
  });
});
