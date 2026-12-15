// One Vercel Function serves the same-origin /api/* routes; the Vite build
// remains a static site. Express receives the original request path.
import app from '../backend/app.js';

export default app;
