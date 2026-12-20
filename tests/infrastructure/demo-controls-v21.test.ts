import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import {
  V21_REPLACEMENT_PRESETS,
  V21_REVOCATION_PRESETS,
  computeRevocationReasonDigestV21,
  getReplacementPresetById,
  getRevocationPresetById,
} from '@/domain/credentials/v21Presets';
import {
  getDedicatedDemoTestnetSignerConfig,
  getV21RegistryContractId,
  isDemoOrganizerSessionBootstrapAllowed,
} from '@/infrastructure/credentials/v21/DemoControlsService';

describe('D2 Demo Controls & V2.1 Preset Guardrails (Node runtime)', () => {
  const adminKeypair = Keypair.random();
  const dedicatedSignerKeypair = Keypair.random();

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_CULTURAGO_ENV', 'testnet');
    vi.stubEnv('NEXT_PUBLIC_ENVIRONMENT', 'development');
    vi.stubEnv(
      'NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE',
      'Test SDF Network ; September 2015'
    );
    vi.stubEnv('NEXT_PUBLIC_STELLAR_RPC_URL', 'https://soroban-testnet.stellar.org');
    vi.stubEnv(
      'NEXT_PUBLIC_CREDENTIAL_REGISTRY_CONTRACT_ID',
      'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6'
    );
    vi.stubEnv(
      'NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID',
      'CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y'
    );
    vi.stubEnv('STELLAR_TESTNET_ADMIN_ADDRESS', adminKeypair.publicKey());
    vi.stubEnv(
      'STELLAR_TESTNET_DEMO_SIGNER_SECRET',
      dedicatedSignerKeypair.secret()
    );
    vi.stubEnv(
      'STELLAR_TESTNET_DEMO_SIGNER_ADDRESS',
      dedicatedSignerKeypair.publicKey()
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('validates predefined replacement and revocation presets and rejects free-text/unknown IDs', () => {
    expect(V21_REPLACEMENT_PRESETS.length).toBeGreaterThanOrEqual(3);
    expect(V21_REVOCATION_PRESETS.length).toBeGreaterThanOrEqual(3);

    expect(() => getReplacementPresetById('free-text-not-allowed')).toThrow(
      /Preajuste de reemplazo inválido/
    );
    expect(() => getRevocationPresetById('custom-free-text-reason')).toThrow(
      /Motivo predefinido de revocación inválido/
    );

    const d1 = computeRevocationReasonDigestV21(
      'revocation_attendance_rectification'
    );
    const d2 = computeRevocationReasonDigestV21(
      'revocation_attendance_rectification'
    );
    const dOther = computeRevocationReasonDigestV21(
      'revocation_duplicate_registration'
    );
    expect(d1).toMatch(/^[0-9a-f]{64}$/);
    expect(d1).toBe(d2);
    expect(d1).not.toBe(dOther);
  });

  it('enforces dedicated Testnet signer separation from admin, Testnet-only network, and mutation gate', () => {
    vi.stubEnv('CULTURAGO_ALLOW_TESTNET_MUTATIONS', 'false');
    expect(() => getDedicatedDemoTestnetSignerConfig()).toThrow(
      /CULTURAGO_ALLOW_TESTNET_MUTATIONS=true/
    );

    vi.stubEnv('CULTURAGO_ALLOW_TESTNET_MUTATIONS', 'true');
    const valid = getDedicatedDemoTestnetSignerConfig();
    expect(valid.signerAddress).toBe(dedicatedSignerKeypair.publicKey());

    // Reject if dedicated signer collides with admin address
    vi.stubEnv('STELLAR_TESTNET_ADMIN_ADDRESS', dedicatedSignerKeypair.publicKey());
    expect(() => getDedicatedDemoTestnetSignerConfig()).toThrow(
      /distinta de STELLAR_TESTNET_ADMIN_ADDRESS/
    );

    // Reject on mainnet unconditionally
    vi.stubEnv('NEXT_PUBLIC_CULTURAGO_ENV', 'mainnet');
    vi.stubEnv(
      'NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE',
      'Public Global Stellar Network ; September 2015'
    );
    expect(() => getDedicatedDemoTestnetSignerConfig()).toThrow(/solo está permitido en testnet/);
    expect(isDemoOrganizerSessionBootstrapAllowed()).toBe(false);
  });

  it('enforces distinct V2.1 registry contract ID from preserved November V2 contract', () => {
    expect(getV21RegistryContractId()).toBe(
      'CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y'
    );

    vi.stubEnv(
      'NEXT_PUBLIC_CREDENTIAL_REGISTRY_V21_CONTRACT_ID',
      'CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6'
    );
    expect(() => getV21RegistryContractId()).toThrow(
      /distinto del contrato V2 original de noviembre/
    );
  });
});
