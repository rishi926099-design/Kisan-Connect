const express = require("express");
const cors = require("cors");
require("dotenv").config();

const connectDB = require("./config/db");

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Test API
app.get("/", (req, res) => {
    res.send("Welcome to Kisan Connect Backend!");
});

// Server Configuration
const PORT = process.env.PORT || 5000;

// Start Server
const startServer = async () => {
    try {
        await connectDB();

        app.listen(PORT, () => {
            console.log(`Kisan Connect Server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server Startup Error:", error.message);
        process.exit(1);
    }
};

startServer();