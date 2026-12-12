import "dotenv/config";
import { randomUUID } from "node:crypto";
import { getDatabase } from "../lib/database.ts";
import { hashPassword, newToken, normalizeEmail } from "../lib/auth-crypto.ts";
import { writeLocalMessage } from "../lib/local-mail.ts";

type LocalAccount = {
  email: string;
  name: string;
  role: "CUSTOMER" | "CANTEEN_ADMIN" | "SUPER_ADMIN";
  canteen?: string;
};

const [mode, emailArg = "", canteenSlug] = process.argv.slice(2);
const email = normalizeEmail(emailArg);
const { sql, schema } = getDatabase();

async function provision(account: LocalAccount, bootstrapOnly = false) {
  const password = newToken();
  const passwordHash = await hashPassword(password);
  const result = await sql.begin(async (transaction) => {
    const table = transaction(schema);
    if (bootstrapOnly) {
      await transaction`SELECT pg_advisory_xact_lock(hashtext(${schema + ":seedhefood-super-admin"}))`;
      const [admin] = await transaction`SELECT 1 FROM ${table}."User" WHERE "role" = 'SUPER_ADMIN'`;
      if (admin) return false;
    }

    let canteenId: string | null = null;
    if (account.canteen) {
      const [canteen] = await transaction<{ id: string }[]>`
        SELECT "id" FROM ${table}."Canteen" WHERE "slug" = ${account.canteen}
      `;
      if (!canteen) throw new Error("Canteen was not found. Run the local catalog seed first.");
      canteenId = canteen.id;
    }

    const [created] = await transaction`
      INSERT INTO ${table}."User" ("id", "email", "name", "role", "canteenId", "passwordHash", "verifiedAt")
      VALUES (${randomUUID()}, ${account.email}, ${account.name}, ${account.role}, ${canteenId}, ${passwordHash}, now())
      ON CONFLICT DO NOTHING
      RETURNING "id"
    `;
    if (!created) return false;
    await writeLocalMessage(account.email, "Local SeedheFood account credentials", password);
    return true;
  });
  console.log(result ? "Created a local account. Credentials are in the configured local mailbox." : "Skipped an existing account or super admin.");
}

try {
  if (process.env.AUTH_LOCAL_MAIL !== "1") throw new Error("Local provisioning requires AUTH_LOCAL_MAIL=1.");
  if (mode === "demo") {
    const accounts: LocalAccount[] = [
      { email: "customer-one@seedhefood.test", name: "Demo Customer One", role: "CUSTOMER" },
      { email: "customer-two@seedhefood.test", name: "Demo Customer Two", role: "CUSTOMER" },
      { email: "north-admin@seedhefood.test", name: "Demo North Admin", role: "CANTEEN_ADMIN", canteen: "north-canteen" },
      { email: "south-admin@seedhefood.test", name: "Demo South Admin", role: "CANTEEN_ADMIN", canteen: "south-canteen" },
    ];
    for (const account of accounts) await provision(account);
    await provision({ email: "super-admin@seedhefood.test", name: "Demo Super Admin", role: "SUPER_ADMIN" }, true);
  } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 && mode === "bootstrap-super-admin") {
    await provision({ email, name: "Super Admin", role: "SUPER_ADMIN" }, true);
  } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 && mode === "canteen-admin" && canteenSlug) {
    await provision({ email, name: "Canteen Admin", role: "CANTEEN_ADMIN", canteen: canteenSlug });
  } else {
    throw new Error("Use demo, bootstrap-super-admin <email>, or canteen-admin <email> <canteen-slug>.");
  }
} finally {
  await sql.end();
}
