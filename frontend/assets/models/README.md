# Modelos 3D Personalizados (`.glb`) — Opcional

El modo 3D de **Vida IA 2D** incluye modelos orgánicos PBR esculpidos por defecto que cargan instantáneamente a 60 FPS sin necesidad de archivos externos.

Si deseas sobrescribir o ampliar modelos con archivos `.glb` propios:

1. Coloca tus archivos `.glb` en esta carpeta (`frontend/assets/models/`, servida en `/static/assets/models/`).
2. Crea un archivo `manifest.json` en esta misma carpeta mapeando claves a tus archivos `.glb`, por ejemplo:

```json
{
  "town_hall": "ayuntamiento.glb",
  "house": "casa.glb",
  "horse": "caballo.glb"
}
```

El motor (`frontend/world3d.js`) verifica `/static/assets/models/manifest.json` de forma asíncrona y no bloqueante al iniciar el modo 3D. Si no existe o falla la carga, simplemente mantiene los modelos PBR integrados sin retrasar el arranque.
