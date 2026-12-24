declare const Vigla: typeof import("../../packages/browser/index.js");
declare const settings: Parameters<typeof Vigla.init>[0];
declare const breakCheckout: boolean;

const get = (id: string) => document.getElementById(id)!;
const checkout = document.querySelector<HTMLButtonElement>("#checkout")!;
const template = document.querySelector<HTMLTemplateElement>("#line")!;
const fault = new URLSearchParams(location.search).get("break");
const failPayment = fault === "payment";
const failCheckout =
  fault === "checkout" ||
  (!failPayment && typeof breakCheckout !== "undefined" && breakCheckout);
const money = (amount: number) => "$" + amount;

// Keep one row per scent so changing a quantity preserves keyboard focus.
const cart = Array.from(document.querySelectorAll("article"), (product) => {
  const name = product.querySelector("h2")!.textContent!;
  const price = Number(product.querySelector("data")!.value);
  const row = template.content
    .querySelector("li")!
    .cloneNode(true) as HTMLLIElement;
  row.querySelector("use")!.setAttribute("href", "#" + product.id + "-art");
  row.querySelector(".name")!.textContent = name;
  const item = { product, row, price, quantity: 0 };
  const add = product.querySelector("button")!;
  const [minus, plus] = row.querySelectorAll("button");
  minus.setAttribute("aria-label", "Remove one " + name);
  plus.setAttribute("aria-label", "Add one " + name);
  add.onclick = plus.onclick = () => {
    item.quantity++;
    update();
  };
  minus.onclick = () => {
    item.quantity--;
    update();
    if (!item.quantity) get("cart").focus();
  };
  get("items").append(row);
  return item;
});

function update(ordered = false) {
  let total = 0;
  let count = 0;
  for (const { product, row, quantity, price } of cart) {
    if (quantity) product.dataset.inCart = quantity + " in cart";
    else delete product.dataset.inCart;
    row.hidden = !quantity;
    row.querySelector(".quantity")!.textContent = String(quantity);
    row.querySelector(".subtotal")!.textContent = money(quantity * price);
    total += quantity * price;
    count += quantity;
  }
  get("count").textContent = String(count);
  get("empty").hidden = ordered || count > 0;
  get("total").textContent = money(total);
  get("error").textContent = "";
  get("success").textContent = ordered ? "Order placed (demo)" : "";
  get("summary").textContent = ordered
    ? ""
    : `${count} ${count === 1 ? "item" : "items"} in cart. Total ${money(total)}.`;
  checkout.disabled = !count;
}

function failed() {
  const banner = get("error");
  banner.textContent = "Something went wrong. Please try again.";
  banner.scrollIntoView({ block: "nearest" });
}

// This fault belongs to the store. A synchronous property read lets the
// browser report its real TypeError and stack to all existing error handlers.
function applyDiscount(discount?: { amount: number }) {
  return discount!.amount;
}

async function pay() {
  const path = failPayment ? "/payment?break=payment" : "/payment";
  get("products").inert = get("items").inert = true;
  checkout.disabled = true;
  const response = await fetch(path, { method: "POST" }).catch(() => null);
  get("products").inert = get("items").inert = false;
  if (!response?.ok) {
    checkout.disabled = false;
    failed();
    return;
  }
  for (const item of cart) item.quantity = 0;
  update(true);
}

checkout.onclick = () => {
  if (failCheckout) {
    failed();
    applyDiscount();
    return;
  }
  void pay();
};

update();
if (typeof Vigla !== "undefined" && typeof settings !== "undefined")
  Vigla.init(settings);
