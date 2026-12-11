import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // `source_path` is the file an agent published from; publishing it again adds a version.
  yield* sql`
    CREATE TABLE artifacts (
      artifact_id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      source_path TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `;
  yield* sql`
    CREATE UNIQUE INDEX idx_artifacts_project_source
    ON artifacts (project_id, source_path) WHERE source_path IS NOT NULL
  `;
  // Each version is an `-html` attachment; `source_sha256` hashes the file it came from.
  yield* sql`
    CREATE TABLE artifact_versions (
      artifact_id TEXT NOT NULL REFERENCES artifacts (artifact_id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      attachment_id TEXT NOT NULL,
      thread_id TEXT,
      source_sha256 TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (artifact_id, version)
    )
  `;
});
