import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

const receipt = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAA8AAAAPCAIAAAC0tAIdAAAAHklEQVR4nGP8//8/A9GAiXilDKOqsYHREMQEpIUJADOIAxsxrJvTAAAAAElFTkSuQmCC",
  "base64",
);

function credentials() {
  return { email: `tester-${randomUUID()}@example.test`, password: `Books-${randomUUID()}!` };
}

async function signUp(page: Page, login: ReturnType<typeof credentials>, sample = false) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(login.email);
  await page.getByLabel("Password", { exact: true }).fill(login.password);
  if (!sample) await page.getByRole("checkbox", { name: "Start with sample data" }).uncheck();
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function enterDemo(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "Explore with a demo account" }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function post(page: Page, endpoint: string, data: object) {
  const origin = new URL(page.url()).origin;
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === "csrftoken")?.value;
  const response = await page.request.post(`/api/${endpoint}`, {
    data,
    headers: { Origin: origin, "X-CSRFToken": csrf ?? "" },
  });
  expect(response.ok(), `Fixture POST /api/${endpoint} returned ${response.status()}`).toBeTruthy();
  return response.json();
}

async function uploadCsv(page: Page, text: string, imported: string) {
  await page.getByRole("button", { name: "Import CSV", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("File").setInputFiles({
    name: "import.csv", mimeType: "text/csv", buffer: Buffer.from(text),
  });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await expect(dialog.getByText(imported, { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
}

test("rejects a bad sign-in, signs up with sample books, clears them and deletes the account", async ({ page }) => {
  const login = credentials();
  await page.goto("/login");
  await page.getByLabel("Email").fill(login.email);
  await page.getByLabel("Password", { exact: true }).fill(login.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Email or password is incorrect.");

  await signUp(page, login, true);
  const accounts = await (await page.request.get("/api/accounts")).json();
  expect(accounts.length).toBeGreaterThan(0);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Change password", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const changed = credentials().password;
  await dialog.getByLabel("Current password").fill(login.password);
  await dialog.getByLabel("New password").fill(changed);
  await dialog.getByRole("button", { name: "Change password", exact: true }).click();
  await expect(page.getByText("Password changed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear my data", exact: true }).click();
  await dialog.getByRole("button", { name: "Clear my data", exact: true }).click();
  await expect(page.getByText("Financial data cleared", { exact: true })).toBeVisible();
  expect(await (await page.request.get("/api/accounts")).json()).toEqual([]);
  await page.getByRole("button", { name: "Delete account", exact: true }).click();
  await dialog.getByLabel("Password", { exact: true }).fill(changed);
  await dialog.getByRole("button", { name: "Delete account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Finovo" })).toBeVisible();
  expect((await (await page.request.get("/api/auth/session")).json()).user).toBeNull();
});

test("records a receipt, imports transactions and orders, assigns a rule and downloads both reports and data", async ({ page }) => {
  await signUp(page, credentials());
  await post(page, "accounts", { name: "Checking", opening_balance: "500" });
  await post(page, "categories", { name: "Supplies" });
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/New_York" });
  await page.goto("/transactions");
  await page.getByRole("button", { name: "Add transaction", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Payee").fill("Receipt shop");
  await dialog.getByLabel(/Amount/).fill("15.25");
  await dialog.getByLabel("Receipt image").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: receipt });
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Receipt for Receipt shop" })).toBeVisible();

  await page.getByRole("button", { name: "Rules", exact: true }).click();
  await dialog.getByLabel("Payee contains").fill("Corner");
  await dialog.getByRole("combobox").click();
  await page.getByRole("option", { name: "Supplies", exact: true }).click();
  await dialog.getByRole("button", { name: "Add rule", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Edit rule for Corner" })).toBeVisible();
  await page.keyboard.press("Escape");

  await uploadCsv(page, `date,payee,amount\n${today},Corner shop,-21.50\n`, "1 added.");
  await expect(page.getByRole("row", { name: /Corner shop/ }).getByText("Supplies", { exact: true })).toBeVisible();
  await page.goto("/customer-insights");
  await expect(page.getByText("No orders yet")).toBeVisible();
  const orders = `placed_at,customer,amount,channel\n${today} 11:30,Online buyer,56.00,Online\n`;
  await uploadCsv(page, orders, "1 added.");
  await expect(page.getByRole("heading", { name: "Busiest around 11 am" })).toBeVisible();
  await expect(page.getByText("Online buyer", { exact: true })).toBeVisible();
  await uploadCsv(page, orders, "0 added.");

  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Spending by category" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Supplies/ })).toBeVisible();
  await page.getByRole("combobox", { name: "Months" }).click();
  await page.getByRole("option", { name: "Last 6 months" }).click();
  const report = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  const csv = await readFile(await (await report).path(), "utf8");
  expect(csv).toContain("Month,Income,Spending,Net,Incomplete");
  expect(csv).toContain("Supplies");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  await page.goto("/settings");
  const exportEvent = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export everything" }).click();
  const zip = await readFile(await (await exportEvent).path());
  expect(zip.subarray(0, 4)).toEqual(Buffer.from([80, 75, 3, 4]));
  expect(zip.includes("transactions.csv")).toBeTruthy();
  expect(zip.includes("orders.csv")).toBeTruthy();
  expect(zip.includes("receipts/")).toBeTruthy();
});

test("explores the demo, tests a forecast change and marks an invoice paid", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/cash-flow-time-machine");
  await page.getByRole("checkbox").first().check();
  await expect(page.getByText(/with changes/).first()).toBeVisible();
  const incoming = page.locator("section").filter({ has: page.getByRole("heading", { name: "Money coming in" }) });
  await incoming.getByRole("button", { name: "Mark paid", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark paid", exact: true }).click();
  await expect(page.getByText("Marked as paid and added to your transactions")).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("button", { name: "Reset demo data" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete account" })).toHaveCount(0);
});

test("streams guided chat from fake Ollama, reopens the warning and confirms a proposal", async ({ page }) => {
  await enterDemo(page);
  await page.goto("/chat");
  const history = page.getByRole("complementary", { name: "Past conversations" });
  const ask = async (message: string) => {
    await page.getByRole("textbox", { name: "Message" }).fill(message);
    await page.getByRole("button", { name: "Send" }).click();
  };
  await ask("When does my cash fall below my floor?");
  const warning = page.getByText("These figures aren't in your books: $987,654.32", { exact: true });
  await expect(warning).toBeVisible();
  await history.getByRole("button", { name: "New chat" }).click();
  await expect(warning).toHaveCount(0);
  await history.getByRole("button", { name: /^When does my cash fall below my floor/ }).click();
  await expect(warning).toBeVisible();
  await ask("Add a 45.20 lunch at Edge Cafe today on the business card");
  await expect(page.getByText("Add transaction: Edge Cafe", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.goto("/transactions");
  await expect(page.getByText("Edge Cafe", { exact: true })).toBeVisible();
});

test("renders every page at 390px and 1440px in both themes without console errors", async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });

  const routes = [
    "/", "/accounts", "/transactions", "/categories", "/goals", "/cash-flow-time-machine",
    "/reports", "/market-comparison", "/vendors", "/customer-insights", "/market", "/chat", "/settings",
  ];
  await page.goto("/login");
  async function checkPages(paths: string[]) {
    for (const theme of ["light", "dark"]) {
      await page.evaluate((value) => localStorage.setItem("theme", value), theme);
      for (const path of paths) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
        await page.waitForLoadState("networkidle");
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
        for (const width of [390, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await expect.poll(
            () => page.evaluate(() => document.documentElement.scrollWidth),
            { message: `${path} in ${theme} at ${width}px` },
          ).toBeLessThanOrEqual(width);
        }
      }
    }
  }
  await checkPages(["/login"]);
  await enterDemo(page);
  await checkPages(routes);
  expect(errors).toEqual([]);
});
