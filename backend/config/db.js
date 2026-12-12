const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

pool.query("SELECT NOW()")
    .then((result) => {
        console.log("✅ PostgreSQL Connected Successfully!");
        console.log("Database Time:", result.rows[0].now);
    })
    .catch((error) => {
        console.error("❌ Database Connection Failed!");
        console.error(error.message);
    });

module.exports = pool;