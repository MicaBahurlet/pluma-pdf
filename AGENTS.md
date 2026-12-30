# Trabajar en Pluma

- Implementar en `feature/v0.1`. Mantener macOS 14/Apple Silicon y SwiftPM sin requerir Xcode; verificar con `swift build` y `swift test --disable-xctest` (Swift Testing).
- Mantener la lógica en `Sources/Core` (`PlumaCore`), la interfaz SwiftUI en `Sources/App` (`PlumaApp`, producto `Pluma`) y las pruebas en `Tests/CoreTests`. Reemplazar `CoreScaffold` y su prueba cuando haya lógica real.
- Procesar archivos localmente. Nunca modificar los originales; guardar los resultados junto a ellos, con sufijo y sin sobrescribir otro archivo.
- Agregar textos en `Sources/App/Resources/en.lproj/Localizable.strings` y `Sources/App/Resources/es.lproj/Localizable.strings`. Usar el bundle de recursos de la app (con respaldo `Bundle.module` al ejecutar desde SwiftPM).
- Conservar el crédito visible y el enlace a `https://micaela-bahurlet.vercel.app/`, e incluir ambos en «Acerca de» al implementarlo.
- Guardar el original editable y una exportación de 1024 × 1024 en `Assets/AppIcon/`. El empaquetador espera `Assets/AppIcon/AppIcon.icns` por defecto. Si se renombran el paquete, los targets o el producto, ajustar también la resolución del bundle y el empaquetador.
