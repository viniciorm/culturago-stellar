# Guía Ejecutable de Verificación Independiente en Stellar Testnet (V2 y V2.1)

*Programa Instawards Stellar Chile · Cohorte diciembre 2026 · Entregable Week 3 (D3)*

Esta guía permite que cualquier evaluador o tercero reproduzca —desde un entorno limpio, **sin llaves de firma, sin `.env`, sin sesión web y sin acceso a PostgreSQL**— la lectura directa del almacenamiento persistente de Soroban en Stellar Testnet, la comparación byte a byte (`32/32 bytes`) de la huella SHA-256 recalculada con el esquema del proyecto y la verificación del linaje `A1 → B1`.

---

## 1. Contratos e identificadores de referencia

| Registro / Caso | Identificador en Stellar Testnet | Estado esperado en Soroban |
|---|---|---|
| **Contrato Soroban V2.1 (diciembre)** | `CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y` | Activo en Testnet (ledger `6263761`) |
| **Contrato Soroban V2 (noviembre)** | `CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6` | Preservado e intacto |
| **Endpoint Soroban JSON-RPC público** | `https://soroban-testnet.stellar.org` | Solo lectura (`simulateTransaction`) |
| **A2 · Credencial V2.1 activa** | `cg2_z19XOEQQXDwR-SRu` (`token_id = 12`, ledger `6353974`) | Vigencia: **`ACTIVE`** · Huella: **`INTACT` (`32/32 B`)** |
| **A1 · Credencial V2.1 reemplazada** | `cg2_-5piGh6w7-LrIjGr` (`token_id = 11`, ledger `6353973`, reemplazada en ledger `6353975`) | Vigencia: **`REPLACED`** (`get_successor` → `B1`) · Huella: **`INTACT` (`32/32 B`)** |
| **B1 · Sucesora V2.1 revocada** | `cg2_t92YVjjT6w6HK56U` (`token_id = 13`, emitida en ledger `6353975`, revocada en ledger `6353976`) | Vigencia: **`REVOKED`** (`get_predecessor` → `A1`) · Huella: **`INTACT` (`32/32 B`)** |
| **Noviembre V2 (D2, D3, D4)** | `cg2_5bjYVuqiWWw0JEWP`, `cg2_qrxLiD7HACX_RFd7`, `cg2_bcNUtw-vqL9a_htS` | Vigencia: **`ACTIVE`** · Huella: **`INTACT` (`32/32 B`)** |

---

## 2. Reproducción rápida con la CLI de solo lectura (`pnpm verify:stellar`)

### Requisitos mínimos en entorno limpio

- Node.js `>= 22` y `pnpm >= 10`
- **Cero variables de entorno y cero llaves privadas** (la CLI rechaza explícitamente semillas `S...` y usa únicamente la cuenta pública nula de simulación `GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF`).

```bash
git clone https://github.com/viniciorm/culturago-stellar.git
cd culturago-stellar
pnpm install --frozen-lockfile
```

### 2.1 Verificar la suite completa D3 (3 estados V2.1 + 3 credenciales V2 de noviembre)

Contra `https://dev.culturago.cl` y `https://soroban-testnet.stellar.org`:

```bash
pnpm verify:stellar -- --suite d3
```

O **100 % independiente del servidor web DEV**, leyendo los payloads canónicos versionados en el repositorio y consultando únicamente el RPC público de Stellar Testnet:

```bash
pnpm verify:stellar -- --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --suite d3
```

**Resultado esperado (`exit code 0`):**

```text
=== D2/D3 Caso Activa (A2 · V2.1) [OK] ===
Credencial:          cg2_z19XOEQQXDwR-SRu (V2.1)
Contrato Soroban:    CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y
credential_id (32B): edce1e3e0a7b096ddb1ed43c33107fb064aa89b444aa92005affe2cba2dadbba
Vigencia Stellar:    ACTIVE
Integridad Huella:   INTACT
Vigente actualmente: SÍ (Activa + Huella íntegra)
Digest recalculado:  5efb878d7328ee4165586ec40e9cab50ed7153b6d55052a04805f849e3182943
Digest en Soroban:   5efb878d7328ee4165586ec40e9cab50ed7153b6d55052a04805f849e3182943
Coincidencia 32/32B: EXACTA (32/32 bytes)
Emisión on-chain:    token_id=12 · ledger=6353974

=== D2/D3 Caso Reemplazada con Sucesora Revocada (A1 -> B1 · V2.1) [OK] ===
Credencial:          cg2_-5piGh6w7-LrIjGr (V2.1)
Contrato Soroban:    CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y
credential_id (32B): 7a72736cb572c484d5ffb13e845d3e967603fef8a41058edb04407d8bcb18881
Vigencia Stellar:    REPLACED
Integridad Huella:   INTACT
Vigente actualmente: NO
Digest recalculado:  d5f56f298bfeb948cdf25288698f890a74c9b3f33d378e2c975cf9dcaab3b18b
Digest en Soroban:   d5f56f298bfeb948cdf25288698f890a74c9b3f33d378e2c975cf9dcaab3b18b
Coincidencia 32/32B: EXACTA (32/32 bytes)
Emisión on-chain:    token_id=11 · ledger=6353973
--- Vínculo de reemplazo A1 -> B1 (lectura propia en Soroban) ---
  Sucesora:            cg2_t92YVjjT6w6HK56U (7d6a4a4e9eb859e9ae5c8c86a3e6d8422cbacb67304f6d1411caac013726fb92)
  Vínculo directo:     get_successor(original) == id(sucesora) -> CONFIRMADO (32/32 B)
  Vínculo inverso:     get_predecessor(sucesora) == id(original) -> CONFIRMADO (32/32 B)
  Estado de sucesora:  REVOKED (revocada en ledger 6353976)
  Integridad sucesora: INTACT (32/32 bytes)
  Digest sucesora:     e0ade9da1b07ba2d775b31d41070237daebff644a323f7901b6b74499edbc949
  Soroban sucesora:    e0ade9da1b07ba2d775b31d41070237daebff644a323f7901b6b74499edbc949

=== D2/D3 Caso Revocada con Huella Íntegra (B1 · V2.1) [OK] ===
Credencial:          cg2_t92YVjjT6w6HK56U (V2.1)
Contrato Soroban:    CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y
credential_id (32B): 7d6a4a4e9eb859e9ae5c8c86a3e6d8422cbacb67304f6d1411caac013726fb92
Vigencia Stellar:    REVOKED
Integridad Huella:   INTACT
Vigente actualmente: NO
Digest recalculado:  e0ade9da1b07ba2d775b31d41070237daebff644a323f7901b6b74499edbc949
Digest en Soroban:   e0ade9da1b07ba2d775b31d41070237daebff644a323f7901b6b74499edbc949
Coincidencia 32/32B: EXACTA (32/32 bytes)
Emisión on-chain:    token_id=13 · ledger=6353975
Revocación on-chain: revoked=true · ledger=6353976 · reason_hash=ba21f45c3bbf06a97fa80ed528f0eb4c2b35292dc696caccbfc2400676865252
get_predecessor:     7a72736cb572c484d5ffb13e845d3e967603fef8a41058edb04407d8bcb18881

Resumen suite D3: 6/6 verificaciones independientes concordantes.
```

### 2.2 Consultas individuales por código o URL real de QR

```bash
# 1. QR original A1 (Reemplazada -> sigue automáticamente get_successor hacia B1 y confirma B1 Revocada)
pnpm verify:stellar -- https://dev.culturago.cl/credentials/cg2_-5piGh6w7-LrIjGr --successor-public-id cg2_t92YVjjT6w6HK56U

# 2. Sucesora B1 (Revocada en ledger 6353976, conservando huella íntegra 32/32 B)
pnpm verify:stellar -- cg2_t92YVjjT6w6HK56U

# 3. Credencial activa A2 (Activa en ledger 6353974 + huella íntegra 32/32 B)
pnpm verify:stellar -- cg2_z19XOEQQXDwR-SRu

# 4. Salida estructurada JSON para auditoría automatizada
pnpm verify:stellar -- cg2_-5piGh6w7-LrIjGr --successor-public-id cg2_t92YVjjT6w6HK56U --json
```

### 2.3 Reproducir aviso de Stellar RPC no disponible (total y parcial)

```bash
# Fallo total de consulta a Stellar RPC -> reporta UNAVAILABLE (exit code 2)
pnpm verify:stellar -- cg2_z19XOEQQXDwR-SRu --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --rpc-url http://127.0.0.1:1

# Fallo parcial: lee A1 en Stellar Testnet (confirma REPLACED y vínculo hacia B1),
# pero simula indisponibilidad al leer el registro de B1 -> conserva reemplazo confirmado y marca sucesora UNAVAILABLE
pnpm verify:stellar -- cg2_-5piGh6w7-LrIjGr --payload-file docs/evidence/2026-12/v21-d3-canonical-payloads.json --successor-rpc-url http://127.0.0.1:1
```

---

## 3. Esquema criptográfico del proyecto y recálculo directo sin SDK

CulturaGO deriva tanto el identificador en contrato (`credential_id`) como la huella del contenido (`metadata_hash`) con separación explícita de dominio en UTF-8:

1. **Identificador de registro en Soroban (`BytesN<32>`):**
   $$\text{credential\_id} = \text{SHA-256}(\text{"culturago.credential.v2.id\textbackslash 0"} \parallel \text{public\_id})$$
   - `A1` (`cg2_-5piGh6w7-LrIjGr`) $\rightarrow$ `7a72736cb572c484d5ffb13e845d3e967603fef8a41058edb04407d8bcb18881`
   - `B1` (`cg2_t92YVjjT6w6HK56U`) $\rightarrow$ `7d6a4a4e9eb859e9ae5c8c86a3e6d8422cbacb67304f6d1411caac013726fb92`
   - `A2` (`cg2_z19XOEQQXDwR-SRu`) $\rightarrow$ `edce1e3e0a7b096ddb1ed43c33107fb064aa89b444aa92005affe2cba2dadbba`

2. **Huella canónica del contenido (`metadata_hash`, `hash_schema = 2`):**
   $$\text{metadata\_hash} = \text{SHA-256}(\text{"CULTURAGO\textbackslash 0culturago.credential.v2\textbackslash 0"} \parallel \text{RFC8785\_JCS}(\text{canonicalPayload}))$$
   - `A1` $\rightarrow$ `d5f56f298bfeb948cdf25288698f890a74c9b3f33d378e2c975cf9dcaab3b18b`
   - `B1` $\rightarrow$ `e0ade9da1b07ba2d775b31d41070237daebff644a323f7901b6b74499edbc949`
   - `A2` $\rightarrow$ `5efb878d7328ee4165586ec40e9cab50ed7153b6d55052a04805f849e3182943`

Comando ejecutable usando exclusivamente `node:crypto` y `node:fs` (cero paquetes externos):

```bash
node -e '
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const jcs = (v) => v === null || typeof v !== "object"
  ? JSON.stringify(v)
  : Array.isArray(v)
    ? "[" + v.map(jcs).join(",") + "]"
    : "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + jcs(v[k])).join(",") + "}";
const bundle = JSON.parse(readFileSync("docs/evidence/2026-12/v21-d3-canonical-payloads.json", "utf8")).credentials;
for (const [pubId, item] of Object.entries(bundle)) {
  const credId = createHash("sha256").update("culturago.credential.v2.id\0" + pubId, "utf8").digest("hex");
  const digest = createHash("sha256").update("CULTURAGO\0culturago.credential.v2\0" + jcs(item.canonicalPayload), "utf8").digest("hex");
  console.log({ pubId, credId, digest, matchesExpected: digest === item.expectedDigestHex });
}
'
```

---

## 4. Lectura directa con Stellar CLI (`stellar contract invoke`, solo lectura, sin llaves privadas)

Si se dispone de `stellar-cli` (`>= 22`), es posible invocar las funciones de lectura del contrato V2.1 usando la dirección pública nula de simulación (`GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF`) sin configurar ninguna identidad ni semilla secreta:

```bash
# 1. Leer A1 (cg2_-5piGh6w7-LrIjGr): devuelve CredentialRecord con metadata_hash = d5f56f29... y revoked = false
stellar contract invoke \
  --id CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase "Test SDF Network ; September 2015" \
  --source-account GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF \
  --send=no \
  -- get_credential \
  --credential_id 7a72736cb572c484d5ffb13e845d3e967603fef8a41058edb04407d8bcb18881

# 2. Verificar vínculo A1 -> B1 en Soroban: devuelve "7d6a4a4e9eb859e9ae5c8c86a3e6d8422cbacb67304f6d1411caac013726fb92" (id de B1)
stellar contract invoke \
  --id CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase "Test SDF Network ; September 2015" \
  --source-account GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF \
  --send=no \
  -- get_successor \
  --credential_id 7a72736cb572c484d5ffb13e845d3e967603fef8a41058edb04407d8bcb18881

# 3. Leer B1 (cg2_t92YVjjT6w6HK56U): devuelve revoked = true, revoked_ledger = 6353976 y metadata_hash = e0ade9da...
stellar contract invoke \
  --id CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase "Test SDF Network ; September 2015" \
  --source-account GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF \
  --send=no \
  -- get_credential \
  --credential_id 7d6a4a4e9eb859e9ae5c8c86a3e6d8422cbacb67304f6d1411caac013726fb92

# 4. Leer A2 (cg2_z19XOEQQXDwR-SRu) y confirmar vigencia activa en contrato: devuelve true
stellar contract invoke \
  --id CCHDHMNFK6QORG4IQHTH37ETGHZKHIXTXHCRYLKP7JXQVMQ5U67PNF6Y \
  --rpc-url https://soroban-testnet.stellar.org \
  --network-passphrase "Test SDF Network ; September 2015" \
  --source-account GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF \
  --send=no \
  -- verify_credential \
  --credential_id edce1e3e0a7b096ddb1ed43c33107fb064aa89b444aa92005affe2cba2dadbba \
  --metadata_hash 5efb878d7328ee4165586ec40e9cab50ed7153b6d55052a04805f849e3182943 \
  --hash_schema 2
```
