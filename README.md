# Apuntes

Aplicación web minimalista de apuntes de clases hecha con HTML, CSS y JavaScript (`index.html`, `styles.css`, `app.js`), sin frameworks, sin CDNs y lista para funcionar incluso sin conexión.

## Funciones principales

- Un archivo por clase con editor y vista previa en Markdown.
- Tabla de contenido automática (`H1`–`H3`) plegable y con desplazamiento suave.
- Bloques de código con resaltado propio (HTML, CSS, JavaScript, Python y Bash) y botón de copiar.
- Imágenes mediante `Ctrl+C` / `Ctrl+V`, arrastrar y soltar o botón de subida.
- Almacenamiento local en **IndexedDB** (guardado nota por nota y migración automática desde `localStorage`).
- Búsqueda por bloques, lista paginada de 50 en 50 y retraso de 300 ms para mantener fluidez con miles de notas.
- Papelera con restauración, protección contra conflictos entre pestañas, exportación/importación JSON (**Combinar** o **Reemplazar**), descarga en `.md` y recordatorio de respaldo cada 7 días.
- Registro e inicio de sesión, con sincronización de notas e imágenes mediante una API propia.
- Modo oscuro por defecto, modo claro y diseño adaptable a celular.

## Publicar en GitHub Pages

1. Sube este proyecto a un repositorio en GitHub (por ejemplo, en la rama `main`).
2. En el repositorio, abre **Settings → Pages**.
3. En **Build and deployment → Source**, elige cualquiera de estas dos opciones:
   - **GitHub Actions** (recomendado): usa automáticamente `.github/workflows/pages.yml` y publica la página, los estilos, el script, el service worker, el manifest y los iconos.
   - **Deploy from a branch**: selecciona la rama `main` y la carpeta `/ (root)`.
4. En unos segundos tu sitio quedará disponible en `https://<tu-usuario>.github.io/<tu-repositorio>/`.

> **Nota sobre tus apuntes guardados:** Los datos de IndexedDB se almacenan por navegador y dominio. Si ya tienes notas guardadas al abrir el archivo de forma local (`file://`), usa **Exportar JSON** antes de cambiar e impórtalo en la versión publicada en GitHub Pages.
