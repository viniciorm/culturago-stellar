# CulturaGO — Pasaportes Culturales Digitales Verificables

[![MIT License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

CulturaGO es una plataforma de reputación cultural para artistas, escuelas, festivales y organizaciones. Permite documentar participaciones culturales mediante credenciales digitales verificables, reunirlas en un pasaporte público y compartirlas mediante QR y certificados PDF. El Festival Nacional Danza del Vientre Chile (FDVC) es un caso de uso inicial, no el límite del producto.

Sitio: [culturago.cl](https://culturago.cl) · [Documentación técnica](docs/) · [CI](https://github.com/viniciorm/culturago-stellar/actions)

## Estado técnico — 4 de diciembre de 2026

Los cuatro hitos técnicos de Instawards de noviembre están documentados en `main`. El MVP integrado se desplegó en DEV con datos sintéticos y anclaje en Stellar Testnet. El [pasaporte de demostración](https://dev.culturago.cl/p/camila-danzante-sintetica) reúne **tres credenciales de prueba verificables sin iniciar sesión**.

| Hito | Resultado | Documentación |
| --- | --- | --- |
| Week 1 / D1 | Emisión V2 autorizada con evidencia de participación, pasaporte público, PDF y QR. El recorrido inicial de emisión se probó localmente con un gateway simulado. | [Changelog](docs/instawards/week-1.md) |
| Week 2 / D2 | Anclaje de la huella canónica en Soroban Testnet, lectura del registro, control del alcance del operador y reconciliación de transacciones sin duplicar la emisión. | [Changelog](docs/instawards/week-2.md) |
| Week 3 / D3 | Verificación pública en DEV que distingue coincidencia, discrepancia e indisponibilidad temporal de la consulta a Stellar. | [Changelog](docs/instawards/week-3.md) |
| Week 4 / D4 | Release integrado en DEV, regresión con PostgreSQL, gateway y contratos, y emisión de la tercera credencial sintética con verificación pública de las tres. Después de la demo, se deshabilitaron las escrituras en Testnet desde DEV. | [Changelog](docs/instawards/week-4.md) |

### Demo y documentación de Instawards

- [Video del recorrido completo](https://drive.google.com/file/d/1olOu-3bEAG2IX-6bRiB-aAMwxdKQqzCA/view) y [publicación de cierre](https://x.com/blakyto/status/2128583868014121080).
- [Devlog del programa](docs/instawards/devlog.md) y [respaldo del cierre en Airtable](docs/instawards/airtable-closeout.md).
- [Matriz de las tres credenciales](docs/evidence/v2-d4-credential-matrix.md), con fichas, transacciones y ledgers de Testnet.
- [Despliegue del contrato V2](docs/evidence/v2-d2-contract-deployment.json), [evidencia del anclaje D2](docs/evidence/v2-d2-anchoring.json) y [procedencia del artefacto](docs/evidence/v2-source-provenance.json).

La autenticación WebAuthn/Passkey protege la sesión web. Las operaciones Soroban se firman con cuentas del proyecto. La verificación pública indica si la huella del contenido de la ficha coincide con el registro consultado. La participación se acredita mediante la declaración del emisor. Los resultados corresponden a un MVP en DEV y Testnet con datos sintéticos. El piloto con una organización cultural queda como siguiente etapa.

### Antecedentes de remediación

- [PR #9](https://github.com/viniciorm/culturago-stellar/pull/9) y [registro de remediación](docs/evidence/review-remediation-2026-11-09.md).
- [Canary V2 previo](docs/evidence/v2-canary.json) y [verificación](docs/evidence/v2-canary-verification.json).

---

## 🏛️ Arquitectura del Sistema

```mermaid
graph TD
    subgraph Cliente / Navegador
        Public[Vistas públicas y credenciales]
        AdminUI[Panel organizador y dashboard]
    end

    subgraph Servidor / VPS
        NextApp[Next.js 16.4.1 Standalone / Node 22 + pnpm 10]
        PostgreSQL[(PostgreSQL)]
        StellarModule[Stellar / Soroban Gateway]
    end

    Public --> NextApp
    AdminUI --> NextApp
    NextApp --> PostgreSQL
    NextApp --> StellarModule
```

### Componentes de la Arquitectura:
1. **Core Web Engine**: Next.js 16.4.1 (App Router) con modo `output: "standalone"`.
2. **Base de Datos**: PostgreSQL con migraciones SQL en `database/migrations/`.
   - **Producción**: conectado vía `DATABASE_URL`.
   - **Desarrollo / Offline**: `InMemoryOperationStore`, `InMemoryIdentityStore` y `InMemoryRateBudgetStore` proveen fallback en memoria; no hay credenciales de demo hardcodeadas.
3. **Capa Blockchain Stellar/Soroban**:
   - `CanonicalHashService` (`src/infrastructure/hashing/`): canonicalización JCS + SHA-256 con separación de dominio.
   - `SorobanStellarGateway` (`src/infrastructure/stellar/`): prepara, firma, envía y reconcilia operaciones on-chain.
   - Gateway Credential V2: registra y consulta el digest canónico en el contrato Soroban, con confirmación y reconciliación.
4. **Contratos Rust**: en `contracts/`; se testean y compilan con `pnpm contracts:test` / `pnpm contracts:build`.

---

## 🚀 Características del MVP
1. **Panel de organización:** Emisión V2 de participación desde `/organizer`, validación del alcance del operador y la evidencia, estado de confirmación y referencias de transacción.
2. **Dashboard de Eventos:** Panel principal en `/dashboard/eventos/[eventId]` para administrar participantes, organizaciones, proveedores, credenciales y verificación QR.
3. **CRUDs de Entidades:** Personas, organizaciones y proveedores técnicos.
4. **Códigos QR Dinámicos:** Pasaportes, perfiles y credenciales públicas.
5. **Credenciales Verificables:** Registros culturales con estado local y resultados de consulta Stellar diferenciados. La existencia en PostgreSQL no acredita un anclaje; un QR o PDF tampoco demuestra confirmación on-chain.
6. **Motor de Datos Dual:** PostgreSQL con `pg` cuando `DATABASE_URL` está configurado; implementaciones en memoria (`InMemory*`) como fallback local para desarrollo y tests.

---

## 🛠️ Tecnologías Utilizadas
* **Core:** Next.js 16.4.1 (App Router)
* **Lenguaje:** TypeScript
* **Estilos (CSS):** Tailwind CSS v4
* **Base de datos:** PostgreSQL (`pg`); CI con PostgreSQL 17, compose de producción con PostgreSQL 16
* **Auth:** WebAuthn / Passkeys (`@simplewebauthn/*`, `passkey-kit`)
* **Blockchain:** Stellar Soroban (`@stellar/stellar-sdk`)
* **Gestor de Paquetes:** `pnpm 10` (Node ≥22)
* **Iconos:** Lucide React
* **Generador QR:** QRCode (npm)

---

## 📁 Estructura del Proyecto

* `src/app/` — Rutas de Next.js (públicas y dashboard) y Server Actions.
* `src/components/` — Layouts y componentes reutilizables.
* `src/components/ui/` — Librería de componentes visuales.
* `src/infrastructure/` — Adaptadores de PostgreSQL, Stellar, auth y observabilidad.
* `src/ports/` — Contratos (interfaces) de dominio.
* `src/lib/` — Utilidades, helpers y hooks del cliente.
* `database/migrations/` — Migraciones SQL (ej. `0001` a `0014`); no editar migraciones ya aplicadas.
* `contracts/` — Contratos Rust para Soroban.
* `docs/` — Documentación técnica (`HANDOFF.md`, `architecture.md`, manifiestos).

---

## 💻 Instalación y Desarrollo Local

Requisitos: **Node.js ≥22**, **pnpm ≥10**.

```bash
git clone https://github.com/viniciorm/culturago-stellar.git
cd culturago-stellar
pnpm install
```

### Variables de entorno
Crear `.env.local` con las variables de desarrollo correspondientes. Este ejemplo es parcial y no contiene claves de firma:
```env
DATABASE_URL=postgres://user:pass@host:5432/culturago
NEXT_PUBLIC_CULTURAGO_ENV=testnet
CULTURAGO_ENV=testnet
NEXT_PUBLIC_STELLAR_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
NEXT_PUBLIC_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
```

### Baseline de calidad (local)

Configura `DATABASE_URL` y `TEST_DATABASE_URL` contra una base PostgreSQL aislada y aplica las migraciones antes de las pruebas. Nunca uses la base de producción para ejecutar suites. Las pruebas V2 y de regresión PostgreSQL requieren una conexión real; los adaptadores en memoria no las sustituyen. Exporta las variables al proceso de pruebas según tu entorno.

```bash
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm audit --prod
pnpm contracts:lint
pnpm contracts:test
pnpm contracts:build
```

### Aplicar migraciones
```bash
pnpm migrate
```

### Ejecutar el servidor de desarrollo
```bash
pnpm dev
```
Abre [http://localhost:3000](http://localhost:3000).

### Acceso al Dashboard
Ve a `/login`. El sistema soporta autenticación real vía WebAuthn/Passkey. No hay credenciales de demo hardcodeadas.

---

## 🎨 Principios de Diseño
* **Estética Cultural:** Fondo marfil cálido (`#FCFBF7`), tipografías serif y geométricas, detalles en burdeo profundo (`#5C061E`) y acentos en dorado suave (`#C5A880`).
* **Cero jerga cripto para el público:** Mensajes claros como **Pasaporte Cultural** y **Registro local — sin confirmación Stellar**. Mostrar integridad confirmada solo después de leer el registro y comparar el digest; no atribuir acreditación oficial al emisor ni certificar la veracidad de la participación por ese resultado.

## Licencia

Código publicado bajo [MIT](LICENSE). Deben conservarse los avisos aplicables de dependencias y contribuciones de terceros.
