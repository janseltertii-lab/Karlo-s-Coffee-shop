"use strict";

const state = { products: [], cart: new Map(), activeFilter: "All" };
const $ = (selector) => document.querySelector(selector);
const money = (amount) => new Intl.NumberFormat("en-PH", {
  style: "currency", currency: "PHP"
}).format(amount);

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Something went wrong.");
  return data;
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function renderProducts() {
  const visible = state.products.filter(product =>
    state.activeFilter === "All" || product.category === state.activeFilter
  );
  $("#product-grid").innerHTML = visible.map(product => `
    <article class="product-card">
      <div class="product-visual">
        ${product.badge ? `<span class="product-badge">${product.badge}</span>` : ""}
        <span class="product-emoji" aria-hidden="true">${product.icon}</span>
      </div>
      <div class="product-info">
        <span class="product-category">${product.category}</span>
        <h3>${escapeHtml(product.name)}</h3>
        <p>${escapeHtml(product.description)}</p>
        <div class="product-bottom">
          <div><span class="product-price">${money(product.price)}</span>
            <span class="product-stock">${product.stock} available</span></div>
          <button class="add-button" data-add="${product.id}" aria-label="Add ${escapeHtml(product.name)} to cart" ${product.stock < 1 ? "disabled" : ""}>+</button>
        </div>
      </div>
    </article>
  `).join("") || '<p class="loading-card">No drinks in this category yet.</p>';
  $("#stock-note").textContent = `${state.products.reduce((sum, p) => sum + p.stock, 0)} drinks available today`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function addToCart(productId) {
  const product = state.products.find(p => p.id === productId);
  if (!product || product.stock < 1) return showToast("Sorry, this drink is out of stock.");
  const current = state.cart.get(productId) || 0;
  if (current >= product.stock) return showToast("You've reached the available stock.");
  state.cart.set(productId, current + 1);
  renderCart();
  showToast(`${product.name} added to your bag.`);
}

function changeQuantity(productId, delta) {
  const product = state.products.find(p => p.id === productId);
  const next = (state.cart.get(productId) || 0) + delta;
  if (next <= 0) state.cart.delete(productId);
  else if (next <= product.stock) state.cart.set(productId, next);
  else showToast("Quantity cannot exceed available stock.");
  renderCart();
}

function renderCart() {
  const entries = [...state.cart.entries()];
  const count = entries.reduce((sum, [, qty]) => sum + qty, 0);
  $("#cart-count").textContent = count;
  $("#checkout-button").disabled = count === 0;
  $("#cart-items").innerHTML = entries.length ? entries.map(([id, qty]) => {
    const product = state.products.find(p => p.id === id);
    return `<div class="cart-line">
      <div class="cart-line-icon">${product.icon}</div>
      <div><h4>${escapeHtml(product.name)}</h4><small>${money(product.price)} each</small>
        <div class="quantity-control">
          <button data-change="${id}" data-delta="-1" aria-label="Decrease quantity">−</button>
          <span>${qty}</span>
          <button data-change="${id}" data-delta="1" aria-label="Increase quantity">+</button>
        </div>
      </div>
      <span class="cart-line-total">${money(product.price * qty)}</span>
    </div>`;
  }).join("") : '<div class="empty-cart">Your bag is waiting for something delicious. ☕</div>';

  // This is an estimate for the cart display only. The checkout total shown
  // on the receipt always comes from the COBOL backend response.
  const estimate = entries.reduce((sum, [id, qty]) => {
    const product = state.products.find(p => p.id === id);
    return sum + product.price * qty;
  }, 0);
  $("#cart-total").textContent = money(estimate);
}

function openCart() {
  $("#cart-drawer").classList.add("open");
  $("#cart-drawer").setAttribute("aria-hidden", "false");
  $("#drawer-backdrop").classList.add("show");
}
function closeCart() {
  $("#cart-drawer").classList.remove("open");
  $("#cart-drawer").setAttribute("aria-hidden", "true");
  $("#drawer-backdrop").classList.remove("show");
}

async function checkout() {
  const button = $("#checkout-button");
  const items = [...state.cart.entries()].map(([productId, quantity]) => ({ productId, quantity }));
  if (!items.length) return;

  button.disabled = true;
  button.textContent = "Processing with COBOL…";
  try {
    const result = await api("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ items })
    });
    if (!result.success) throw new Error(result.message || "Order was not accepted.");

    // Display line totals and grand total returned by COBOL via the API.
    const order = result.order;
    $("#receipt-number").textContent = `Order #${order.orderNumber}`;
    $("#receipt-lines").innerHTML = order.items.map(item => `
      <div class="receipt-line">
        <span>${escapeHtml(item.name)} × ${item.quantity}</span>
        <strong>${money(item.subtotal)}</strong>
      </div>
    `).join("");
    $("#receipt-total").textContent = money(order.total);
    state.cart.clear();
    state.products = result.products;
    renderProducts();
    renderCart();
    closeCart();
    $("#modal-backdrop").classList.add("show");
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = state.cart.size === 0;
    button.innerHTML = 'Place my order <span>→</span>';
  }
}

async function loadProducts() {
  try {
    const data = await api("/api/products");
    state.products = data.products;
    renderProducts();
    renderCart();
  } catch (error) {
    $("#product-grid").innerHTML = `<p class="loading-card">Unable to load menu: ${escapeHtml(error.message)}</p>`;
    $("#stock-note").textContent = "Menu unavailable";
  }
}

$("#product-grid").addEventListener("click", event => {
  const button = event.target.closest("[data-add]");
  if (button) addToCart(button.dataset.add);
});
$("#cart-items").addEventListener("click", event => {
  const button = event.target.closest("[data-change]");
  if (button) changeQuantity(button.dataset.change, Number(button.dataset.delta));
});
$("#filters").addEventListener("click", event => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  state.activeFilter = button.dataset.filter;
  document.querySelectorAll(".filter").forEach(filter =>
    filter.classList.toggle("active", filter === button)
  );
  renderProducts();
});
$("#cart-toggle").addEventListener("click", openCart);
$("#close-cart").addEventListener("click", closeCart);
$("#drawer-backdrop").addEventListener("click", closeCart);
$("#checkout-button").addEventListener("click", checkout);
$("#close-receipt").addEventListener("click", () => $("#modal-backdrop").classList.remove("show"));
$("#receipt-done").addEventListener("click", () => $("#modal-backdrop").classList.remove("show"));
$("#modal-backdrop").addEventListener("click", event => {
  if (event.target.id === "modal-backdrop") $("#modal-backdrop").classList.remove("show");
});
$("#year").textContent = new Date().getFullYear();

loadProducts();
