"use strict";

const express = require("express");
const path = require("path");
const { spawnSync } = require("child_process");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, "..");
const FRONTEND_DIR = path.join(ROOT, "frontend");
const COBOL_SOURCE = path.join(__dirname, "cobol", "order_processor.cob");
const COBOL_BINARY = path.join(__dirname, "bin", "order_processor");

app.use(express.json({ limit: "32kb" }));
app.use(express.static(FRONTEND_DIR));

// The API owns the catalog and current stock. COBOL receives the trusted
// price/stock values and independently validates quantities and calculates totals.
const products = [
  { id: "COF001", name: "Classic Iced Coffee", category: "Cold Coffee", price: 100.00, stock: 18, description: "Smooth coffee, chilled over ice.", badge: "Bestseller", icon: "🧊" },
  { id: "COF002", name: "Spanish Latte", category: "Signature", price: 130.00, stock: 14, description: "Espresso balanced with sweet milk.", badge: "Fan favorite", icon: "🥛" },
  { id: "COF003", name: "Caramel Macchiato", category: "Signature", price: 145.00, stock: 10, description: "Espresso with creamy caramel notes.", badge: "Sweet pick", icon: "🍮" },
  { id: "COF004", name: "Cafe Americano", category: "Hot Coffee", price: 90.00, stock: 20, description: "Bold espresso with hot water.", badge: "", icon: "☕" },
  { id: "COF005", name: "Cafe Mocha", category: "Hot Coffee", price: 135.00, stock: 12, description: "Coffee blended with rich chocolate.", badge: "", icon: "🍫" },
  { id: "COF006", name: "Matcha Cloud", category: "Non-Coffee", price: 125.00, stock: 9, description: "Earthy matcha with a creamy finish.", badge: "New", icon: "🍵" }
];

let nextOrderNumber = 1001;
const recentOrders = [];

function ensureCobolProgram() {
  if (fs.existsSync(COBOL_BINARY)) return;
  fs.mkdirSync(path.dirname(COBOL_BINARY), { recursive: true });
  const compile = spawnSync("cobc", ["-x", "-free", "-o", COBOL_BINARY, COBOL_SOURCE], {
    encoding: "utf8"
  });
  if (compile.error) throw new Error(`Could not run GnuCOBOL compiler: ${compile.error.message}`);
  if (compile.status !== 0) throw new Error(compile.stderr || "COBOL compilation failed.");
}

function encodeCobolItem(product, quantity) {
  // Fixed-width protocol: ID(6) + quantity(3) + stock(3) + price(8).
  // Example: COF00100201800100.00
  const price = product.price.toFixed(2);
  return product.id.padEnd(6, " ").slice(0, 6)
    + String(quantity).padStart(3, "0")
    + String(product.stock).padStart(3, "0")
    + price.padStart(8, "0");
}

function runCobolOrder(orderItems) {
  ensureCobolProgram();

  const input = orderItems.map(({ product, quantity }) =>
    encodeCobolItem(product, quantity)
  ).join("\n") + "\nEND\n";

  const result = spawnSync(COBOL_BINARY, [], {
    input,
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 1024 * 1024
  });

  if (result.error) throw new Error(`COBOL execution failed: ${result.error.message}`);
  const output = (result.stdout || "").trim().split(/\r?\n/).filter(Boolean);

  if (result.status !== 0 || output.some(line => line.startsWith("ERROR|"))) {
    const errorLine = output.find(line => line.startsWith("ERROR|"));
    throw new Error(errorLine ? errorLine.slice(6) : (result.stderr || "COBOL rejected the order."));
  }

  const itemResults = output
    .filter(line => line.startsWith("ITEM|"))
    .map(line => {
      const [, id, quantity, unitPrice, subtotal, remainingStock] = line.split("|");
      return {
        productId: id,
        quantity: Number(quantity),
        unitPrice: Number(unitPrice.trim()),
        subtotal: Number(subtotal.trim()),
        remainingStock: Number(remainingStock)
      };
    });

  const totalLine = output.find(line => line.startsWith("TOTAL|"));
  const successLine = output.find(line => line.startsWith("SUCCESS|"));
  if (!totalLine || !successLine || itemResults.length !== orderItems.length) {
    throw new Error("Unexpected response from the COBOL order processor.");
  }

  return {
    items: itemResults,
    total: Number(totalLine.slice(6).trim()),
    itemCount: Number(successLine.slice(8).trim()),
    rawOutput: output
  };
}

app.get("/api/health", (_req, res) => {
  try {
    ensureCobolProgram();
    res.json({ status: "ok", message: "API is running and the COBOL processor is compiled." });
  } catch (error) {
    res.status(503).json({ status: "error", message: error.message });
  }
});

app.get("/api/products", (_req, res) => {
  res.json({ products });
});

app.post("/api/checkout", (req, res) => {
  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "Your cart is empty." });
    }
    if (items.length > products.length) {
      return res.status(400).json({ success: false, message: "Too many different products in one order." });
    }

    const seen = new Set();
    const orderItems = [];

    for (const item of items) {
      const id = String(item?.productId || "");
      const quantity = Number(item?.quantity);
      if (seen.has(id)) {
        return res.status(400).json({ success: false, message: "Duplicate product entries are not allowed." });
      }
      seen.add(id);

      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
        return res.status(400).json({ success: false, message: "Each quantity must be a whole number greater than zero." });
      }

      const product = products.find(p => p.id === id);
      if (!product) {
        return res.status(400).json({ success: false, message: `Unknown product: ${id}` });
      }
      orderItems.push({ product, quantity });
    }

    // COBOL is the source of truth for quantity-vs-stock validation,
    // line subtotals, and the final order total.
    const calculation = runCobolOrder(orderItems);

    // Only decrement inventory after COBOL has accepted the entire order.
    for (const result of calculation.items) {
      const product = products.find(p => p.id === result.productId);
      product.stock = result.remainingStock;
    }

    const order = {
      orderNumber: nextOrderNumber++,
      createdAt: new Date().toISOString(),
      items: calculation.items.map(result => {
        const product = products.find(p => p.id === result.productId);
        return {
          productId: product.id,
          name: product.name,
          quantity: result.quantity,
          unitPrice: result.unitPrice,
          subtotal: result.subtotal,
          remainingStock: result.remainingStock
        };
      }),
      total: calculation.total,
      processedBy: "GnuCOBOL"
    };

    recentOrders.unshift(order);
    res.status(201).json({
      success: true,
      message: "Order processed successfully by the COBOL backend.",
      order,
      products
    });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

app.get("/api/orders", (_req, res) => {
  res.json({ orders: recentOrders });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Karlo's Coffee Shop is running on http://localhost:${PORT}`);
});
