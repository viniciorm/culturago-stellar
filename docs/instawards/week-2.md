# Week 2 · Anclaje en Stellar Testnet

*Programa Instawards Stellar Chile · Entregable D2*

## Resumen

La emisión desde Organizer quedó conectada al contrato V2 en Stellar Testnet. La credencial sintética `cg2_5bjYVuqiWWw0JEWP` se confirmó en el ledger `5887587`.

## Cambios

### Agregado

- El gateway envía la huella canónica SHA-256 y permite recuperar los 32 bytes desde el registro.
- Las pruebas de aplicación y contrato cubren el rechazo de un operador sin autorización.

### Cambiado

- La emisión V2 usa identidad y reglas de unicidad por familia y alcance.
- La migración conserva el identificador público de las credenciales V1.

## Meta y resultado

Pasamos de un gateway simulado a una transacción confirmada en Testnet. Los 32 bytes recuperados coincidieron con los calculados localmente. El reintento tras un timeout recuperó la operación original sin duplicar la emisión.

## Bloqueos y aprendizajes

Un timeout deja incierto el resultado. La integración primero reconcilia el intento previo. La evidencia archivada conserva el resultado ante expiración de entradas o reinicios de Testnet.

## Próximos pasos

Llevar la comparación de la huella a la ficha pública y distinguir los resultados de lectura.

## Enlaces y evidencia

- **Implementación (PR #13):** https://github.com/viniciorm/culturago-stellar/pull/13
- **Release integrado D1/D2 en `main` (PR #14):** https://github.com/viniciorm/culturago-stellar/pull/14
- **CI del PR (`e156b863`):** https://github.com/viniciorm/culturago-stellar/actions/runs/45313596782
- **CI del release integrado (`5e85f090`):** https://github.com/viniciorm/culturago-stellar/actions/runs/45439294919
- **Registro de emisión y lectura:** https://github.com/viniciorm/culturago-stellar/blob/e156b863ff335e334ca0c2ffb510eb169b03913a/docs/evidence/v2-d2-anchoring.json
- **Despliegue del contrato V2 (`CBKX6WIZ25IKKPHIDSTEPLLLMQMRK3DFO5UD3H5YZVXJZ452JNIYHYW6`):** https://github.com/viniciorm/culturago-stellar/blob/e156b863ff335e334ca0c2ffb510eb169b03913a/docs/evidence/v2-d2-contract-deployment.json
- **Transacción en Stellar Testnet (ledger `5887587`):** https://stellar.expert/explorer/testnet/tx/a11f5c4c81ae80db6fb7b9d6f73290fb3cb82085606568ce25954f35db1073f1
- **Ficha pública en DEV:** https://dev.culturago.cl/credentials/cg2_5bjYVuqiWWw0JEWP
- **Pasaporte público en DEV:** https://dev.culturago.cl/p/camila-danzante-sintetica
- **Video demo D2:** https://drive.google.com/file/d/1vOo78cVi9gqIiQnsJZE0gvmWZ69SrfYO/view
- **Post semanal en X:** enviado en Stellar Passport *(enlace directo por anexar)*.
