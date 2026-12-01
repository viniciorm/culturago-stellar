# Week 1 · Emisión y pasaporte cultural

*Programa Instawards Stellar Chile · Entregable D1*

## Resumen

CulturaGO habilitó la emisión autorizada de credenciales para una familia (`participant`) y un emisor. El pasaporte reúne la credencial y permite compartir su ficha y PDF mediante enlaces y QR.

## Cambios

### Agregado

- Flujo de emisión desde Organizer con evidencia vinculada y proyección al pasaporte.
- Prueba vertical de emisión con gateway simulado.

### Corregido

- Las pruebas de autorización y pertenencia de la evidencia se documentaron como complemento. El video principal muestra el recorrido exitoso.

## Meta y resultado

La meta era demostrar emisión, acceso a la credencial y portabilidad. El flujo se implementó y se grabó. La integración real con Stellar Testnet quedó para Week 2.

## Bloqueos y aprendizajes

Conviene vincular cada condición de aceptación con una prueba y una evidencia desde el inicio. La demo del caso exitoso cubre solo una parte de la validación.

## Próximos pasos

Conectar la emisión al registro V2 en Stellar Testnet y comprobar la recuperación de la operación tras un timeout.

## Enlaces y evidencia

- **Implementación (PR #12):** https://github.com/viniciorm/culturago-stellar/pull/12
- **CI del PR (`5ba9432a`):** https://github.com/viniciorm/culturago-stellar/actions/runs/44427173564
- **CI tras integración (`80ac77ae`):** https://github.com/viniciorm/culturago-stellar/actions/runs/45313513883
- **Procedencia y hashes verificados:** https://github.com/viniciorm/culturago-stellar/blob/5ba9432ab5f553adeec5eda12f2d05f0fcc3b7cf/docs/evidence/v2-source-provenance.json
- **Pasaporte público en DEV (datos sintéticos):** https://dev.culturago.cl/p/camila-danzante-sintetica
- **Video demo D1:** https://drive.google.com/file/d/1pF6a3oQsKcuG807ZZETpAl_JsmC7gmOZ/view
- **Video y post semanal en X:** https://x.com/blakyto/status/2124646864360239409
