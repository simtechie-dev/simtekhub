const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const cors = require("cors");
const { clerkMiddleware } = require("@clerk/express");
const { requireClerkCustomer, requireClerkAdmin, isAdminCustomer } = require("./middleware/clerkCustomer");
const ordersRouter = require("./routes/orders");
const walletRouter = require("./routes/wallet");

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const allowedOrigins = new Set([
  process.env.FRONTEND_URL || process.env.CLIENT_URL || "http://127.0.0.1:5500",
  "http://127.0.0.1:5500",
  "http://localhost:5500"
]);

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by CORS."));
  },
  credentials: true
}));
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: "simtek-hub-server",
    timestamp: new Date().toISOString()
  });
});

app.get("/api/config/public", (_req, res) => {
  res.json({ clerkPublishableKey: process.env.CLERK_PUBLISHABLE_KEY || "" });
});

app.use(clerkMiddleware());
app.get("/api/me", requireClerkCustomer, (req, res) => {
  res.json({
    userId: req.customer.userId,
    isAdmin: isAdminCustomer(req.customer)
  });
});
app.use("/api/admin", requireClerkAdmin);
app.use("/api/orders", ordersRouter);
app.use("/api/wallet", walletRouter);

app.use((req, res) => {
  res.status(404).json({ message: "Route not found.", path: req.path });
});

app.use((error, req, res, _next) => {
  const status = error?.response?.status || error?.status || 500;
  const message = error?.response?.data?.message || error?.message || "Unexpected server error.";
  console.error("SIMTEK HUB API error:", {
    method: req.method,
    path: req.originalUrl,
    name: error?.name,
    message: error?.message,
    stack: error?.stack,
    code: error?.code,
    details: error?.details,
    hint: error?.hint,
    cause: error?.cause,
    response: error?.response?.data
  });
  res.status(status >= 400 && status < 600 ? status : 500).json({ message });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`SIMTEK HUB API listening on http://127.0.0.1:${PORT}`);
  });
}

module.exports = app;
