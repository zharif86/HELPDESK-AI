import pg from "pg";

async function check(db) {
  const client = new pg.Client({
    connectionString: `postgresql://helpdesk:helpdesk@127.0.0.1:5433/${db}`,
  });
  await client.connect();
  const chunks = await client.query(
    `SELECT dc.id, dc.article_id, dc.article_number
     FROM document_chunks dc
     WHERE NOT EXISTS (
       SELECT 1 FROM knowledge_articles ka WHERE ka.id = dc.article_id
     )`,
  );
  const subs = await client.query(
    `SELECT s.id, s.ticket_id, s.ticket_number
     FROM ai_ticket_submissions s
     WHERE s.ticket_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.id = s.ticket_id)`,
  );
  console.log(
    JSON.stringify(
      {
        db,
        orphanChunks: chunks.rowCount,
        chunkSample: chunks.rows.slice(0, 20),
        orphanSubmissions: subs.rowCount,
        submissionSample: subs.rows.slice(0, 20),
      },
      null,
      2,
    ),
  );
  await client.end();
}

await check("helpdesk");
await check("helpdesk_test");
