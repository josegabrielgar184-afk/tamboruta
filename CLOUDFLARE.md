# TamboRuta en Cloudflare Pages (gratis)

Dirección: **https://tamboruta.pages.dev**

## Qué hay en el proyecto

| Archivo | Para qué sirve |
|---|---|
| `wrangler.toml` | Nombre del proyecto (`tamboruta`) y carpeta que se publica (`dist`) |
| `functions/t/[id].js` | Vista previa de avisos y temas compartidos (`/t/<id>`) |
| `functions/tienda/[vendedorId].js` | Vista previa de tiendas compartidas (`/tienda/<id>`) |
| `functions/vista/[tipo]/[archivo].js` | Foto de la tarjeta desde nuestro dominio (`/vista/t/<id>.jpg`): JPG real 1200×630, caché 24 h |
| `functions/_lib/vistaPrevia.js` | Lee Firestore (como invitado), arma og:title / og:image y entrega la app |
| `public/_routes.json` | La función SOLO corre en `/t/*`, `/tienda/*` y `/vista/*`; todo lo demás es estático (gratis e ilimitado) |
| `public/_headers` | Caché correcta para `sw.js`, `manifest.json`, `_expo/static`, íconos y tarjetas |
| `public/og/*.jpg` | Tarjetas de marca (1200×630, ~50 KB) para avisos sin foto y tiendas sin productos con foto |

## Primera vez (una sola vez)

```powershell
npm install
npx wrangler login
npx wrangler pages project create tamboruta --production-branch main
```

- `wrangler login` abre el navegador para entrar (o crear) tu cuenta gratis de Cloudflare.
- Si Cloudflare dice que el nombre `tamboruta` ya está tomado, te dará otra dirección
  (por ejemplo `tamboruta-abc.pages.dev`). En ese caso cambia `URL_WEB_PUBLICA` en
  `lib/productos.ts` y `og:image` en `public/index.html`, y avísame.

## Publicar (cada vez)

```powershell
npm run deploy:cf
```

Compila la web y la sube a producción (`--branch main`).

## Imprescindible después de la primera publicación

1. **Firebase Console → Authentication → Settings → Authorized domains → Add domain →
   `tamboruta.pages.dev`**. Sin esto, "Continuar con Google" falla en la nueva dirección.
2. Si en Google Cloud la clave web tiene restricción por sitio (HTTP referrers), agrega
   `https://tamboruta.pages.dev/*`.

## Probar las vistas previas

- Facebook: https://developers.facebook.com/tools/debug/ → pega un enlace `/t/...` →
  "Volver a extraer" (Facebook guarda la tarjeta en caché; esto la refresca).
- WhatsApp: escribe el enlace en un chat (sin enviar) y espera unos segundos. WhatsApp guarda
  la vista previa de cada enlace: si ya lo compartiste sin foto, prueba agregando `&v=2` al final.
- La cabecera `X-TamboRuta-Vista-Previa: foto | tarjeta` indica qué imagen se usó.
- Abre `https://tamboruta.pages.dev/vista/t/<id>.jpg`: debe verse la foto. La cabecera
  `X-TamboRuta-Imagen` dice `cloudinary-good`, `cloudinary-eco` (la buena pesaba > 300 KB) o
  `respaldo` (sin foto o Cloudinary no respondió).

## Límites del plan gratis

- Archivos estáticos: gratis e ilimitados.
- La función (`/t/*`, `/tienda/*`, `/vista/*`): 100 000 ejecuciones por día, compartidas con Workers.
- Cada aviso o tienda se guarda 5 minutos en caché para no gastar lecturas de Firestore.

## Dejar Vercel (cuando todo funcione en Cloudflare)

Quien ya instaló la app desde `tamboruta.vercel.app` tendrá que instalarla de nuevo desde la
nueva dirección. Para no perder a nadie, deja Vercel publicando SOLO una redirección: reemplaza
`public/vercel.json` por este contenido, publica una última vez en Vercel y listo.

```json
{
  "redirects": [
    { "source": "/(.*)", "destination": "https://tamboruta.pages.dev/$1", "permanent": true }
  ]
}
```
