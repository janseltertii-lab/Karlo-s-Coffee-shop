# Karlo's Coffee Shop ☕

A small online coffee shop built with **HTML, CSS, JavaScript, Node.js, Express, and GnuCOBOL**.

The important project requirement is real: the browser sends cart items to the Express API, and the API launches a compiled COBOL program to validate stock, calculate each subtotal, and calculate the final order total. The API displays the result returned by COBOL.

## Features

- Responsive coffee shop storefront and product categories
- Product prices and live available quantities
- Add to cart and change quantities
- Express JSON API
- COBOL validation for positive quantities and stock limits
- COBOL subtotal and grand-total calculations
- Inventory is reduced only after COBOL accepts the whole order
- Checkout receipt displays the backend's calculated result

> This is a classroom demo. It does not collect payment, persist orders to a database, or provide production-grade concurrency/security.

## Tech stack

- Frontend: HTML5, CSS3, vanilla JavaScript
- API: Node.js + Express
- Business logic: GnuCOBOL
- Runtime: GitHub Codespaces or a local Linux environment with Node.js and GnuCOBOL

## Run in GitHub Codespaces

1. Create a **public** GitHub repository named `karlos-coffee-shop`.
2. Upload/push the project files to the repository.
3. Open the repository on GitHub.
4. Click **Code → Codespaces → Create codespace on main**.
5. Wait for the Dev Container to finish building. It installs GnuCOBOL, installs npm packages, and compiles the COBOL program.
6. In the Codespaces terminal, run:

   ```bash
   npm start
   ```

7. Open the forwarded port **3000** when Codespaces prompts you. If it does not open automatically, open the **Ports** tab and click the forwarded address for port 3000.

### If the container setup did not compile COBOL

Run:

```bash
npm install
npm run build:cobol
npm start
```

## Run locally (Ubuntu/Debian)

Install Node.js 20+ and GnuCOBOL, then:

```bash
sudo apt-get update
sudo apt-get install -y gnucobol
npm install
npm run build:cobol
npm start
```

Open `http://localhost:3000`.

## API endpoints

### `GET /api/health`

Checks the API and ensures that the COBOL executable can be compiled.

### `GET /api/products`

Returns the current product catalog and available stock.

### `POST /api/checkout`

Request:

```json
{
  "items": [
    { "productId": "COF001", "quantity": 2 },
    { "productId": "COF002", "quantity": 1 }
  ]
}
```

The server looks up trusted product prices and stock, formats a fixed-width input record, and passes it to the COBOL process over standard input. The COBOL program returns item subtotals, remaining stock, and the grand total. The API sends those results to the browser.

### `GET /api/orders`

Returns recent orders held in memory since the server started.

## How the COBOL input protocol works

Each order item is sent as a 20-character fixed-width record:

| Field | Width | Example |
|---|---:|---|
| Product ID | 6 | `COF001` |
| Quantity | 3 | `002` |
| Available stock | 3 | `018` |
| Unit price | 8 | `00100.00` |

An `END` line terminates input. For example:

```text
COF00100201800100.00
COF00200101400130.00
END
```

COBOL checks that quantity and stock are numeric, quantity is at least one, and quantity does not exceed stock. It then uses COBOL arithmetic (`COMPUTE`, `ADD`) to calculate subtotals and the grand total. It emits machine-readable `ITEM`, `TOTAL`, and `SUCCESS` records. If validation fails, it emits `ERROR` and exits with a non-zero return code.

## Important files

- `frontend/index.html` — page structure
- `frontend/style.css` — responsive design
- `frontend/script.js` — product rendering, cart, API calls
- `backend/server.js` — API, catalog, inventory update, COBOL process invocation
- `backend/cobol/order_processor.cob` — actual order validation and calculations
- `.devcontainer/` — Codespaces setup that installs GnuCOBOL and builds the program

## Testing the COBOL integration

With the server running, use a second terminal:

```bash
curl http://localhost:3000/api/health
```

Then test a valid order:

```bash
curl -X POST http://localhost:3000/api/checkout \
  -H "Content-Type: application/json" \
  -d '{"items":[{"productId":"COF001","quantity":2},{"productId":"COF002","quantity":1}]}'
```

The response should include `processedBy: "GnuCOBOL"` and the calculated total of **₱330.00**.

Test stock validation by ordering more than the available quantity. For example, after a fresh server start, COF003 has 10 units:

```bash
curl -X POST http://localhost:3000/api/checkout \
  -H "Content-Type: application/json" \
  -d '{"items":[{"productId":"COF003","quantity":11}]}'
```

The API should return an error from the COBOL processor and should not decrement stock.

## Suggested demonstration for your instructor

1. Open the store and show product names, prices, and stock.
2. Add two drinks to the cart and change a quantity.
3. Open browser Developer Tools → Network.
4. Place the order and select the `checkout` request.
5. Show the JSON response with `processedBy: "GnuCOBOL"`, item subtotals, remaining stock, and the total.
6. Open `backend/cobol/order_processor.cob` and explain the quantity/stock checks and COBOL arithmetic.
7. Show `backend/server.js` where `spawnSync` executes the compiled COBOL program.

## Limitations and next improvements

For this educational version, orders and stock are stored in server memory and reset when the server restarts. For a real store, add a database, authentication, transaction-safe inventory updates, payment processing, and stronger input/output handling.
