# Week 3 · Verificación pública

*Programa Instawards Stellar Chile · Entregable D3*

## Resumen

La ficha pública de CulturaGO permite verificar sin sesión la integridad de los datos cubiertos por la huella registrada en Stellar Testnet.

## Cambios

### Agregado

- La ficha recalcula SHA-256 desde el contenido canónico V2 y compara sus 32 bytes con el registro.
- Los estados distinguen coincidencia, discrepancia, registro local, anclaje pendiente, registro ausente e indisponibilidad.
- La revocación se cubrió mediante pruebas automatizadas.

### Cambiado

- El contenido canónico alimenta la ficha y el cálculo.
- Una lectura fallida tiene un estado propio, separado de una respuesta válida sin registro.

## Meta y resultado

Pasamos de comprobar la huella durante el anclaje a mostrar el resultado al público. La demo sin sesión en DEV cubrió coincidencia, discrepancia e indisponibilidad controlada con la credencial sintética `cg2_qrxLiD7HACX_RFd7`, confirmada en el ledger `5940289`.

## Bloqueos y aprendizajes

La coincidencia acredita la integridad de los campos cubiertos. La entidad emisora respalda la participación cultural. Separar los resultados de la consulta permite explicar qué pudo comprobar la ficha en cada caso.

## Próximos pasos

Integrar y validar en DEV el flujo de emisión, pasaporte, anclaje y verificación pública para el cierre del MVP.

## Enlaces y evidencia

- **Implementación (PR #17):** https://github.com/viniciorm/culturago-stellar/pull/17
- **CI del commit desplegado en DEV (`27a0053d`):** https://github.com/viniciorm/culturago-stellar/actions/runs/45891995742
- **CI posterior al merge en `main` (`9b30d9ba`):** https://github.com/viniciorm/culturago-stellar/actions/runs/46459039177
- **Evidencia de los tres casos sin sesión:** https://github.com/viniciorm/culturago-stellar/blob/27a0053dcc96f0c813027d9d9c9f22c0aec833aa/docs/evidence/v2-d3-public-verification.json
- **Revalidación del registro D2 en Testnet:** https://github.com/viniciorm/culturago-stellar/blob/27a0053dcc96f0c813027d9d9c9f22c0aec833aa/docs/evidence/v2-d3-d2-record-check.json
- **Transacción en Stellar Testnet (ledger `5940289`):** https://stellar.expert/explorer/testnet/tx/50b9132ce5adfe4f699814e332067863756d45efc7e3f5b511736bd6c1e5654a
- **Ficha pública en DEV (coincidencia):** https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7
- **Ficha pública en DEV (discrepancia controlada):** https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7?demo=mismatch
- **Ficha pública en DEV (indisponibilidad controlada):** https://dev.culturago.cl/credentials/cg2_qrxLiD7HACX_RFd7?demo=unavailable
- **Pasaporte público en DEV:** https://dev.culturago.cl/p/camila-danzante-sintetica
- **Video demo D3 (2:07):** https://drive.google.com/file/d/1kRWw_WFspwXwzJRndVfW-iIAJNPL6s78/view
- **Post semanal en X:** enviado en Stellar Passport *(enlace directo por anexar)*.
