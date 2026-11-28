import pg from "pg";

const url = process.env.DATABASE_URL ?? "postgresql://helpdesk:helpdesk@127.0.0.1:5433/helpdesk";
const client = new pg.Client({ connectionString: url });
await client.connect();
const version = await client.query("SHOW server_version");
const extensions = await client.query("SELECT extname, extversion FROM pg_extension ORDER BY 1");
const available = await client.query(
  "SELECT name FROM pg_available_extensions WHERE name IN ('vector','pgvector') ORDER BY 1",
);
console.log(JSON.stringify({
  database: url.split("/").pop(),
  server_version: version.rows[0].server_version,
  installed_extensions: extensions.rows,
  pgvector_available: available.rows,
}, null, 2));
await client.end();
