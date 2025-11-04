// 3rd-party lib
import { createServer } from "http";

// local modules
import app from "@/app";
import { SocketService } from "@/core/services/socket/socket.service";

// constants
const PORT = process.env.PORT || 4000;

// Create HTTP server
const httpServer = createServer(app);

// Initialize Socket.IO
SocketService.getInstance().initialize(httpServer);

// Application Entry
httpServer.listen(PORT, () => {
  console.log(`Server Running On Port: ${PORT}`);
});
