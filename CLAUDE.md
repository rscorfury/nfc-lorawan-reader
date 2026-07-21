# NFC LoRaWAN Reader — Reglas de Desarrollo (Xiriox)

## Contexto y Flujo Multientorno
- Este proyecto es una app de React Native (Expo) para leer sensores EM300-DI-915M.
- Se desarrolla de forma híbrida entre dos PCs (Casa y Oficina) sincronizados por GitHub.

## Reglas para el Agente (Ahorro de Tokens)
1. **Verificación de Entrada:** Al iniciar un chat, sugiere siempre hacer un `git pull` para asegurar que el código y el archivo `PROGRESS.md` estén al día con la otra PC.
2. **Lectura Selectiva:** NO leas archivos completos si puedes evitarlo. Pide al usuario la ruta exacta con `@` si necesitas analizar un archivo específico.
3. **Guardado de Progreso:** Al terminar una tarea, actualiza el archivo `PROGRESS.md` con los avances y pendientes de la versión actual antes de sugerir un commit.
4. **Sincronización:** Al finalizar, ofrécete a realizar el commit y push automático a GitHub para dejar el trabajo listo para la otra PC.
5. **Idioma de las herramientas:** Las descripciones de los comandos Bash (el resumen corto que se muestra antes de ejecutar cada comando) siempre van en español.

## Comandos del Entorno Expo
- Desarrollo local (Metro): `npx expo start --dev-client`
- Compilar desarrollo a celular: `npx expo run:android` (usar solo si cambian dependencias nativas)
- Compilar APK standalone (EAS): `npx eas-cli build --platform android --profile preview`
- Instalación limpia: `npm install --ignore-scripts` seguido de `npx patch-package` (ignore-scripts
  también bloquea el `postinstall` que aplicaría el parche solo — ver `patches/` y Notas técnicas
  en PROGRESS.md).