const express = require("express");
const cors = require("cors");
require("dotenv").config();

require("./config/db");

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Test API
app.get("/", (req, res) => {
    res.send("Welcome to Kisan Connect Backend!");
});

// Server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Kisan Connect Server running on port ${PORT}`);
});