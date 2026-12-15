import { createRookApp } from "./app.js";
import { ROOK_SERVER_CONFIG } from "./config.js";

const app = createRookApp();

app.listen(ROOK_SERVER_CONFIG.port, () => {
  console.log(
    `[ROOK server] listening on http://localhost:${ROOK_SERVER_CONFIG.port} (network=${ROOK_SERVER_CONFIG.network})`
  );
});
