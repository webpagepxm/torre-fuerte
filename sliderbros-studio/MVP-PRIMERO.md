# Slider Bros Studio — MVP PRIMERO
**Decisión: 21 de noviembre de 2026** · Alcance inmediato: primero un panel realmente usable; NO construir Metricool completo ni Academy todavía.

## Alcance V1 imprescindible
- [ ] **Gantt interactivo (Plan Maestro):** vista mes/trimestre, campañas y tareas por fechas, dependencias y responsables, arrastrar/ajustar con guardado, vista táctil sencilla. D-30 preproducción automático *dentro del plan*: crear tareas 30 días antes de publicar con advertencia si la fecha ya pasó. Frappe Gantt es candidato; probar antes.
- [ ] **Dirección creativa:** campañas por temporada (invierno, primavera, verano, otoño), activaciones (Buen Fin, Hot Sale, etc. solo si aprobadas), shooting con Anne por confirmar, casting diverso, reels, playa/pádel, creadores de Veracruz. Brief, objetivos, referencia visual, piezas, presupuesto tentativo, aprobaciones. Una ficha de campaña = una fuente de verdad.
- [ ] **Pendientes:** crear/editar/borrar, asignar responsable, fecha y prioridad, mover al calendario, marcar completo o bloqueado, evitar duplicados; vista Hoy / Esta semana / Por campaña.
- [ ] **Notas:** captura rápida, editar, archivar/borrar, búsqueda, etiquetas, enlazar a campaña o tarea, guardar decisiones surgidas de conversación.
- [ ] **Redes V1 ligeras:** borradores de copy y publicaciones, biblioteca de piezas, calendario de contenido, enlaces UTM/QR y seguimiento manual de resultados con etiquetas claras. Links a perfiles oficiales si se facilitan. Publicar automáticamente y extraer métricas REALES quedan fuera de V1 hasta integrar y probar Postiz u otro proveedor autorizado.

## Reglas UX
- [ ] Diseño premium inspirado en Backstage con branding rojo/negro/cálido Slider Bros.
- [ ] Navegación sencilla con 4–5 destinos; pantalla inicial con próxima campaña, urgencias, pendientes y siguiente acción; sin tableros saturados.
- [ ] Editar y borrar debe ser obvio; feedback de guardado, deshacer, y estados vacíos útiles.
- [ ] Móvil primero, sin interacciones exclusivamente drag/drop; controles táctiles para mover.
- [ ] Una conversación con ChatGPT puede proponer cambios a tareas/brief/notas, pero actualizar el repositorio o base de datos requiere escribirlos explícitamente y verificar resultado. No fingir sincronización continua.

## Dependencias técnicas y pruebas antes de llamar algo «funcional»
- [ ] Auditar la V6 actual: FullCalendar, Fabric.js, Chart.js y QR por operación real (no basta con detectar script).
- [ ] Almacenar y migrar datos sin pérdidas. Versiones y copias de seguridad antes de remodelar.
- [ ] Elegir persistencia real compartida/autenticada cuando se necesite multiusuario (Supabase candidato). Nunca exponer secretos en GitHub Pages ni guardar recetas privadas en repositorio público.
- [ ] Confirmar creación/edición/eliminación/recarga en móvil y escritorio. Probar datos compartidos entre dispositivos antes de afirmar sincronización.
- [ ] Crear seguimiento de errores con evidencia; corregir bloqueantes antes de agregar funciones.

## Fuera de alcance inmediato
- Postiz en producción, publicación multired, OAuth y analíticas verificadas; son **Fase V2** tras validar la V1.
- IA autónoma, análisis de competidores, recomendaciones automáticas, CRM avanzado y automatizaciones complejas.
- Academy / SOP / inventarios / calidad / limpieza = **Fase V3**, con piloto posterior de 3 recetas, 1 curso y 1 checklist.

## Orden de ejecución y criterio de avance
1. [ ] Auditoría y respaldo de versión publicada.
2. [ ] Reorganizar modelo de campañas, tareas y notas; asegurar persistencia.
3. [ ] Pantallas premium Inicio / Dirección / Pendientes / Notas.
4. [ ] Gantt de verdad: tareas sincronizadas con la vista de pendientes, edición y control D-30.
5. [ ] Redes ligeras: borradores, calendario, piezas, UTMs y QR probados.
6. [ ] Validación V1 en iPhone y navegador de escritorio, con un proyecto de Navidad completo y otro de primavera como prueba.
7. [ ] Integración de Postiz/Metricool únicamente después de una prueba de publicación real y análisis de costos.

## Definición de V1 lista
Con una sola campaña, el usuario puede: crear brief, generar/editar tareas de preparación un mes antes, moverlas en el Gantt, vincular notas, preparar piezas y copy, programarlas *en el plan* sin simular publicación a Instagram, registrar estado y consultarlo desde su dispositivo. Si algo se guarda solo localmente debe decirlo.

## Proyecto de referencia
GitHub Pages provisional: https://webpagepxm.github.io/torre-fuerte/sliderbros-studio/
Plan maestro largo: ./ROADMAP-MAESTRO.md
