const db = require("../tests/helpers/db");
(async () => {
  db.ensureSchema();
  await db.reset();
  const a = await db.createStaff({ username: "userowner", password: "Secret#1234", role: "owner" });
  console.log("created", a.id);
  await db.reset();
  const b = await db.createStaff({ username: "userowner", password: "Secret#1234", role: "owner" });
  console.log("created2", b.id);
  await db.close();
})();
