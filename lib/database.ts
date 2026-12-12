import postgres from "postgres";

let database: { sql: ReturnType<typeof postgres>; schema: string } | undefined;

export function getDatabase() {
  if (!database) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("Local database connection is not configured.");
    }

    const url = new URL(connectionString);
    const schema = url.searchParams.get("schema") ?? "public";
    url.searchParams.delete("schema");
    database = { sql: postgres(url.toString(), { max: 3, connect_timeout: 5 }), schema };
  }

  return database;
}

