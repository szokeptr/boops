import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // JPEG attachments of the page's top in each theme, captured after publishing.
  yield* sql`ALTER TABLE artifact_versions ADD COLUMN thumbnail_light_id TEXT`;
  yield* sql`ALTER TABLE artifact_versions ADD COLUMN thumbnail_dark_id TEXT`;
});
