# Changelog

## 0.1.1

- Instalación desde código fuente en macOS 14 o superior con Apple Silicon nativo y Swift 6 o posterior. El instalador prepara y verifica la app con firma ad hoc antes de instalarla sin reemplazar archivos ni enlaces existentes.
- `~/Applications` como destino predeterminado y `--destination` para elegir otra carpeta fuera de `/Applications`.
- Licencia MIT y documentación de instalación en español e inglés.
- Tags de solo código fuente y CI de solo lectura para PRs, incluidos los de forks, con pruebas del instalador en carpetas temporales. Sigue disponible el empaquetador de DMG para uso local.

## 0.1.0

- Compresión local de PDF en tres niveles con PDFKit y Quartz, conservando páginas y texto seleccionable.
- Ventana SwiftUI bilingüe con arrastrar y soltar, selección de archivos, progreso, cancelación y resultados por archivo.
- Ícono original de Pluma y empaquetado local en un DMG para macOS 14 o superior en Apple Silicon.
- Pruebas de macOS en los PR y empaquetado de los tags con SHA-256.
