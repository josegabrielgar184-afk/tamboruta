# 🗄️ Respaldos de Firestore (TamboRuta)

El script `scripts/backup-firestore.js` descarga tu base de datos a archivos JSON en tu PC y puede volver a subirla si algo se borra por error. Funciona con el plan gratuito Spark.

## 1. Preparar (una sola vez)

1. **Node.js 18 o superior.** Abre PowerShell y escribe `node -v`.
2. **Instalar la librería.** En la carpeta del proyecto:
   ```
   cd C:\Users\Gabriel\Pictures\tamboruta-main\tamboruta-main
   npm install
   ```
   (`firebase-admin` ya está en `package.json`.)
3. **Descargar la clave de servicio:**
   - Entra a https://console.firebase.google.com y abre el proyecto **e-rincondedos**.
   - ⚙️ (arriba a la izquierda) → **Configuración del proyecto** → pestaña **Cuentas de servicio**.
   - Pulsa **Generar nueva clave privada** → **Generar clave**. Se descarga un archivo `.json`.
   - Renómbralo a `clave-servicio.json` y muévelo a la carpeta `scripts` del proyecto.

> 🔒 **Esa clave abre TODA la base de datos y se salta las reglas.** No la subas a GitHub (ya está en `.gitignore`), no la mandes por WhatsApp y no la pongas en Cloudflare. Si se filtra: en la misma pantalla de Cuentas de servicio → "Administrar permisos de la cuenta de servicio" → borra esa clave y genera otra.

## 2. Hacer un respaldo

```
npm run respaldo
```

Se crea una carpeta como `respaldos\2026-12-14_0300\` con un archivo por colección (`usuarios.json`, `mural.json`, `sub__mensajes.json`…) y un `_resumen.json`.

- Por defecto guarda solo los **últimos 8 respaldos** (2 meses si es semanal). Para cambiarlo: `node scripts/backup-firestore.js respaldar --conservar 12`
- `visitas_diarias` se omite porque crece rápido y no hace falta restaurarla. Para incluirla, agrega `--con-visitas`.
- Cada documento cuenta como 1 lectura (el plan gratis permite 50 000 por día). El script te dice cuántas usó.

👉 Copia de vez en cuando la carpeta `respaldos` a una USB o a Google Drive: si se malogra la PC, también se pierden los respaldos.

## 3. Restaurar

Primero, **siempre en simulación** (no cambia nada, solo muestra qué haría):

```
npm run respaldo:restaurar -- respaldos\2026-12-14_0300
```

Si está bien, restaura **solo lo que necesitas**:

```
npm run respaldo:restaurar -- respaldos\2026-12-14_0300 --colecciones usuarios --confirmar
```

- Los documentos del respaldo **sobrescriben** a los actuales que tengan la misma ruta.
- Los documentos que no estén en el respaldo **no se tocan** (no borra nada).
- Cada documento restaurado cuenta como 1 escritura (20 000 por día en el plan gratis).

## 4. Respaldo automático cada semana (Windows)

1. Abre **Programador de tareas** (búscalo en el menú Inicio).
2. **Crear tarea básica…** → Nombre: `Respaldo TamboRuta`.
3. Desencadenador: **Semanalmente** → por ejemplo, domingo a las 3:00 a. m.
4. Acción: **Iniciar un programa**.
   - Programa: `cmd.exe`
   - Argumentos: `/c "if not exist respaldos mkdir respaldos & npm run respaldo >> respaldos\registro.txt 2>&1"`
   - Iniciar en: `C:\Users\Gabriel\Pictures\tamboruta-main\tamboruta-main`
5. Al terminar, abre las propiedades de la tarea y marca **"Ejecutar tanto si el usuario inició sesión como si no"** y, en la pestaña **Configuración**, **"Ejecutar la tarea lo antes posible si no se realizó la ejecución programada"** (por si la PC estaba apagada).

Revisa `respaldos\registro.txt` de vez en cuando para confirmar que se está ejecutando.

## 5. Bloque 6: mover los celulares a privado (una sola vez)

Después de publicar la app nueva **y** las reglas nuevas:

```
npm run respaldo
npm run respaldo:migrar-celulares
npm run respaldo:migrar-celulares -- --confirmar
```

El primer comando hace un respaldo por si acaso. El segundo es una simulación que muestra a quién movería. El tercero mueve de verdad el celular, el teléfono y el Yape del perfil público a `usuarios/{uid}/privado/contacto` (y, en las tiendas, el WhatsApp de negocio a `privado/negocio`), y los borra del perfil público. La app hace lo mismo sola cuando cada usuario entra; el script cubre de una vez a los que no entran seguido.
